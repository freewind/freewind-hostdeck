import {
  closeSync,
  promises as fsPromises,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs"
import path from "node:path"
import {
  compileNameQuery,
  computeCharMask,
  type IndexSearchMode,
  matchesPathTokens,
  scoreCompiledNameMatch,
} from "./match"
import { type CompactTree, isUnderPrefix, normalizeTreePath } from "./tree"

/**
 * 紧凑列式二进制文件系统索引格式（.fsidx v1）。
 *
 * 布局（全部小端序，各段 8 字节对齐）：
 *   [Header: 64 bytes]
 *   [rootPathBytes]
 *   [parentIdx: Uint32Array(N)]
 *   [nameOffset: Uint32Array(N + 1)]
 *   [charMask: Uint32Array(N)]
 *   [size: Float64Array(N)]
 *   [mtime: Uint32Array(N)]
 *   [flags: Uint8Array(N)]
 *   [nameArena: Uint8Array(arenaBytes)]
 *
 * 拓扑不变量（BFS 规范序）：
 *   - 节点 0 固定为根目录（parentIdx[0] = ROOT_PARENT_IDX）；
 *   - 节点 1..N-1 按 (parentIdx ASC, 名称字节 ASC) 排列，因此 parentIdx 单调不减、
 *     任意节点的祖先下标都比它小，任意目录的直接子项是连续区间；
 *   - 路径定位 O(depth · log N)，目录列子项一次连续读取，全量搜索按块流式读取。
 */

const MAGIC = Buffer.from([0x46, 0x53, 0x49, 0x58]) // "FSIX"
const FORMAT_VERSION = 1
const HEADER_BYTES = 64

export const ROOT_PARENT_IDX = 0xffffffff
export const NODE_FLAG_DIR = 1 << 0
export const NODE_FLAG_FOLDED = 1 << 1
const HEADER_FLAG_INCOMPLETE = 1 << 0

/** 流式搜索每块扫描的节点数：每块缓冲约 2~4 MB，不常驻且每块让出事件循环。 */
const SEARCH_CHUNK_NODES = 131_072

const align8 = (offset: number): number => (offset + 7) & ~7

export type FsIndexHeader = {
  version: number
  nodeCount: number
  dirCount: number
  fileCount: number
  foldedCount: number
  incomplete: boolean
  arenaBytes: number
  totalSize: number
  createdAtMs: number
  rootPath: string
  fileSizeBytes: number
  offsets: {
    parentIdx: number
    nameOffset: number
    charMask: number
    size: number
    mtime: number
    flags: number
    nameArena: number
  }
}

export type FsIndexNode = {
  idx: number
  parentIdx: number
  path: string
  name: string
  kind: "dir" | "file"
  size: number
  mtime: number
  folded: boolean
}

export type FsIndexSearchOptions = {
  query: string
  mode: IndexSearchMode
  caseSensitive: boolean
  /** 只返回落在该目录之下的结果；不传表示整个索引。 */
  rootPath?: string
  /** 相对 rootPath 的最大深度；不传表示不限深度。 */
  maxDepth?: number
  kind?: "all" | "file" | "dir"
  /** 低于该大小的文件不返回（目录不受影响）。 */
  minFileSize?: number
  /** 这些路径（含自身与全部后代）不返回：被补丁、增量或墓碑覆盖的区域。 */
  excludedPrefixes?: readonly string[]
  limit: number
}

export type FsIndexSearchHit = FsIndexNode & { score: number }

export type FsIndexSearchResult = {
  hits: FsIndexSearchHit[]
  scannedNodes: number
  truncated: boolean
}

const EMPTY_RESULT: FsIndexSearchResult = {
  hits: [],
  scannedNodes: 0,
  truncated: false,
}

const joinChildPath = (parentPath: string, name: string): string =>
  parentPath === "/" ? `/${name}` : `${parentPath}/${name}`

const asBytes = (view: ArrayBufferView): Uint8Array =>
  new Uint8Array(view.buffer, view.byteOffset, view.byteLength)

/** 写满一块缓冲到文件描述符，避免大缓冲被拆成部分写入。 */
const writeFullSync = (fd: number, buf: Uint8Array): void => {
  let offset = 0
  while (offset < buf.byteLength) {
    const written = writeSync(fd, buf, offset, buf.byteLength - offset)
    if (written <= 0) throw new Error("写入索引文件未取得进展")
    offset += written
  }
}

const writePadding = (fd: number, cursor: number): number => {
  const aligned = align8(cursor)
  if (aligned > cursor) writeFullSync(fd, new Uint8Array(aligned - cursor))
  return aligned
}

export type WriteIndexMeta = {
  createdAtMs: number
  incomplete: boolean
}

/**
 * 把紧凑内存树按 BFS 规范序写成 `.fsidx`（先写临时文件再原子替换）。
 *
 * 全程只用 TypedArray：子项分组用计数排序，同目录内按名称字节排序，
 * 节点数 N 时额外内存约 33·N 字节 + 名称字节，不产生逐节点 JS 对象。
 */
export const writeFsIndexFile = (
  filePath: string,
  tree: CompactTree,
  meta: WriteIndexMeta
): FsIndexHeader => {
  const D = tree.dirCount
  const F = tree.indexedFileCount
  const N = D + F
  const dirParent = tree.dirParent.view()
  const dirNameOff = tree.dirNameOff.view()
  const dirNameLen = tree.dirNameLen.view()
  const fileParent = tree.fileParent.view()
  const fileNameOff = tree.fileNameOff.view()
  const fileNameLen = tree.fileNameLen.view()
  const arena = tree.arena.buf
  const dirSizes = tree.directorySizes()

  // 1. 计数排序：按父目录分组全部子节点（ref < D 为目录，否则为文件 ref - D）
  const childStart = new Uint32Array(D + 1)
  for (let id = 1; id < D; id++) childStart[dirParent[id] + 1] += 1
  for (let i = 0; i < F; i++) childStart[fileParent[i] + 1] += 1
  for (let id = 0; id < D; id++) childStart[id + 1] += childStart[id]
  const cursor = childStart.slice(0, D)
  const slots = new Uint32Array(Math.max(0, N - 1))
  for (let id = 1; id < D; id++) slots[cursor[dirParent[id]]++] = id
  for (let i = 0; i < F; i++) slots[cursor[fileParent[i]]++] = D + i

  const nameOffOf = (ref: number): number =>
    ref < D ? dirNameOff[ref] : fileNameOff[ref - D]
  const nameLenOf = (ref: number): number =>
    ref < D ? dirNameLen[ref] : fileNameLen[ref - D]
  const compareRefs = (a: number, b: number): number => {
    const ao = nameOffOf(a)
    const bo = nameOffOf(b)
    const al = nameLenOf(a)
    const bl = nameLenOf(b)
    const min = al < bl ? al : bl
    for (let i = 0; i < min; i++) {
      const diff = arena[ao + i] - arena[bo + i]
      if (diff !== 0) return diff
    }
    return al - bl
  }

  // 2. BFS：同目录子项按名称字节排序后依次入队，父节点的 BFS 下标就是 parentIdx
  const order = new Uint32Array(N)
  const parentIdx = new Uint32Array(N)
  parentIdx[0] = ROOT_PARENT_IDX
  let tail = 1
  for (let head = 0; head < tail; head++) {
    const ref = order[head]
    if (ref >= D) continue
    const start = childStart[ref]
    const end = childStart[ref + 1]
    if (end <= start) continue
    const group = slots.subarray(start, end)
    group.sort(compareRefs)
    for (let k = 0; k < group.length; k++) {
      order[tail] = group[k]
      parentIdx[tail] = head
      tail += 1
    }
  }

  // 3. 按 BFS 顺序填充各列并重排名称字节池（根节点名称为空，路径来自文件头）
  let arenaBytes = 0
  for (let i = 1; i < N; i++) arenaBytes += nameLenOf(order[i])
  const nameArena = Buffer.allocUnsafe(arenaBytes)
  const nameOffset = new Uint32Array(N + 1)
  const charMask = new Uint32Array(N)
  const size = new Float64Array(N)
  const mtime = new Uint32Array(N)
  const flags = new Uint8Array(N)
  let pos = 0
  for (let i = 0; i < N; i++) {
    const ref = order[i]
    nameOffset[i] = pos
    if (i > 0) {
      const off = nameOffOf(ref)
      const len = nameLenOf(ref)
      arena.copy(nameArena, pos, off, off + len)
      charMask[i] = computeCharMask(nameArena, pos, pos + len)
      pos += len
    }
    if (ref < D) {
      size[i] = Math.round(dirSizes[ref])
      mtime[i] = tree.dirMtime.data[ref]
      flags[i] =
        NODE_FLAG_DIR | (tree.dirFolded.data[ref] === 1 ? NODE_FLAG_FOLDED : 0)
    } else {
      size[i] = tree.fileSize.data[ref - D]
      mtime[i] = tree.fileMtime.data[ref - D]
      flags[i] = 0
    }
  }
  nameOffset[N] = pos

  // 4. 文件头 + 各列顺序写出到临时文件，完成后原子 rename
  const rootPath = tree.rootPath
  const rootPathBuf = Buffer.from(rootPath, "utf8")
  const totalSize = Math.max(0, Math.round(tree.totalSize))
  const header = Buffer.alloc(HEADER_BYTES)
  MAGIC.copy(header, 0)
  header.writeUInt32LE(FORMAT_VERSION, 4)
  header.writeUInt32LE(N, 8)
  header.writeUInt32LE(D, 12)
  header.writeUInt32LE(Math.min(0xffffffff, tree.totalFiles), 16)
  header.writeUInt32LE(tree.foldedCount, 20)
  header.writeUInt32LE(meta.incomplete ? HEADER_FLAG_INCOMPLETE : 0, 24)
  header.writeUInt32LE(arenaBytes, 28)
  header.writeBigUInt64LE(BigInt(totalSize), 32)
  header.writeBigUInt64LE(BigInt(Math.max(0, Math.round(meta.createdAtMs))), 40)
  header.writeUInt32LE(rootPathBuf.byteLength, 48)

  mkdirSync(path.dirname(filePath), { recursive: true })
  const tempFile = `${filePath}.${process.pid}.${Date.now()}.tmp`
  const fd = openSync(tempFile, "w")
  try {
    let at = 0
    const section = (bytes: Uint8Array): number => {
      const start = at
      writeFullSync(fd, bytes)
      at = writePadding(fd, at + bytes.byteLength)
      return start
    }
    writeFullSync(fd, header)
    at = HEADER_BYTES
    section(rootPathBuf)
    const parentOffset = section(asBytes(parentIdx))
    const nameOffsetOffset = section(asBytes(nameOffset))
    const charMaskOffset = section(asBytes(charMask))
    const sizeOffset = section(asBytes(size))
    const mtimeOffset = section(asBytes(mtime))
    const flagsOffset = section(flags)
    const arenaOffset = at
    writeFullSync(fd, nameArena)
    at += nameArena.byteLength
    closeSync(fd)
    renameSync(tempFile, filePath)

    return {
      version: FORMAT_VERSION,
      nodeCount: N,
      dirCount: D,
      fileCount: tree.totalFiles,
      foldedCount: tree.foldedCount,
      incomplete: meta.incomplete,
      arenaBytes,
      totalSize,
      createdAtMs: Math.round(meta.createdAtMs),
      rootPath,
      fileSizeBytes: at,
      offsets: {
        parentIdx: parentOffset,
        nameOffset: nameOffsetOffset,
        charMask: charMaskOffset,
        size: sizeOffset,
        mtime: mtimeOffset,
        flags: flagsOffset,
        nameArena: arenaOffset,
      },
    }
  } catch (error) {
    try {
      closeSync(fd)
    } catch {
      // 已关闭
    }
    try {
      unlinkSync(tempFile)
    } catch {
      // 临时文件清理失败不覆盖原始错误
    }
    throw error
  }
}

/** 精确读取文件指定位置的全部字节，不足时报错。 */
const readExactSync = (
  fd: number,
  buf: Uint8Array,
  length: number,
  position: number
): void => {
  let offset = 0
  while (offset < length) {
    const read = readSync(fd, buf, offset, length - offset, position + offset)
    if (read <= 0) throw new Error("读取索引文件失败：文件提前结束或已损坏")
    offset += read
  }
}

const readExactAsync = async (
  handle: fsPromises.FileHandle,
  buf: Uint8Array,
  length: number,
  position: number
): Promise<void> => {
  let offset = 0
  while (offset < length) {
    const { bytesRead } = await handle.read(
      buf,
      offset,
      length - offset,
      position + offset
    )
    if (bytesRead <= 0) {
      throw new Error("读取索引文件失败：文件提前结束或已损坏")
    }
    offset += bytesRead
  }
}

const parseHeader = (fd: number, fileSizeBytes: number): FsIndexHeader => {
  if (fileSizeBytes < HEADER_BYTES) throw new Error("索引文件过小，格式非法")
  const header = Buffer.allocUnsafe(HEADER_BYTES)
  readExactSync(fd, header, HEADER_BYTES, 0)
  if (!header.subarray(0, 4).equals(MAGIC)) {
    throw new Error("索引文件魔数不匹配，不是有效的 .fsidx 文件")
  }
  const version = header.readUInt32LE(4)
  if (version !== FORMAT_VERSION) {
    throw new Error(`不支持的索引格式版本：${version}`)
  }
  const nodeCount = header.readUInt32LE(8)
  const arenaBytes = header.readUInt32LE(28)
  const rootPathLen = header.readUInt32LE(48)
  const rootBuf = Buffer.allocUnsafe(rootPathLen)
  if (rootPathLen > 0) readExactSync(fd, rootBuf, rootPathLen, HEADER_BYTES)

  let at = align8(HEADER_BYTES + rootPathLen)
  const parentIdx = at
  at = align8(at + nodeCount * 4)
  const nameOffset = at
  at = align8(at + (nodeCount + 1) * 4)
  const charMask = at
  at = align8(at + nodeCount * 4)
  const size = at
  at = align8(at + nodeCount * 8)
  const mtime = at
  at = align8(at + nodeCount * 4)
  const flags = at
  at = align8(at + nodeCount)
  const nameArena = at
  if (nameArena + arenaBytes > fileSizeBytes) {
    throw new Error("索引文件截断或损坏")
  }

  return {
    version,
    nodeCount,
    dirCount: header.readUInt32LE(12),
    fileCount: header.readUInt32LE(16),
    foldedCount: header.readUInt32LE(20),
    incomplete: (header.readUInt32LE(24) & HEADER_FLAG_INCOMPLETE) !== 0,
    arenaBytes,
    totalSize: Number(header.readBigUInt64LE(32)),
    createdAtMs: Number(header.readBigUInt64LE(40)),
    rootPath: normalizeTreePath(rootBuf.toString("utf8")),
    fileSizeBytes,
    offsets: { parentIdx, nameOffset, charMask, size, mtime, flags, nameArena },
  }
}

/** 只解析文件头与各列偏移，不读正文。 */
export const readFsIndexHeader = (filePath: string): FsIndexHeader => {
  const fd = openSync(filePath, "r")
  try {
    return parseHeader(fd, statSync(filePath).size)
  } finally {
    closeSync(fd)
  }
}

/**
 * 零常驻内存的 `.fsidx` 读取器：
 * - 随机定位（路径查找、列子项、取单个节点）走精确 pread，微秒级；
 * - 全量搜索按块异步流式读取，只在需要范围/排除判断时临时读入 parentIdx 一列。
 */
export class FsIndexReader {
  readonly header: FsIndexHeader
  private readonly fd: number
  private readonly scratch = Buffer.allocUnsafe(8)
  private closed = false

  constructor(readonly filePath: string) {
    this.fd = openSync(filePath, "r")
    try {
      this.header = parseHeader(this.fd, statSync(filePath).size)
    } catch (error) {
      closeSync(this.fd)
      throw error
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    closeSync(this.fd)
  }

  readParentIdx(idx: number): number {
    readExactSync(
      this.fd,
      this.scratch,
      4,
      this.header.offsets.parentIdx + idx * 4
    )
    return this.scratch.readUInt32LE(0)
  }

  private readNameBytes(idx: number): Buffer {
    readExactSync(
      this.fd,
      this.scratch,
      8,
      this.header.offsets.nameOffset + idx * 4
    )
    const start = this.scratch.readUInt32LE(0)
    const length = this.scratch.readUInt32LE(4) - start
    if (length <= 0) return Buffer.alloc(0)
    const buf = Buffer.allocUnsafe(length)
    readExactSync(this.fd, buf, length, this.header.offsets.nameArena + start)
    return buf
  }

  readName(idx: number): string {
    if (idx === 0) {
      return this.header.rootPath === "/"
        ? "/"
        : path.posix.basename(this.header.rootPath)
    }
    return this.readNameBytes(idx).toString("utf8")
  }

  /** 沿 parentIdx 向上回溯拼出完整路径。 */
  reconstructPath(idx: number): string {
    if (idx === 0) return this.header.rootPath
    const segments: string[] = []
    let current = idx
    let guard = 0
    while (current !== 0 && current !== ROOT_PARENT_IDX && guard < 256) {
      segments.push(this.readName(current))
      current = this.readParentIdx(current)
      guard += 1
    }
    segments.reverse()
    return this.header.rootPath === "/"
      ? `/${segments.join("/")}`
      : `${this.header.rootPath}/${segments.join("/")}`
  }

  getNode(idx: number): FsIndexNode {
    const { offsets } = this.header
    readExactSync(this.fd, this.scratch, 8, offsets.size + idx * 8)
    const size = this.scratch.readDoubleLE(0)
    readExactSync(this.fd, this.scratch, 4, offsets.mtime + idx * 4)
    const mtime = this.scratch.readUInt32LE(0)
    readExactSync(this.fd, this.scratch, 1, offsets.flags + idx)
    const flags = this.scratch[0]
    return {
      idx,
      parentIdx: idx === 0 ? -1 : this.readParentIdx(idx),
      path: this.reconstructPath(idx),
      name: this.readName(idx),
      kind: (flags & NODE_FLAG_DIR) !== 0 ? "dir" : "file",
      size,
      mtime,
      folded: (flags & NODE_FLAG_FOLDED) !== 0,
    }
  }

  /** 在 1..N-1 上二分出 parentIdx === dirIdx 的连续区间 [start, end)。 */
  findChildRange(dirIdx: number): { start: number; end: number } {
    const n = this.header.nodeCount
    let lo = 1
    let hi = n
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.readParentIdx(mid) < dirIdx) lo = mid + 1
      else hi = mid
    }
    const start = lo
    if (start >= n || this.readParentIdx(start) !== dirIdx) {
      return { start: 0, end: 0 }
    }
    lo = start
    hi = n
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.readParentIdx(mid) <= dirIdx) lo = mid + 1
      else hi = mid
    }
    return { start, end: lo }
  }

  /** 在目录直接子项里按名称字节二分查找，返回节点下标或 -1。 */
  findChildByName(dirIdx: number, name: Uint8Array): number {
    const { start, end } = this.findChildRange(dirIdx)
    let lo = start
    let hi = end - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const cmp = Buffer.compare(this.readNameBytes(mid), name)
      if (cmp === 0) return mid
      if (cmp < 0) lo = mid + 1
      else hi = mid - 1
    }
    return -1
  }

  /** 按绝对路径定位节点下标，不存在返回 -1。 */
  findNodeIdxByPath(targetPath: string): number {
    const normalized = normalizeTreePath(targetPath)
    const root = this.header.rootPath
    if (normalized === root) return 0
    if (!isUnderPrefix(normalized, root)) return -1
    const relative =
      root === "/" ? normalized.slice(1) : normalized.slice(root.length + 1)
    let current = 0
    for (const segment of relative.split("/")) {
      if (segment.length === 0) continue
      current = this.findChildByName(current, Buffer.from(segment, "utf8"))
      if (current < 0) return -1
    }
    return current
  }

  findNodeByPath(targetPath: string): FsIndexNode | null {
    const idx = this.findNodeIdxByPath(targetPath)
    return idx >= 0 ? this.getNode(idx) : null
  }

  /** 批量读取某目录的直接子项：每列一次连续 pread。 */
  listChildrenByIdx(dirIdx: number, parentPath?: string): FsIndexNode[] {
    const { start, end } = this.findChildRange(dirIdx)
    const count = end - start
    if (count <= 0) return []
    const { offsets } = this.header
    const resolvedParent = parentPath ?? this.reconstructPath(dirIdx)
    const nameOff = Buffer.allocUnsafe((count + 1) * 4)
    const sizes = Buffer.allocUnsafe(count * 8)
    const mtimes = Buffer.allocUnsafe(count * 4)
    const flags = Buffer.allocUnsafe(count)
    readExactSync(
      this.fd,
      nameOff,
      nameOff.length,
      offsets.nameOffset + start * 4
    )
    readExactSync(this.fd, sizes, sizes.length, offsets.size + start * 8)
    readExactSync(this.fd, mtimes, mtimes.length, offsets.mtime + start * 4)
    readExactSync(this.fd, flags, flags.length, offsets.flags + start)
    const arenaStart = nameOff.readUInt32LE(0)
    const arenaLength = nameOff.readUInt32LE(count * 4) - arenaStart
    const names = Buffer.allocUnsafe(Math.max(0, arenaLength))
    if (arenaLength > 0) {
      readExactSync(this.fd, names, arenaLength, offsets.nameArena + arenaStart)
    }
    const result: FsIndexNode[] = []
    for (let i = 0; i < count; i++) {
      const name = names.toString(
        "utf8",
        nameOff.readUInt32LE(i * 4) - arenaStart,
        nameOff.readUInt32LE((i + 1) * 4) - arenaStart
      )
      const flag = flags[i]
      result.push({
        idx: start + i,
        parentIdx: dirIdx,
        path: joinChildPath(resolvedParent, name),
        name,
        kind: (flag & NODE_FLAG_DIR) !== 0 ? "dir" : "file",
        size: sizes.readDoubleLE(i * 8),
        mtime: mtimes.readUInt32LE(i * 4),
        folded: (flag & NODE_FLAG_FOLDED) !== 0,
      })
    }
    return result
  }

  listChildrenByPath(dirPath: string): FsIndexNode[] {
    const normalized = normalizeTreePath(dirPath)
    const idx = this.findNodeIdxByPath(normalized)
    return idx >= 0 ? this.listChildrenByIdx(idx, normalized) : []
  }

  /**
   * 搜索整个索引或指定子树。
   * - maxDepth === 1：只读该目录的直接子项；
   * - 其余情况：按块流式读 charMask/nameOffset/flags/nameArena（必要时加 size），
   *   范围、深度与排除判断在临时读入的 parentIdx 列上做纯内存回溯。
   */
  async search(options: FsIndexSearchOptions): Promise<FsIndexSearchResult> {
    const compiled = compileNameQuery(
      options.query,
      options.mode,
      options.caseSensitive
    )
    if (compiled.tokens.length === 0) return EMPTY_RESULT
    const kindFilter = options.kind ?? "all"
    const minFileSize = options.minFileSize ?? 0
    const limit = Math.max(1, options.limit)
    const indexRoot = this.header.rootPath
    const scopeRoot = options.rootPath
      ? normalizeTreePath(options.rootPath)
      : indexRoot
    if (!isUnderPrefix(scopeRoot, indexRoot)) return EMPTY_RESULT
    const scopeIdx = this.findNodeIdxByPath(scopeRoot)
    if (scopeIdx < 0) return EMPTY_RESULT

    // 排除前缀解析成节点下标；覆盖整个索引或覆盖搜索范围本身时直接返回空
    const excluded = new Set<number>()
    for (const prefix of options.excludedPrefixes ?? []) {
      const normalized = normalizeTreePath(prefix)
      if (isUnderPrefix(scopeRoot, normalized)) return EMPTY_RESULT
      if (!isUnderPrefix(normalized, scopeRoot)) continue
      const idx = this.findNodeIdxByPath(normalized)
      if (idx > 0) excluded.add(idx)
    }

    const passesFilters = (isDir: boolean, size: number): boolean => {
      if (kindFilter === "dir" && !isDir) return false
      if (kindFilter === "file" && isDir) return false
      if (!isDir && size < minFileSize) return false
      return true
    }

    if (options.maxDepth === 1) {
      const hits: FsIndexSearchHit[] = []
      const children = this.listChildrenByIdx(scopeIdx, scopeRoot)
      for (const child of children) {
        if (excluded.has(child.idx)) continue
        if (!passesFilters(child.kind === "dir", child.size)) continue
        const bytes = Buffer.from(child.name, "utf8")
        const score = scoreCompiledNameMatch(bytes, 0, bytes.length, compiled)
        if (score < 0) continue
        if (
          !matchesPathTokens(
            child.path,
            compiled.pathTokens,
            compiled.caseSensitive
          )
        ) {
          continue
        }
        hits.push({ ...child, score })
      }
      hits.sort((a, b) => b.score - a.score || a.name.length - b.name.length)
      return {
        hits: hits.slice(0, limit),
        scannedNodes: children.length,
        truncated: hits.length > limit,
      }
    }

    const total = this.header.nodeCount
    if (total <= 1) return EMPTY_RESULT
    const { offsets } = this.header
    const handle = await fsPromises.open(this.filePath, "r")
    try {
      const needParents =
        scopeIdx !== 0 || options.maxDepth !== undefined || excluded.size > 0
      let parents: Uint32Array | null = null
      if (needParents) {
        parents = new Uint32Array(total)
        await readExactAsync(
          handle,
          asBytes(parents),
          total * 4,
          offsets.parentIdx
        )
      }

      const masks = new Uint32Array(SEARCH_CHUNK_NODES)
      const nameOffsets = new Uint32Array(SEARCH_CHUNK_NODES + 1)
      const flags = new Uint8Array(SEARCH_CHUNK_NODES)
      const sizes =
        minFileSize > 0 ? new Float64Array(SEARCH_CHUNK_NODES) : null
      let arena = Buffer.allocUnsafe(4 * 1024 * 1024)

      const requiredMask = compiled.requiredMask
      const maxCandidates = Math.max(limit * 4, 2000)
      let candidates: { idx: number; score: number }[] = []
      let minTopScore = Number.NEGATIVE_INFINITY
      let matched = 0
      let scanned = 0

      for (
        let chunkStart = 1;
        chunkStart < total;
        chunkStart += SEARCH_CHUNK_NODES
      ) {
        const count = Math.min(SEARCH_CHUNK_NODES, total - chunkStart)
        await readExactAsync(
          handle,
          asBytes(masks),
          count * 4,
          offsets.charMask + chunkStart * 4
        )
        await readExactAsync(
          handle,
          asBytes(nameOffsets),
          (count + 1) * 4,
          offsets.nameOffset + chunkStart * 4
        )
        await readExactAsync(handle, flags, count, offsets.flags + chunkStart)
        if (sizes) {
          await readExactAsync(
            handle,
            asBytes(sizes),
            count * 8,
            offsets.size + chunkStart * 8
          )
        }
        const arenaStart = nameOffsets[0]
        const arenaLength = nameOffsets[count] - arenaStart
        if (arenaLength > arena.length) arena = Buffer.allocUnsafe(arenaLength)
        if (arenaLength > 0) {
          await readExactAsync(
            handle,
            arena,
            arenaLength,
            offsets.nameArena + arenaStart
          )
        }

        for (let j = 0; j < count; j++) {
          scanned += 1
          // `&` 的结果是有符号 int32：bit31 置位时为负数，必须 >>> 0 再比较
          if ((masks[j] & requiredMask) >>> 0 !== requiredMask) continue
          const isDir = (flags[j] & NODE_FLAG_DIR) !== 0
          if (!passesFilters(isDir, sizes ? sizes[j] : 0)) continue
          const score = scoreCompiledNameMatch(
            arena,
            nameOffsets[j] - arenaStart,
            nameOffsets[j + 1] - arenaStart,
            compiled
          )
          if (score < 0) continue

          const nodeIdx = chunkStart + j
          if (parents) {
            // 祖先下标总比自身小：一路回溯到范围根即可判断归属、深度与排除
            let current = nodeIdx
            let depth = 0
            let inside = false
            while (current >= scopeIdx) {
              if (excluded.has(current)) break
              if (current === scopeIdx) {
                inside = true
                break
              }
              current = parents[current]
              depth += 1
              if (current === ROOT_PARENT_IDX) break
            }
            if (!inside || depth === 0) continue
            if (options.maxDepth !== undefined && depth > options.maxDepth) {
              continue
            }
          }

          matched += 1
          if (candidates.length >= maxCandidates && score <= minTopScore) {
            continue
          }
          if (
            compiled.pathTokens.length > 0 &&
            !matchesPathTokens(
              this.reconstructPath(nodeIdx),
              compiled.pathTokens,
              compiled.caseSensitive
            )
          ) {
            matched -= 1
            continue
          }
          candidates.push({ idx: nodeIdx, score })
          if (candidates.length >= maxCandidates * 2) {
            candidates.sort((a, b) => b.score - a.score)
            candidates = candidates.slice(0, maxCandidates)
            minTopScore = candidates[candidates.length - 1].score
          }
        }
      }

      candidates.sort((a, b) => b.score - a.score)
      const hits = candidates.slice(0, limit).map((item) => ({
        ...this.getNode(item.idx),
        score: item.score,
      }))
      return { hits, scannedNodes: scanned, truncated: matched > hits.length }
    } finally {
      await handle.close()
    }
  }

  /**
   * 按块流式收集指定子树下的文件（利用 BFS 规范序 parentIdx < idx，O(N) 单遍扫描）。
   */
  async collectFiles(options: {
    rootPath?: string
    maxDepth: number
    limit: number
    skipHidden?: boolean
    skipDirNames?: ReadonlySet<string>
    excludedPrefixes?: string[]
    filter?: (name: string) => boolean
    signal?: AbortSignal
    onProgress?: (progress: {
      scannedNodes: number
      totalNodes: number
      matchedFiles: number
    }) => void
  }): Promise<{ path: string; name: string; size: number; mtime: number }[]> {
    if (options.limit <= 0 || options.signal?.aborted) return []
    const indexRoot = this.header.rootPath
    const scopeRoot = options.rootPath
      ? normalizeTreePath(options.rootPath)
      : indexRoot
    if (!isUnderPrefix(scopeRoot, indexRoot)) return []
    const scopeIdx = this.findNodeIdxByPath(scopeRoot)
    if (scopeIdx < 0) return []

    const excluded = new Set<number>()
    for (const prefix of options.excludedPrefixes ?? []) {
      const normalized = normalizeTreePath(prefix)
      if (isUnderPrefix(scopeRoot, normalized)) return []
      if (!isUnderPrefix(normalized, scopeRoot)) continue
      const idx = this.findNodeIdxByPath(normalized)
      if (idx > 0) excluded.add(idx)
    }

    const total = this.header.nodeCount
    if (total <= 1 || scopeIdx + 1 >= total) {
      options.onProgress?.({
        scannedNodes: total,
        totalNodes: total,
        matchedFiles: 0,
      })
      return []
    }

    const { offsets } = this.header
    const handle = await fsPromises.open(this.filePath, "r")
    try {
      const parents = new Uint32Array(total)
      await readExactAsync(
        handle,
        asBytes(parents),
        total * 4,
        offsets.parentIdx
      )

      const depths = new Int16Array(total).fill(-1)
      depths[scopeIdx] = 0
      const dirPathCache = new Map<number, string>([[scopeIdx, scopeRoot]])

      const nameOffsets = new Uint32Array(SEARCH_CHUNK_NODES + 1)
      const flags = new Uint8Array(SEARCH_CHUNK_NODES)
      const sizes = new Float64Array(SEARCH_CHUNK_NODES)
      const mtimes = new Uint32Array(SEARCH_CHUNK_NODES)
      let arena = Buffer.allocUnsafe(4 * 1024 * 1024)
      const results: {
        path: string
        name: string
        size: number
        mtime: number
      }[] = []

      for (
        let chunkStart = scopeIdx + 1;
        chunkStart < total;
        chunkStart += SEARCH_CHUNK_NODES
      ) {
        if (options.signal?.aborted || results.length >= options.limit) break
        const count = Math.min(SEARCH_CHUNK_NODES, total - chunkStart)
        await readExactAsync(
          handle,
          asBytes(nameOffsets),
          (count + 1) * 4,
          offsets.nameOffset + chunkStart * 4
        )
        await readExactAsync(handle, flags, count, offsets.flags + chunkStart)
        await readExactAsync(
          handle,
          asBytes(sizes),
          count * 8,
          offsets.size + chunkStart * 8
        )
        await readExactAsync(
          handle,
          asBytes(mtimes),
          count * 4,
          offsets.mtime + chunkStart * 4
        )
        const arenaStart = nameOffsets[0]
        const arenaLength = nameOffsets[count] - arenaStart
        if (arenaLength > arena.length) arena = Buffer.allocUnsafe(arenaLength)
        if (arenaLength > 0) {
          await readExactAsync(
            handle,
            arena,
            arenaLength,
            offsets.nameArena + arenaStart
          )
        }

        for (let j = 0; j < count; j++) {
          if (results.length >= options.limit) break
          const nodeIdx = chunkStart + j
          const p = parents[nodeIdx]
          if (p === ROOT_PARENT_IDX) continue
          const pDepth = depths[p]
          if (pDepth < 0) continue
          const nextDepth = pDepth + 1
          if (nextDepth > options.maxDepth) continue
          if (excluded.has(nodeIdx)) continue

          const name = arena
            .subarray(
              nameOffsets[j] - arenaStart,
              nameOffsets[j + 1] - arenaStart
            )
            .toString("utf8")
          if (options.skipHidden && name.startsWith(".")) continue
          if (options.skipDirNames?.has(name)) continue

          const isDir = (flags[j] & NODE_FLAG_DIR) !== 0
          const parentPath = dirPathCache.get(p) ?? this.reconstructPath(p)
          const fullPath =
            parentPath === "/" ? `/${name}` : `${parentPath}/${name}`

          if (isDir) {
            if ((flags[j] & NODE_FLAG_FOLDED) === 0) {
              depths[nodeIdx] = nextDepth
              dirPathCache.set(nodeIdx, fullPath)
            }
            continue
          }

          if (options.filter && !options.filter(name)) continue
          results.push({
            path: fullPath,
            name,
            size: sizes[j],
            mtime: mtimes[j],
          })
        }

        options.onProgress?.({
          scannedNodes: Math.min(chunkStart + count, total),
          totalNodes: total,
          matchedFiles: results.length,
        })
      }
      return results
    } finally {
      await handle.close()
    }
  }
}
