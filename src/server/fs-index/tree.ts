import path from "node:path"

/**
 * 扫描阶段的紧凑内存树：目录与文件全部存放在可增长的 TypedArray 列与一块
 * 名称字节池里，只有目录路径（约百万级）保留为字符串用于父目录定位。
 *
 * 这样全盘数百万文件不会变成数百万个 JS 对象与路径字符串，构建索引的内存
 * 与文件数近似线性且常数很小（每个文件约 20 字节 + 文件名字节）。
 *
 * 不变量：父目录总是先于子目录创建，因此 dirParent[id] < id，汇总目录大小
 * 只需倒序线性扫一遍，不需要排序。
 */

type NumericArray = Uint8Array | Uint32Array | Int32Array | Float64Array

class GrowableArray<T extends NumericArray> {
  data: T
  length = 0

  constructor(
    private readonly make: (size: number) => T,
    initialCapacity = 1024
  ) {
    this.data = make(initialCapacity)
  }

  push(value: number): number {
    if (this.length === this.data.length) {
      const next = this.make(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.data[this.length] = value
    this.length += 1
    return this.length - 1
  }

  view(): T {
    return this.data.subarray(0, this.length) as T
  }
}

class ByteArena {
  buf: Buffer = Buffer.allocUnsafe(64 * 1024)
  length = 0

  append(text: string): { offset: number; length: number } {
    const byteLength = Buffer.byteLength(text, "utf8")
    if (this.length + byteLength > this.buf.length) {
      let size = this.buf.length * 2
      while (size < this.length + byteLength) size *= 2
      const next = Buffer.allocUnsafe(size)
      this.buf.copy(next, 0, 0, this.length)
      this.buf = next
    }
    const offset = this.length
    this.buf.write(text, offset, byteLength, "utf8")
    this.length += byteLength
    return { offset, length: byteLength }
  }
}

export const normalizeTreePath = (target: string): string => {
  if (target === "" || target === "/") return "/"
  const normalized = path.posix.normalize(target)
  return normalized.length > 1 && normalized.endsWith("/")
    ? normalized.slice(0, -1)
    : normalized
}

export const isUnderPrefix = (target: string, prefix: string): boolean => {
  if (prefix === "/") return true
  return target === prefix || target.startsWith(`${prefix}/`)
}

const parentPathOf = (target: string): string =>
  normalizeTreePath(path.posix.dirname(target))

export type TreeConfig = {
  rootPath: string
  foldedNames: ReadonlySet<string>
  prunePaths: ReadonlySet<string>
  /** 低于该大小的文件只计入父目录大小，不单独成为索引节点。 */
  minFileSize: number
}

export type TreeEntry = {
  path: string
  parent: string
  name: string
  kind: "dir" | "file"
  size: number
  mtime: number
  folded: boolean
}

type Placement =
  | { kind: "normal" }
  | { kind: "prune"; anchor: string }
  | { kind: "fold"; dir: string }

export class CompactTree {
  readonly rootPath: string
  private readonly dirIds = new Map<string, number>()
  readonly dirPaths: string[] = []
  readonly dirParent = new GrowableArray((n) => new Int32Array(n))
  readonly dirMtime = new GrowableArray((n) => new Uint32Array(n))
  readonly dirOwnBytes = new GrowableArray((n) => new Float64Array(n))
  readonly dirFolded = new GrowableArray((n) => new Uint8Array(n))
  readonly dirNameOff = new GrowableArray((n) => new Uint32Array(n))
  readonly dirNameLen = new GrowableArray((n) => new Uint32Array(n))
  readonly fileParent = new GrowableArray((n) => new Uint32Array(n))
  readonly fileSize = new GrowableArray((n) => new Float64Array(n))
  readonly fileMtime = new GrowableArray((n) => new Uint32Array(n))
  readonly fileNameOff = new GrowableArray((n) => new Uint32Array(n))
  readonly fileNameLen = new GrowableArray((n) => new Uint32Array(n))
  readonly arena = new ByteArena()
  /** 扫描到的全部普通文件数（含折叠目录内与低于阈值的文件）。 */
  totalFiles = 0
  totalBytes = 0
  private readonly prunes: { path: string; anchor: string }[]
  private dirSizes: Float64Array | null = null

  constructor(private readonly config: TreeConfig) {
    this.rootPath = normalizeTreePath(config.rootPath)
    // 只关心落在本次扫描根之下的剪枝路径：重建 /System/x 这类目录时不被整体剪掉
    this.prunes = [...config.prunePaths]
      .map(normalizeTreePath)
      .filter(
        (prune) =>
          prune !== this.rootPath && isUnderPrefix(prune, this.rootPath)
      )
      .map((prune) => ({ path: prune, anchor: parentPathOf(prune) }))
    this.createDir(this.rootPath, -1, "")
  }

  get dirCount(): number {
    return this.dirPaths.length
  }

  get indexedFileCount(): number {
    return this.fileParent.length
  }

  get nodeCount(): number {
    return this.dirCount + this.indexedFileCount
  }

  isPruned(target: string): boolean {
    return this.prunes.some((prune) => isUnderPrefix(target, prune.path))
  }

  private createDir(dirPath: string, parentId: number, name: string): number {
    const id = this.dirPaths.length
    this.dirPaths.push(dirPath)
    this.dirIds.set(dirPath, id)
    this.dirParent.push(parentId)
    this.dirMtime.push(0)
    this.dirOwnBytes.push(0)
    this.dirFolded.push(
      parentId >= 0 && this.config.foldedNames.has(name) ? 1 : 0
    )
    const slot = this.arena.append(name)
    this.dirNameOff.push(slot.offset)
    this.dirNameLen.push(slot.length)
    this.dirSizes = null
    return id
  }

  /** 按路径取目录 id，不存在则连同缺失的祖先一并创建（父先于子）。 */
  private ensureDir(dirPath: string): number {
    const existing = this.dirIds.get(dirPath)
    if (existing !== undefined) return existing
    if (!isUnderPrefix(dirPath, this.rootPath)) return 0
    const parentId = this.ensureDir(parentPathOf(dirPath))
    return this.createDir(dirPath, parentId, path.posix.basename(dirPath))
  }

  /** 判断条目归属：被剪枝、位于折叠目录内，还是正常展开。 */
  private place(target: string): Placement {
    if (target === this.rootPath) return { kind: "normal" }
    for (const prune of this.prunes) {
      if (isUnderPrefix(target, prune.path)) {
        return { kind: "prune", anchor: prune.anchor }
      }
    }
    const relative =
      this.rootPath === "/"
        ? target.slice(1)
        : target.slice(this.rootPath.length + 1)
    const segments = relative.split("/")
    // 最后一段是条目自身，只看祖先段是否是折叠目录名
    for (let i = 0; i < segments.length - 1; i++) {
      if (this.config.foldedNames.has(segments[i])) {
        const tail = segments.slice(0, i + 1).join("/")
        return {
          kind: "fold",
          dir: this.rootPath === "/" ? `/${tail}` : `${this.rootPath}/${tail}`,
        }
      }
    }
    return { kind: "normal" }
  }

  private addOwnBytes(dirId: number, size: number): void {
    this.dirOwnBytes.data[dirId] += size
    this.dirSizes = null
  }

  addDir(rawPath: string, mtime: number): void {
    const dirPath = normalizeTreePath(rawPath)
    if (!isUnderPrefix(dirPath, this.rootPath)) return
    if (dirPath === this.rootPath) {
      this.dirMtime.data[0] = mtime
      return
    }
    const placement = this.place(dirPath)
    if (placement.kind === "prune") return
    if (placement.kind === "fold") {
      // 折叠目录内部的子目录不展开，但折叠目录本身要存在
      this.ensureDir(placement.dir)
      return
    }
    const id = this.ensureDir(dirPath)
    this.dirMtime.data[id] = mtime
  }

  /** 合并既有索引时直接写入折叠目录及其聚合大小。 */
  addFoldedDir(rawPath: string, size: number, mtime: number): void {
    const dirPath = normalizeTreePath(rawPath)
    if (!isUnderPrefix(dirPath, this.rootPath)) return
    const id = this.ensureDir(dirPath)
    this.dirMtime.data[id] = mtime
    this.dirFolded.data[id] = 1
    this.addOwnBytes(id, size)
    this.totalBytes += size
  }

  addFile(rawPath: string, size: number, mtime: number): void {
    const filePath = normalizeTreePath(rawPath)
    if (!isUnderPrefix(filePath, this.rootPath) || filePath === this.rootPath) {
      return
    }
    this.totalFiles += 1
    this.totalBytes += size
    const placement = this.place(filePath)
    if (placement.kind === "prune") {
      // 剪枝路径不出现在索引里，但字节仍计入其父目录，保持上层目录大小真实
      this.addOwnBytes(this.ensureDir(placement.anchor), size)
      return
    }
    if (placement.kind === "fold") {
      this.addOwnBytes(this.ensureDir(placement.dir), size)
      return
    }
    const parentId = this.ensureDir(parentPathOf(filePath))
    this.addOwnBytes(parentId, size)
    if (size < this.config.minFileSize) return
    this.fileParent.push(parentId)
    this.fileSize.push(size)
    this.fileMtime.push(mtime)
    const slot = this.arena.append(path.posix.basename(filePath))
    this.fileNameOff.push(slot.offset)
    this.fileNameLen.push(slot.length)
  }

  /** 各目录的子树总大小（含自身直属文件、折叠与剪枝计入的字节）。 */
  directorySizes(): Float64Array {
    if (this.dirSizes) return this.dirSizes
    const sizes = Float64Array.from(this.dirOwnBytes.view())
    const parents = this.dirParent.view()
    for (let id = sizes.length - 1; id >= 1; id--) {
      sizes[parents[id]] += sizes[id]
    }
    this.dirSizes = sizes
    return sizes
  }

  get totalSize(): number {
    return this.directorySizes()[0] ?? 0
  }

  get foldedCount(): number {
    let count = 0
    const folded = this.dirFolded.view()
    for (let i = 0; i < folded.length; i++) count += folded[i]
    return count
  }

  /** 小树转成条目列表（只用于增量变更这类有条目上限的场景）。 */
  toEntries(): TreeEntry[] {
    const sizes = this.directorySizes()
    const entries: TreeEntry[] = []
    for (let id = 0; id < this.dirCount; id++) {
      const dirPath = this.dirPaths[id]
      const parentId = this.dirParent.data[id]
      entries.push({
        path: dirPath,
        parent: parentId >= 0 ? this.dirPaths[parentId] : "",
        name: id === 0 ? path.posix.basename(dirPath) || "/" : this.nameAt(id),
        kind: "dir",
        size: sizes[id],
        mtime: this.dirMtime.data[id],
        folded: this.dirFolded.data[id] === 1,
      })
    }
    for (let i = 0; i < this.indexedFileCount; i++) {
      const parent = this.dirPaths[this.fileParent.data[i]]
      const name = this.arena.buf.toString(
        "utf8",
        this.fileNameOff.data[i],
        this.fileNameOff.data[i] + this.fileNameLen.data[i]
      )
      entries.push({
        path: parent === "/" ? `/${name}` : `${parent}/${name}`,
        parent,
        name,
        kind: "file",
        size: this.fileSize.data[i],
        mtime: this.fileMtime.data[i],
        folded: false,
      })
    }
    return entries
  }

  private nameAt(dirId: number): string {
    const offset = this.dirNameOff.data[dirId]
    return this.arena.buf.toString(
      "utf8",
      offset,
      offset + this.dirNameLen.data[dirId]
    )
  }
}
