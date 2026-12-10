import { randomUUID } from "node:crypto"
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import { FS_INDEX_DIR } from "@server/env"
import type {
  FsIndexPatchSummary,
  FsIndexStatus,
  GrowthEntry,
  TreeNode,
} from "@shared/api-contract"
import {
  type FsIndexHeader,
  type FsIndexNode,
  FsIndexReader,
  type FsIndexSearchHit,
  writeFsIndexFile,
} from "./format"
import {
  compileNameQuery,
  type IndexSearchMode,
  matchesPathTokens,
  scoreFileNameString,
} from "./match"
import {
  defaultScanConfig,
  isFoldedDirName,
  isInsideFoldedDir,
  type ScanResult,
  scanWithNodeWalk,
} from "./scanner"
import { isUnderPrefix, normalizeTreePath } from "./tree"

type SnapshotMeta = {
  id: number
  startedAt: number
  finishedAt: number | null
  rootPath: string
  totalSize: number
  dirCount: number
  fileCount: number
  foldedCount: number
  incomplete: boolean
  indexSizeBytes: number
}

type PatchMeta = FsIndexPatchSummary & { fileName: string }

type Manifest = {
  version: 1
  currentSnapshotId: number | null
  snapshots: SnapshotMeta[]
  patches: PatchMeta[]
  updatedAt: number
}

type DeltaEntry = {
  path: string
  parent: string
  name: string
  kind: "dir" | "file"
  size: number
  mtime: number
  folded: boolean
}

/**
 * 应用内写操作产生的轻量增量层，绑定在某一份全盘快照上。
 * touched 记录每个被刷新过的路径与时间：全盘/目录重建落盘时，用它把扫描
 * 期间发生的变化按真实文件系统现状重放一次，不因重建而丢失。
 */
type Mutations = {
  baseSnapshotId: number | null
  updatedAt: number
  upserts: Record<string, DeltaEntry>
  deletedPrefixes: string[]
  dirSizeDeltas: Record<string, number>
  touched: Record<string, number>
  staleDirs: string[]
}

export type StagedIndex = { stagedPath: string; header: FsIndexHeader }

export type UnifiedSearchOptions = {
  query: string
  mode: IndexSearchMode
  caseSensitive: boolean
  rootPath: string
  maxDepth?: number
  kind?: "all" | "file" | "dir"
  limit: number
}

export type UnifiedSearchResult = {
  hits: FsIndexSearchHit[]
  scannedNodes: number
  truncated: boolean
  indexedAt: number
}

/** 增量刷新目录时就地写进 Delta 的条目上限；超过则落成独立的目录补丁。 */
const INLINE_MUTATION_LIMIT = 2_000
/** 增量刷新目录时的遍历预算；超过则只标记该目录待重建，不拖住文件任务。 */
const MUTATION_WALK_BUDGET = 50_000
const LOCK_TIMEOUT_MS = 10_000
const LOCK_STALE_MS = 60_000
const STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000

const parentOf = (target: string): string =>
  target === "/" ? "" : normalizeTreePath(path.posix.dirname(target))

const baseNameOf = (target: string): string =>
  target === "/" ? "/" : path.posix.basename(target)

/** target 相对 root 的深度：自身为 0，不在其下为 -1。 */
const depthUnder = (target: string, root: string): number => {
  if (target === root) return 0
  if (!isUnderPrefix(target, root)) return -1
  const tail = root === "/" ? target.slice(1) : target.slice(root.length + 1)
  let depth = 1
  for (let i = 0; i < tail.length; i++) {
    if (tail.charCodeAt(i) === 47) depth += 1
  }
  return depth
}

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

const safeUnlink = (filePath: string): void => {
  try {
    unlinkSync(filePath)
  } catch {
    // 旧文件清理失败不阻断主流程
  }
}

const writeJsonAtomic = (filePath: string, data: unknown): void => {
  mkdirSync(path.dirname(filePath), { recursive: true })
  const temp = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temp, JSON.stringify(data), "utf8")
  renameSync(temp, filePath)
}

const emptyManifest = (): Manifest => ({
  version: 1,
  currentSnapshotId: null,
  snapshots: [],
  patches: [],
  updatedAt: 0,
})

const emptyMutations = (baseSnapshotId: number | null): Mutations => ({
  baseSnapshotId,
  updatedAt: 0,
  upserts: {},
  deletedPrefixes: [],
  dirSizeDeltas: {},
  touched: {},
  staleDirs: [],
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const parseManifest = (raw: unknown): Manifest => {
  if (!isRecord(raw) || raw.version !== 1) return emptyManifest()
  return {
    version: 1,
    currentSnapshotId:
      typeof raw.currentSnapshotId === "number" ? raw.currentSnapshotId : null,
    snapshots: Array.isArray(raw.snapshots)
      ? (raw.snapshots as SnapshotMeta[])
      : [],
    patches: Array.isArray(raw.patches) ? (raw.patches as PatchMeta[]) : [],
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  }
}

const parseMutations = (raw: unknown): Mutations | null => {
  if (!isRecord(raw)) return null
  const baseSnapshotId =
    typeof raw.baseSnapshotId === "number" ? raw.baseSnapshotId : null
  const record = <T>(value: unknown): Record<string, T> =>
    isRecord(value) ? (value as Record<string, T>) : {}
  const list = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : []
  return {
    baseSnapshotId,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
    upserts: record<DeltaEntry>(raw.upserts),
    deletedPrefixes: list(raw.deletedPrefixes),
    dirSizeDeltas: record<number>(raw.dirSizeDeltas),
    touched: record<number>(raw.touched),
    staleDirs: list(raw.staleDirs),
  }
}

const isDeletedIn = (target: string, mutations: Mutations): boolean =>
  mutations.deletedPrefixes.some((prefix) => isUnderPrefix(target, prefix))

/** 找出覆盖 target 的最深补丁（补丁可以嵌套：更深的一定更新）。 */
const deepestPatchFor = (
  target: string,
  patches: readonly PatchMeta[]
): PatchMeta | null => {
  let best: PatchMeta | null = null
  for (const patch of patches) {
    if (!isUnderPrefix(target, patch.rootPath)) continue
    if (!best || patch.rootPath.length > best.rootPath.length) best = patch
  }
  return best
}

const toGrowthEntry = (
  node: FsIndexNode,
  baselineSize: number
): GrowthEntry => ({
  path: node.path,
  name: node.name,
  kind: node.kind,
  size: node.size,
  delta: node.size - baselineSize,
  folded: node.folded,
})

/**
 * 统一文件系统紧凑二进制索引存储（文件管理与磁盘增长的共用底座）。
 *
 * 目录结构：
 * - manifest.json：全盘快照与目录补丁清单；
 * - mutations.json：应用内写操作的增量层（墓碑 + upserts + 祖先大小差值）；
 * - snapshots/snapshot-<id>.fsidx：全盘快照（id 与磁盘增长 scan 表一致）；
 * - patches/patch-<id>.fsidx：指定目录重建产生的子树补丁；
 * - staging/：写入中的索引文件，提交时原子改名。
 *
 * 写入由任务子进程与主进程共同发生，元数据更新统一经过跨进程文件锁；
 * 读取按文件身份缓存解析结果，并且不修改缓存对象。
 */
export class FsIndexStore {
  private readonly manifestPath: string
  private readonly mutationsPath: string
  private readonly snapshotsDir: string
  private readonly patchesDir: string
  private readonly stagingDir: string
  private readonly lockPath: string
  private readonly jsonCache = new Map<
    string,
    { key: string; value: unknown }
  >()

  constructor(readonly dir: string = FS_INDEX_DIR) {
    this.manifestPath = path.join(dir, "manifest.json")
    this.mutationsPath = path.join(dir, "mutations.json")
    this.snapshotsDir = path.join(dir, "snapshots")
    this.patchesDir = path.join(dir, "patches")
    this.stagingDir = path.join(dir, "staging")
    this.lockPath = path.join(dir, ".lock")
  }

  // ---------- 元数据读写 ----------

  private readJson<T>(
    file: string,
    parse: (raw: unknown) => T,
    fallback: () => T,
    cached: boolean
  ): T {
    let identity: string
    try {
      const info = statSync(file)
      identity = `${info.ino}:${info.size}:${info.mtimeMs}`
    } catch {
      return fallback()
    }
    if (cached) {
      const hit = this.jsonCache.get(file)
      if (hit && hit.key === identity) return hit.value as T
    }
    let value: T
    try {
      value = parse(JSON.parse(readFileSync(file, "utf8")))
    } catch {
      value = fallback()
    }
    if (cached) this.jsonCache.set(file, { key: identity, value })
    return value
  }

  private manifest(cached = true): Manifest {
    return this.readJson(
      this.manifestPath,
      parseManifest,
      emptyManifest,
      cached
    )
  }

  private mutations(baseSnapshotId: number | null, cached = true): Mutations {
    const loaded = this.readJson(
      this.mutationsPath,
      parseMutations,
      () => null,
      cached
    )
    return loaded && loaded.baseSnapshotId === baseSnapshotId
      ? loaded
      : emptyMutations(baseSnapshotId)
  }

  private saveManifest(manifest: Manifest): void {
    writeJsonAtomic(this.manifestPath, manifest)
  }

  private saveMutations(mutations: Mutations): void {
    writeJsonAtomic(this.mutationsPath, mutations)
  }

  /** 跨进程互斥：任务子进程与主进程都会改元数据，读改写必须串行。 */
  private withLock<T>(fn: () => T): T {
    mkdirSync(this.dir, { recursive: true })
    const deadline = Date.now() + LOCK_TIMEOUT_MS
    for (;;) {
      try {
        const fd = openSync(this.lockPath, "wx")
        writeSync(fd, String(process.pid))
        closeSync(fd)
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
        try {
          if (Date.now() - statSync(this.lockPath).mtimeMs > LOCK_STALE_MS) {
            safeUnlink(this.lockPath)
            continue
          }
        } catch {
          continue
        }
        if (Date.now() > deadline) {
          throw new PublicOperationError(
            409,
            "文件索引正在被其它任务更新，请稍后重试"
          )
        }
        sleepSync(25)
      }
    }
    try {
      return fn()
    } finally {
      safeUnlink(this.lockPath)
    }
  }

  snapshotFilePath(snapshotId: number): string {
    return path.join(this.snapshotsDir, `snapshot-${snapshotId}.fsidx`)
  }

  private patchFilePath(fileName: string): string {
    return path.join(this.patchesDir, fileName)
  }

  hasSnapshot(snapshotId: number): boolean {
    return existsSync(this.snapshotFilePath(snapshotId))
  }

  private hasAnyIndex(manifest: Manifest): boolean {
    return manifest.currentSnapshotId !== null || manifest.patches.length > 0
  }

  private withReader<T>(
    file: string,
    fn: (reader: FsIndexReader) => T
  ): T | null {
    if (!existsSync(file)) return null
    const reader = new FsIndexReader(file)
    try {
      return fn(reader)
    } finally {
      reader.close()
    }
  }

  /** 某路径在「快照 + 补丁 + 增量」合成视图里的大小；不存在返回 null。 */
  private compositeSize(
    rawPath: string,
    manifest: Manifest,
    mutations: Mutations
  ): number | null {
    const target = normalizeTreePath(rawPath)
    const extra = mutations.dirSizeDeltas[target] ?? 0
    const upserted = mutations.upserts[target]
    if (upserted) {
      return Math.max(0, upserted.size + (upserted.kind === "dir" ? extra : 0))
    }
    if (isDeletedIn(target, mutations)) return null
    const patch = deepestPatchFor(target, manifest.patches)
    const file = patch
      ? this.patchFilePath(patch.fileName)
      : manifest.currentSnapshotId !== null
        ? this.snapshotFilePath(manifest.currentSnapshotId)
        : null
    if (!file) return null
    const node = this.withReader(file, (reader) =>
      reader.findNodeByPath(target)
    )
    if (!node) return null
    return Math.max(0, node.size + (node.kind === "dir" ? extra : 0))
  }

  private propagateDelta(
    target: string,
    delta: number,
    mutations: Mutations
  ): void {
    if (delta === 0) return
    let cursor = target
    while (cursor !== "/") {
      const parent = parentOf(cursor)
      if (!parent) break
      mutations.dirSizeDeltas[parent] =
        (mutations.dirSizeDeltas[parent] ?? 0) + delta
      cursor = parent
    }
  }

  /** 把 target 子树从合成视图里移除：清掉其下的增量记录并加墓碑。 */
  private markDeleted(target: string, mutations: Mutations): void {
    for (const key of Object.keys(mutations.upserts)) {
      if (isUnderPrefix(key, target)) delete mutations.upserts[key]
    }
    for (const key of Object.keys(mutations.dirSizeDeltas)) {
      if (isUnderPrefix(key, target)) delete mutations.dirSizeDeltas[key]
    }
    if (!isDeletedIn(target, mutations)) {
      mutations.deletedPrefixes = [
        ...mutations.deletedPrefixes.filter(
          (prefix) => !isUnderPrefix(prefix, target)
        ),
        target,
      ]
    }
  }

  private clearUnder(root: string, mutations: Mutations): void {
    for (const key of Object.keys(mutations.upserts)) {
      if (isUnderPrefix(key, root)) delete mutations.upserts[key]
    }
    for (const key of Object.keys(mutations.dirSizeDeltas)) {
      if (isUnderPrefix(key, root)) delete mutations.dirSizeDeltas[key]
    }
    mutations.deletedPrefixes = mutations.deletedPrefixes.filter(
      (prefix) => !isUnderPrefix(prefix, root)
    )
    mutations.staleDirs = mutations.staleDirs.filter(
      (dir) => !isUnderPrefix(dir, root)
    )
  }

  private touchedSince(
    mutations: Mutations,
    since: number,
    root: string
  ): string[] {
    return Object.entries(mutations.touched)
      .filter(([target, at]) => at >= since && isUnderPrefix(target, root))
      .map(([target]) => target)
  }

  private cleanupStaging(): void {
    try {
      for (const name of readdirSync(this.stagingDir)) {
        const file = path.join(this.stagingDir, name)
        if (Date.now() - statSync(file).mtimeMs > STAGING_MAX_AGE_MS) {
          safeUnlink(file)
        }
      }
    } catch {
      // staging 目录不存在或不可读时忽略
    }
  }

  // ---------- 写入：快照与补丁 ----------

  /** 把扫描结果写成暂存 `.fsidx`；提交前不影响任何读者。 */
  stageIndexFile(result: ScanResult, createdAtMs: number): StagedIndex {
    const stagedPath = path.join(this.stagingDir, `${randomUUID()}.fsidx`)
    const header = writeFsIndexFile(stagedPath, result.tree, {
      createdAtMs,
      incomplete: result.incomplete,
    })
    return { stagedPath, header }
  }

  discardStaged(staged: StagedIndex): void {
    safeUnlink(staged.stagedPath)
  }

  /**
   * 提交一份全盘快照：成为新的基准，重置增量层。
   * 扫描开始后才构建的目录补丁继续保留（它们比本次扫描更新），
   * 扫描开始后发生的应用内写操作按真实文件系统现状重放。
   */
  commitFullSnapshot(
    staged: StagedIndex,
    options: {
      snapshotId: number
      startedAt: number
      finishedAt: number
      result: ScanResult
    }
  ): void {
    const finalPath = this.snapshotFilePath(options.snapshotId)
    mkdirSync(this.snapshotsDir, { recursive: true })
    const replay = this.withLock(() => {
      renameSync(staged.stagedPath, finalPath)
      const manifest = this.manifest(false)
      const previous = this.mutations(manifest.currentSnapshotId, false)
      const replayPaths = this.touchedSince(previous, options.startedAt, "/")

      const meta: SnapshotMeta = {
        id: options.snapshotId,
        startedAt: options.startedAt,
        finishedAt: options.finishedAt,
        rootPath: staged.header.rootPath,
        totalSize: staged.header.totalSize,
        dirCount: staged.header.dirCount,
        fileCount: staged.header.fileCount,
        foldedCount: staged.header.foldedCount,
        incomplete: options.result.incomplete,
        indexSizeBytes: staged.header.fileSizeBytes,
      }
      manifest.snapshots = [
        meta,
        ...manifest.snapshots.filter((item) => item.id !== meta.id),
      ].sort((a, b) => b.startedAt - a.startedAt || b.id - a.id)
      manifest.currentSnapshotId = manifest.snapshots[0]?.id ?? meta.id

      const fresh = emptyMutations(manifest.currentSnapshotId)
      const kept: PatchMeta[] = []
      for (const patch of manifest.patches) {
        if (patch.builtAt >= options.startedAt) kept.push(patch)
        else safeUnlink(this.patchFilePath(patch.fileName))
      }
      // 保留的补丁比新快照更新：把两者对该子树大小的差值补到祖先目录
      for (const patch of kept) {
        const baseSize =
          this.withReader(finalPath, (reader) =>
            reader.findNodeByPath(patch.rootPath)
          )?.size ?? 0
        this.propagateDelta(patch.rootPath, patch.totalSize - baseSize, fresh)
      }
      manifest.patches = kept
      manifest.updatedAt = options.finishedAt
      fresh.updatedAt = options.finishedAt
      this.saveManifest(manifest)
      this.saveMutations(fresh)
      return replayPaths
    })
    this.cleanupStaging()
    if (replay.length > 0) this.applyFileMutations(replay)
  }

  /** 测试与简单场景用：暂存并立即提交一份全盘快照。 */
  saveFullSnapshot(
    result: ScanResult,
    options: { snapshotId: number; startedAt: number; finishedAt: number }
  ): FsIndexHeader {
    const staged = this.stageIndexFile(result, options.finishedAt * 1000)
    try {
      this.commitFullSnapshot(staged, { ...options, result })
    } catch (error) {
      this.discardStaged(staged)
      throw error
    }
    return staged.header
  }

  /**
   * 指定目录重建：把目录扫描结果提交为子树补丁。
   * 被它覆盖的更旧补丁与增量记录作废，祖先目录大小按新旧差值修正，
   * 扫描开始后在该目录内发生的应用内写操作随后重放。
   */
  saveSubtreePatch(
    result: ScanResult,
    options: { startedAt: number; builtAt: number }
  ): { patch: FsIndexPatchSummary; header: FsIndexHeader } {
    const staged = this.stageIndexFile(result, options.builtAt * 1000)
    const rootPath = staged.header.rootPath
    const patchId = randomUUID().slice(0, 12)
    const fileName = `patch-${patchId}.fsidx`
    const patch: PatchMeta = {
      id: patchId,
      rootPath,
      builtAt: options.builtAt,
      dirCount: staged.header.dirCount,
      fileCount: staged.header.fileCount,
      totalSize: staged.header.totalSize,
      indexSizeBytes: staged.header.fileSizeBytes,
      incomplete: result.incomplete,
      fileName,
    }
    mkdirSync(this.patchesDir, { recursive: true })

    let replay: string[] = []
    try {
      replay = this.withLock(() => {
        const manifest = this.manifest(false)
        const mutations = this.mutations(manifest.currentSnapshotId, false)
        const oldSize = this.compositeSize(rootPath, manifest, mutations)
        renameSync(staged.stagedPath, this.patchFilePath(fileName))

        const kept: PatchMeta[] = []
        for (const existing of manifest.patches) {
          if (isUnderPrefix(existing.rootPath, rootPath)) {
            safeUnlink(this.patchFilePath(existing.fileName))
          } else {
            kept.push(existing)
          }
        }
        manifest.patches = [patch, ...kept]
        manifest.updatedAt = options.builtAt

        const replayPaths = this.touchedSince(
          mutations,
          options.startedAt,
          rootPath
        )
        this.clearUnder(rootPath, mutations)
        // 旧视图里不存在且位于折叠目录内：折叠目录大小早已包含它，不能再加一次
        const delta =
          oldSize === null && isInsideFoldedDir(rootPath)
            ? 0
            : patch.totalSize - (oldSize ?? 0)
        this.propagateDelta(rootPath, delta, mutations)
        mutations.updatedAt = options.builtAt
        this.saveManifest(manifest)
        this.saveMutations(mutations)
        return replayPaths
      })
    } catch (error) {
      this.discardStaged(staged)
      throw error
    }
    if (replay.length > 0) this.applyFileMutations(replay)

    const { fileName: _fileName, ...summary } = patch
    return { patch: summary, header: staged.header }
  }

  /**
   * 文件管理写操作后的增量刷新：按真实文件系统现状刷新受影响路径。
   * 先在锁外探测（lstat / 有预算的目录遍历），再在锁内合并，避免长时间占锁。
   */
  applyFileMutations(
    rawPaths: readonly string[],
    options?: { walkBudget?: number }
  ): void {
    const targets = Array.from(new Set(rawPaths.map(normalizeTreePath))).filter(
      // 折叠目录内部不单独建索引，大小在下次重建时校准
      (target) => !isInsideFoldedDir(target)
    )
    if (targets.length === 0) return
    if (!this.hasAnyIndex(this.manifest())) return

    const walkBudget = options?.walkBudget ?? MUTATION_WALK_BUDGET

    type Probe =
      | { target: string; kind: "missing" }
      | { target: string; kind: "file"; size: number; mtime: number }
      | { target: string; kind: "dir"; result: ScanResult; mtime: number }
      | { target: string; kind: "stale"; mtime: number }

    const probes: Probe[] = []
    for (const target of targets) {
      let info: ReturnType<typeof lstatSync> | null = null
      try {
        info = lstatSync(target)
      } catch {
        info = null
      }
      if (!info) {
        probes.push({ target, kind: "missing" })
        continue
      }
      const mtime = Math.floor(info.mtimeMs / 1000)
      if (info.isFile()) {
        probes.push({ target, kind: "file", size: info.size, mtime })
      } else if (info.isDirectory()) {
        const config = defaultScanConfig({ root: target })
        config.entryBudget = walkBudget
        const result = scanWithNodeWalk(config, target, () => {})
        probes.push(
          result.budgetExceeded
            ? { target, kind: "stale", mtime }
            : { target, kind: "dir", result, mtime }
        )
      }
    }

    const now = Date.now() / 1000
    const largeDirs: ScanResult[] = []
    this.withLock(() => {
      const manifest = this.manifest(false)
      if (!this.hasAnyIndex(manifest)) return
      const mutations = this.mutations(manifest.currentSnapshotId, false)

      for (const probe of probes) {
        const { target } = probe
        mutations.touched[target] = now
        const oldSize = this.compositeSize(target, manifest, mutations)

        if (probe.kind === "missing") {
          this.markDeleted(target, mutations)
          mutations.staleDirs = mutations.staleDirs.filter(
            (dir) => !isUnderPrefix(dir, target)
          )
          this.propagateDelta(target, -(oldSize ?? 0), mutations)
          continue
        }

        if (probe.kind === "file") {
          mutations.deletedPrefixes = mutations.deletedPrefixes.filter(
            (prefix) => prefix !== target
          )
          mutations.upserts[target] = {
            path: target,
            parent: parentOf(target),
            name: baseNameOf(target),
            kind: "file",
            size: probe.size,
            mtime: probe.mtime,
            folded: false,
          }
          this.propagateDelta(target, probe.size - (oldSize ?? 0), mutations)
          continue
        }

        if (probe.kind === "stale") {
          // 目录太大来不及刷新：只登记目录本身并提示待重建，不冒充已知大小
          this.markDeleted(target, mutations)
          mutations.upserts[target] = {
            path: target,
            parent: parentOf(target),
            name: baseNameOf(target),
            kind: "dir",
            size: 0,
            mtime: probe.mtime,
            folded: false,
          }
          if (!mutations.staleDirs.includes(target))
            mutations.staleDirs.push(target)
          this.propagateDelta(target, -(oldSize ?? 0), mutations)
          continue
        }

        if (probe.result.tree.nodeCount > INLINE_MUTATION_LIMIT) {
          largeDirs.push(probe.result)
          continue
        }
        this.markDeleted(target, mutations)
        mutations.staleDirs = mutations.staleDirs.filter(
          (dir) => !isUnderPrefix(dir, target)
        )
        const entries = isFoldedDirName(baseNameOf(target))
          ? probe.result.tree
              .toEntries()
              .filter((entry) => entry.path === target)
              .map((entry) => ({ ...entry, folded: true }))
          : probe.result.tree.toEntries()
        for (const entry of entries) {
          mutations.upserts[entry.path] = {
            ...entry,
            parent: parentOf(entry.path),
            name: baseNameOf(entry.path),
          }
        }
        this.propagateDelta(
          target,
          Math.round(probe.result.totalSize) - (oldSize ?? 0),
          mutations
        )
      }

      mutations.updatedAt = now
      manifest.updatedAt = now
      this.saveMutations(mutations)
      this.saveManifest(manifest)
    })

    for (const result of largeDirs) {
      this.saveSubtreePatch(result, { startedAt: now, builtAt: now })
    }
  }

  // ---------- 读取：状态、目录大小、搜索 ----------

  getStatus(): FsIndexStatus {
    const manifest = this.manifest()
    const base =
      manifest.snapshots.find(
        (item) => item.id === manifest.currentSnapshotId
      ) ?? null
    const mutations = this.mutations(manifest.currentSnapshotId)
    const patchBytes = manifest.patches.reduce(
      (sum, patch) => sum + patch.indexSizeBytes,
      0
    )
    const sum = (pick: (patch: PatchMeta) => number): number =>
      manifest.patches.reduce((total, patch) => total + pick(patch), 0)
    return {
      ready: this.hasAnyIndex(manifest),
      baseSnapshotId: base?.id ?? null,
      baseBuiltAt: base ? (base.finishedAt ?? base.startedAt) : null,
      updatedAt: manifest.updatedAt > 0 ? manifest.updatedAt : null,
      dirCount: base ? base.dirCount : sum((patch) => patch.dirCount),
      fileCount: base ? base.fileCount : sum((patch) => patch.fileCount),
      foldedCount: base?.foldedCount ?? 0,
      totalSize: base
        ? Math.max(
            0,
            base.totalSize + (mutations.dirSizeDeltas[base.rootPath] ?? 0)
          )
        : sum((patch) => patch.totalSize),
      indexSizeBytes: (base?.indexSizeBytes ?? 0) + patchBytes,
      incomplete: base
        ? base.incomplete
        : manifest.patches.some((p) => p.incomplete),
      patchCount: manifest.patches.length,
      patches: manifest.patches.map(({ fileName: _fileName, ...rest }) => rest),
      mutationCount:
        Object.keys(mutations.upserts).length +
        mutations.deletedPrefixes.length,
      staleDirs: mutations.staleDirs,
    }
  }

  /**
   * 某目录下各直接子目录的索引聚合大小（供文件管理列表展示）。
   * 只定位目录一次并批量读取子项，不对每个子目录单独查找。
   */
  getChildDirectorySizes(rawDir: string): Map<string, number> {
    const result = new Map<string, number>()
    const manifest = this.manifest()
    if (!this.hasAnyIndex(manifest)) return result
    const mutations = this.mutations(manifest.currentSnapshotId)
    const dir = normalizeTreePath(rawDir)

    if (!isDeletedIn(dir, mutations)) {
      const patch = deepestPatchFor(dir, manifest.patches)
      const file = patch
        ? this.patchFilePath(patch.fileName)
        : manifest.currentSnapshotId !== null
          ? this.snapshotFilePath(manifest.currentSnapshotId)
          : null
      const children = file
        ? (this.withReader(file, (reader) => reader.listChildrenByPath(dir)) ??
          [])
        : []
      for (const child of children) {
        if (child.kind === "dir") result.set(child.path, child.size)
      }
      // 直接子目录本身就是更新的补丁根时，以补丁里的总大小为准
      for (const other of manifest.patches) {
        if (parentOf(other.rootPath) === dir && other !== patch) {
          result.set(other.rootPath, other.totalSize)
        }
      }
    }
    for (const key of [...result.keys()]) {
      if (isDeletedIn(key, mutations)) result.delete(key)
    }
    for (const entry of Object.values(mutations.upserts)) {
      if (entry.kind === "dir" && entry.parent === dir) {
        result.set(entry.path, entry.size)
      }
    }
    for (const [key, size] of result) {
      result.set(key, Math.max(0, size + (mutations.dirSizeDeltas[key] ?? 0)))
    }
    return result
  }

  /**
   * 合成搜索：目录补丁（新）→ 全盘快照（基准）→ 增量层，按路径去重取最高分。
   * 没有任何索引时返回 null，由调用方回退到实时扫描。
   */
  async search(
    options: UnifiedSearchOptions
  ): Promise<UnifiedSearchResult | null> {
    const manifest = this.manifest()
    if (!this.hasAnyIndex(manifest)) return null
    const mutations = this.mutations(manifest.currentSnapshotId)
    const scopeRoot = normalizeTreePath(options.rootPath)
    const kind = options.kind ?? "all"
    const compiled = compileNameQuery(
      options.query,
      options.mode,
      options.caseSensitive
    )

    const deleted = mutations.deletedPrefixes
    const upserts = Object.values(mutations.upserts)
    // 文件级 upsert 不在墓碑下，需要按精确路径遮住快照/补丁里的旧记录
    const exactOverrides = upserts
      .map((entry) => entry.path)
      .filter(
        (target) => !deleted.some((prefix) => isUnderPrefix(target, prefix))
      )
    const baseExcludes = [...deleted, ...exactOverrides]

    const merged = new Map<string, FsIndexSearchHit>()
    let scannedNodes = 0
    let truncated = false
    const addHit = (hit: FsIndexSearchHit): void => {
      const existing = merged.get(hit.path)
      if (!existing || hit.score > existing.score) merged.set(hit.path, hit)
    }
    const withDirDelta = (hit: FsIndexSearchHit): FsIndexSearchHit => {
      const extra = hit.kind === "dir" ? mutations.dirSizeDeltas[hit.path] : 0
      return extra ? { ...hit, size: Math.max(0, hit.size + extra) } : hit
    }
    const scoreSynthetic = (
      target: string,
      entryKind: "dir" | "file"
    ): number => {
      if (kind !== "all" && kind !== entryKind) return -1
      const depth = depthUnder(target, scopeRoot)
      if (depth <= 0) return -1
      if (options.maxDepth !== undefined && depth > options.maxDepth) return -1
      const score = scoreFileNameString(baseNameOf(target), compiled)
      if (score < 0) return -1
      return matchesPathTokens(
        target,
        compiled.pathTokens,
        compiled.caseSensitive
      )
        ? score
        : -1
    }

    // 1. 目录补丁：每个补丁排除嵌套在它里面的更新补丁
    for (const patch of manifest.patches) {
      const scopeInside = isUnderPrefix(scopeRoot, patch.rootPath)
      const patchInside = isUnderPrefix(patch.rootPath, scopeRoot)
      if (!scopeInside && !patchInside) continue

      // 补丁根目录自身（位于搜索范围之下时）作为一个候选
      if (
        !scopeInside &&
        !isDeletedIn(patch.rootPath, mutations) &&
        !exactOverrides.includes(patch.rootPath)
      ) {
        const score = scoreSynthetic(patch.rootPath, "dir")
        if (score >= 0) {
          addHit(
            withDirDelta({
              idx: 0,
              parentIdx: -1,
              path: patch.rootPath,
              name: baseNameOf(patch.rootPath),
              kind: "dir",
              size: patch.totalSize,
              mtime: Math.floor(patch.builtAt),
              folded: false,
              score,
            })
          )
        }
      }

      const effectiveRoot = scopeInside ? scopeRoot : patch.rootPath
      const remainingDepth =
        options.maxDepth === undefined
          ? undefined
          : options.maxDepth - depthUnder(effectiveRoot, scopeRoot)
      if (remainingDepth !== undefined && remainingDepth <= 0) continue

      const nested = manifest.patches
        .filter(
          (other) =>
            other !== patch &&
            other.rootPath !== patch.rootPath &&
            isUnderPrefix(other.rootPath, patch.rootPath)
        )
        .map((other) => other.rootPath)
      const found = await this.withReaderAsync(
        this.patchFilePath(patch.fileName),
        (reader) =>
          reader.search({
            query: options.query,
            mode: options.mode,
            caseSensitive: options.caseSensitive,
            rootPath: effectiveRoot,
            maxDepth: remainingDepth,
            kind,
            excludedPrefixes: [...baseExcludes, ...nested],
            limit: options.limit,
          })
      )
      if (!found) continue
      scannedNodes += found.scannedNodes
      truncated ||= found.truncated
      for (const hit of found.hits) addHit(withDirDelta(hit))
    }

    // 2. 全盘快照：排除全部补丁区域、墓碑与精确覆盖
    if (manifest.currentSnapshotId !== null) {
      const found = await this.withReaderAsync(
        this.snapshotFilePath(manifest.currentSnapshotId),
        (reader) =>
          reader.search({
            query: options.query,
            mode: options.mode,
            caseSensitive: options.caseSensitive,
            rootPath: scopeRoot,
            maxDepth: options.maxDepth,
            kind,
            excludedPrefixes: [
              ...baseExcludes,
              ...manifest.patches.map((patch) => patch.rootPath),
            ],
            limit: options.limit,
          })
      )
      if (found) {
        scannedNodes += found.scannedNodes
        truncated ||= found.truncated
        for (const hit of found.hits) addHit(withDirDelta(hit))
      }
    }

    // 3. 增量层
    for (const entry of upserts) {
      scannedNodes += 1
      const score = scoreSynthetic(entry.path, entry.kind)
      if (score < 0) continue
      addHit(
        withDirDelta({
          idx: -1,
          parentIdx: -1,
          path: entry.path,
          name: entry.name,
          kind: entry.kind,
          size: entry.size,
          mtime: entry.mtime,
          folded: entry.folded,
          score,
        })
      )
    }

    const sorted = [...merged.values()].sort(
      (a, b) =>
        b.score - a.score || a.name.length - b.name.length || b.size - a.size
    )
    return {
      hits: sorted.slice(0, options.limit),
      scannedNodes,
      truncated: truncated || sorted.length > options.limit,
      indexedAt: manifest.updatedAt,
    }
  }

  private async withReaderAsync<T>(
    file: string,
    fn: (reader: FsIndexReader) => Promise<T>
  ): Promise<T | null> {
    if (!existsSync(file)) return null
    const reader = new FsIndexReader(file)
    try {
      return await fn(reader)
    } finally {
      reader.close()
    }
  }

  // ---------- 磁盘增长：按快照读取 ----------

  deleteSnapshots(ids: readonly number[]): number {
    if (ids.length === 0) return 0
    const idSet = new Set(ids)
    return this.withLock(() => {
      const manifest = this.manifest(false)
      let removed = 0
      for (const id of ids) {
        if (existsSync(this.snapshotFilePath(id))) {
          safeUnlink(this.snapshotFilePath(id))
          removed += 1
        }
      }
      const before = manifest.currentSnapshotId
      manifest.snapshots = manifest.snapshots.filter(
        (item) => !idSet.has(item.id)
      )
      manifest.currentSnapshotId = manifest.snapshots[0]?.id ?? null
      if (manifest.currentSnapshotId !== before) {
        // 基准换了，原增量层失效（下次重建会重新校准）
        this.saveMutations(emptyMutations(manifest.currentSnapshotId))
      }
      this.saveManifest(manifest)
      return removed
    })
  }

  private openSnapshotPair(scanId: number, baselineScanId: number | null) {
    if (!this.hasSnapshot(scanId)) return null
    const current = new FsIndexReader(this.snapshotFilePath(scanId))
    const baseline =
      baselineScanId !== null && this.hasSnapshot(baselineScanId)
        ? new FsIndexReader(this.snapshotFilePath(baselineScanId))
        : null
    return {
      current,
      baseline,
      close: () => {
        current.close()
        baseline?.close()
      },
    }
  }

  /**
   * 读取快照某目录的直接子项或关键词结果，并与基线快照算增长差值。
   * minFileSize 过滤掉小文件（目录不受影响），保持磁盘增长视图聚焦大项。
   */
  async listSnapshotEntries(options: {
    scanId: number
    baselineScanId: number | null
    parent: string
    keyword?: string
    limit: number
    minFileSize: number
    /** 基线是迁移前的 SQLite 快照时，用它查旧大小。 */
    legacyBaselineSize?: (entryPath: string) => number
  }): Promise<GrowthEntry[] | null> {
    const pair = this.openSnapshotPair(options.scanId, options.baselineScanId)
    if (!pair) return null
    const { current, baseline } = pair
    const baselineSize = (entryPath: string): number =>
      baseline
        ? (baseline.findNodeByPath(entryPath)?.size ?? 0)
        : (options.legacyBaselineSize?.(entryPath) ?? 0)
    try {
      const keyword = options.keyword?.trim()
      if (keyword) {
        const found = await current.search({
          query: keyword,
          mode: "substring",
          caseSensitive: false,
          minFileSize: options.minFileSize,
          limit: options.limit,
        })
        return found.hits
          .map((node) => toGrowthEntry(node, baselineSize(node.path)))
          .sort((a, b) => b.delta - a.delta || b.size - a.size)
      }
      // parent 为空串表示根节点本身（与磁盘增长契约一致）
      if (options.parent === "") {
        const root = current.getNode(0)
        return [toGrowthEntry(root, baselineSize(root.path))]
      }
      const parent = normalizeTreePath(options.parent)
      const children = current
        .listChildrenByPath(parent)
        .filter(
          (node) => node.kind === "dir" || node.size >= options.minFileSize
        )
      const baselineChildren = new Map<string, number>()
      if (baseline) {
        for (const child of baseline.listChildrenByPath(parent)) {
          baselineChildren.set(child.path, child.size)
        }
      }
      return children
        .map((node) =>
          toGrowthEntry(
            node,
            baseline
              ? (baselineChildren.get(node.path) ?? 0)
              : (options.legacyBaselineSize?.(node.path) ?? 0)
          )
        )
        .sort((a, b) => b.delta - a.delta || b.size - a.size)
        .slice(0, options.limit)
    } finally {
      pair.close()
    }
  }

  getSnapshotEntry(options: {
    scanId: number
    baselineScanId: number | null
    path: string
    legacyBaselineSize?: (entryPath: string) => number
  }): GrowthEntry | null {
    if (options.path === "") return null
    const pair = this.openSnapshotPair(options.scanId, options.baselineScanId)
    if (!pair) return null
    try {
      const node = pair.current.findNodeByPath(options.path)
      if (!node) return null
      const base = pair.baseline
        ? (pair.baseline.findNodeByPath(node.path)?.size ?? 0)
        : (options.legacyBaselineSize?.(node.path) ?? 0)
      return toGrowthEntry(node, base)
    } finally {
      pair.close()
    }
  }

  /** 分布图子树：每层最多 400 个子项，按增长排序；基线大小随父目录批量读取。 */
  getSnapshotSubtree(options: {
    scanId: number
    baselineScanId: number | null
    path: string
    depth: number
    minFileSize: number
    legacyBaselineSize?: (entryPath: string) => number
  }): TreeNode | null {
    const pair = this.openSnapshotPair(options.scanId, options.baselineScanId)
    if (!pair) return null
    const { current, baseline } = pair
    const legacy = (entryPath: string): number =>
      options.legacyBaselineSize?.(entryPath) ?? 0
    try {
      const build = (
        node: FsIndexNode,
        baseSize: number,
        remaining: number
      ): TreeNode => {
        const entry = toGrowthEntry(node, baseSize)
        if (remaining <= 1 || node.kind !== "dir" || node.folded) {
          return { ...entry, children: [] }
        }
        const baseMap = new Map<string, number>()
        if (baseline) {
          for (const child of baseline.listChildrenByPath(node.path)) {
            baseMap.set(child.path, child.size)
          }
        }
        const children = current
          .listChildrenByIdx(node.idx, node.path)
          .filter(
            (child) => child.kind === "dir" || child.size >= options.minFileSize
          )
          .map((child) => {
            const childBase = baseline
              ? (baseMap.get(child.path) ?? 0)
              : legacy(child.path)
            return { child, childBase, delta: child.size - childBase }
          })
          .sort((a, b) => b.delta - a.delta || b.child.size - a.child.size)
          .slice(0, 400)
          .map((item) => build(item.child, item.childBase, remaining - 1))
        return { ...entry, children }
      }
      const root = current.findNodeByPath(options.path || "/")
      if (!root) return null
      const rootBase = baseline
        ? (baseline.findNodeByPath(root.path)?.size ?? 0)
        : legacy(root.path)
      return build(root, rootBase, options.depth)
    } finally {
      pair.close()
    }
  }
}

let sharedStore: FsIndexStore | null = null

export const getFsIndexStore = (): FsIndexStore => {
  sharedStore ??= new FsIndexStore()
  return sharedStore
}

/** 写操作后尽力做增量刷新：索引维护失败不影响真实文件操作的结果。 */
export const recordFsMutationsBestEffort = (
  paths: readonly string[],
  store: FsIndexStore = getFsIndexStore()
): void => {
  try {
    store.applyFileMutations(paths)
  } catch (error) {
    console.warn(
      `[hostdeck] 文件索引增量更新失败（下次重建时校准）：${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }
}
