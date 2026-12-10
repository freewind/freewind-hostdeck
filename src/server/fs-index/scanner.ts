import { spawn } from "node:child_process"
import { existsSync, lstatSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import readline from "node:readline"
import { CompactTree, normalizeTreePath } from "./tree"

export type ScanConfig = {
  /** 扫描根：全盘为 ["/"]，指定目录重建为 [targetDir]；只使用第一项。 */
  roots: string[]
  /** 只统计总大小、不下钻、不产生内部明细的目录名。 */
  foldedNames: Set<string>
  /** 完全不展开的路径（字节计入其父目录）。 */
  prunePaths: Set<string>
  /** 低于该大小的文件只计入所在目录，不单独成为索引节点；统一底座默认 0。 */
  minFileSize: number
  /** stat 并行进程数，传给 xargs -P。 */
  statWorkers: number
  /**
   * 遍历与批量 stat 的可执行文件。默认用 fd 与 /usr/bin/xargs；
   * 测试注入受控替身，在不扫描真实磁盘的情况下验证解析与进度。
   */
  fdBinary?: string
  xargsBinary?: string
  /** 找不到 fd 时改用 Node.js 遍历（只用于目录级重建，全盘扫描必须有 fd）。 */
  useNodeWalkFallback?: boolean
  /** Node.js 遍历的条目预算：超过即停止并标记 budgetExceeded，避免拖住任务。 */
  entryBudget?: number
}

export type ScanResult = {
  rootPath: string
  tree: CompactTree
  dirCount: number
  /** 扫描到的全部普通文件数（含折叠目录内与低于阈值的文件）。 */
  fileCount: number
  foldedCount: number
  totalSize: number
  /** 本次扫描遇到过不可读项：结果可能不完整，不能报成完整的全盘结果。 */
  incomplete: boolean
  /** Node.js 遍历超出条目预算而提前停止；此时结果不可用于更新索引。 */
  budgetExceeded: boolean
}

/** 扫描进度：全部是已经确认处理的真实数量，不是估算。 */
export type ScanProgress = {
  files: number
  dirs: number
  bytes: number
  stage: string
  currentTarget: string | null
}

export const DEFAULT_FOLDED_NAMES = [
  "node_modules",
  ".git",
  ".venv",
  "venv",
  ".build",
  "DerivedData",
  "Pods",
  ".cache",
  "__pycache__",
  ".next",
  ".nuxt",
  ".gradle",
  ".cargo",
  ".npm",
  ".pnpm-store",
] as const

const DEFAULT_FOLDED_SET: ReadonlySet<string> = new Set(DEFAULT_FOLDED_NAMES)

/** 路径的某个祖先段（不含自身）是否是折叠目录名。 */
export const isInsideFoldedDir = (target: string): boolean => {
  const segments = normalizeTreePath(target).split("/").filter(Boolean)
  for (let i = 0; i < segments.length - 1; i++) {
    if (DEFAULT_FOLDED_SET.has(segments[i])) return true
  }
  return false
}

export const isFoldedDirName = (name: string): boolean =>
  DEFAULT_FOLDED_SET.has(name)

export const defaultScanConfig = (options?: {
  root?: string
  minFileSize?: number
}): ScanConfig => ({
  roots: [options?.root ? path.resolve(options.root) : "/"],
  foldedNames: new Set(DEFAULT_FOLDED_NAMES),
  prunePaths: new Set(
    process.platform === "linux"
      ? ["/proc", "/sys", "/dev", "/run", "/mnt", "/media", "/lost+found"]
      : [
          "/System",
          "/Volumes",
          "/dev",
          "/net",
          "/home",
          "/cores",
          "/.vol",
          "/private/var/vm",
        ]
  ),
  minFileSize: options?.minFileSize ?? 0,
  statWorkers: 8,
})

const FD_CANDIDATES = [
  "/usr/local/bin/fd",
  "/opt/homebrew/bin/fd",
  "/usr/bin/fd",
  "/usr/bin/fdfind",
  path.join(os.homedir(), ".pi/agent/bin/fd"),
  path.join(os.homedir(), ".local/bin/fd"),
]

/** fd 是实测最快的遍历器；找不到则由调用方决定是否回退或报错。 */
export const resolveFdBinary = (): string | null => {
  for (const candidate of FD_CANDIDATES) {
    if (existsSync(candidate)) return candidate
  }
  const pathDirs = (process.env.PATH ?? "").split(":")
  for (const cmd of ["fd", "fdfind"]) {
    const found = pathDirs
      .map((dir) => path.join(dir, cmd))
      .find((candidate) => existsSync(candidate))
    if (found) return found
  }
  return null
}

const PROGRESS_INTERVAL_MS = 1000
const SCAN_TIMEOUT_MS = 30 * 60 * 1000

const createProgressReporter = (
  onProgress: (progress: ScanProgress) => void
) => {
  let lastAt = 0
  let lastStage = ""
  return (progress: ScanProgress, force = false): void => {
    const now = Date.now()
    if (
      !force &&
      progress.stage === lastStage &&
      now - lastAt < PROGRESS_INTERVAL_MS
    ) {
      return
    }
    lastAt = now
    lastStage = progress.stage
    onProgress(progress)
  }
}

const createTree = (config: ScanConfig, rootPath: string): CompactTree =>
  new CompactTree({
    rootPath,
    foldedNames: config.foldedNames,
    prunePaths: config.prunePaths,
    minFileSize: config.minFileSize,
  })

const toScanResult = (
  tree: CompactTree,
  incomplete: boolean,
  budgetExceeded = false
): ScanResult => ({
  rootPath: tree.rootPath,
  tree,
  dirCount: tree.dirCount,
  fileCount: tree.totalFiles,
  foldedCount: tree.foldedCount,
  totalSize: tree.totalSize,
  incomplete,
  budgetExceeded,
})

/** 跨平台 stat 参数：输出 `size\tmtime\ttype\tpath`。 */
const statArgsForPlatform = (): string[] =>
  process.platform === "linux"
    ? ["/usr/bin/stat", "-c", "%s\t%Y\t%F\t%n"]
    : ["/usr/bin/stat", "-f", "%z\t%m\t%HT\t%N"]

const isDirStatType = (type: string): boolean =>
  type === "Directory" || type === "directory"

const isRegularFileStatType = (type: string): boolean =>
  type === "Regular File" ||
  type === "regular file" ||
  type === "regular empty file"

type StatLine = { size: number; mtime: number; type: string; path: string }

/** 解析 4 列 `size\tmtime\ttype\tpath`，兼容旧替身的 3 列 `size\ttype\tpath`。 */
const parseStatLine = (line: string): StatLine | null => {
  const t1 = line.indexOf("\t")
  if (t1 < 0) return null
  const size = Number(line.slice(0, t1))
  if (!Number.isFinite(size)) return null
  const t2 = line.indexOf("\t", t1 + 1)
  if (t2 < 0) return null
  const second = line.slice(t1 + 1, t2)
  const t3 = line.indexOf("\t", t2 + 1)
  if (t3 >= 0) {
    const maybeMtime = Number(second)
    if (second.length > 0 && Number.isFinite(maybeMtime)) {
      return {
        size,
        mtime: Math.max(0, Math.floor(maybeMtime)),
        type: line.slice(t2 + 1, t3),
        path: line.slice(t3 + 1),
      }
    }
  }
  return { size, mtime: 0, type: second, path: line.slice(t2 + 1) }
}

/** 把根展开为其直接子项，跳过剪枝路径，避免无谓遍历。 */
const expandRoot = (rootPath: string, prunePaths: Set<string>): string[] => {
  let children: string[]
  try {
    children = readdirSync(rootPath)
  } catch {
    return [rootPath]
  }
  const targets: string[] = []
  for (const name of children) {
    const full = normalizeTreePath(path.posix.join(rootPath, name))
    if (prunePaths.has(full)) continue
    targets.push(full)
  }
  return targets
}

/**
 * 用 `fd` 遍历、`xargs -P` 并行 stat 取大小与修改时间，流式写入紧凑内存树。
 *
 * 每条记录要等下一个有效记录开始（或流结束）才提交：文件名里带换行时 stat 的
 * 输出会被拆成多行，先暂存再提交才能把续行接回同一个条目。
 */
export const scanFileSystem = async (
  config: ScanConfig,
  onProgress: (progress: ScanProgress) => void
): Promise<ScanResult> => {
  const rootPath = normalizeTreePath(config.roots[0] ?? "/")
  const fdBinary = config.fdBinary ?? resolveFdBinary()
  if (!fdBinary) {
    if (config.useNodeWalkFallback) {
      return scanWithNodeWalk(config, rootPath, onProgress)
    }
    throw new Error("未找到 fd 可执行文件，请先安装 fd（brew install fd）")
  }

  const tree = createTree(config, rootPath)
  try {
    tree.addDir(rootPath, Math.floor(lstatSync(rootPath).mtimeMs / 1000))
  } catch {
    // 根目录读不到 mtime 不影响统计
  }
  const searchTargets = expandRoot(rootPath, config.prunePaths)
  if (searchTargets.length === 0) return toScanResult(tree, false)

  const report = createProgressReporter(onProgress)
  report(
    {
      files: 0,
      dirs: tree.dirCount,
      bytes: 0,
      stage: `准备中（${searchTargets.length} 个目标）`,
      currentTarget: null,
    },
    true
  )

  const fdProcess = spawn(fdBinary, ["-u", "-0", ".", ...searchTargets], {
    stdio: ["ignore", "pipe", "ignore"],
  })
  const xargsProcess = spawn(
    config.xargsBinary ?? "/usr/bin/xargs",
    [
      "-0",
      "-P",
      String(config.statWorkers),
      "-n",
      "2000",
      ...statArgsForPlatform(),
    ],
    { stdio: ["pipe", "pipe", "ignore"] }
  )
  fdProcess.stdout.pipe(xargsProcess.stdin)

  // 必须先挂监听再消费流：等流读完了才挂，close 事件早已错过。
  const fdClosed = new Promise<number | null>((resolve) => {
    fdProcess.on("close", (code) => resolve(code))
  })
  const xargsClosed = new Promise<number | null>((resolve) => {
    xargsProcess.on("close", (code) => resolve(code))
  })

  let failure: Error | null = null
  const fail = (error: Error): void => {
    failure ??= error
    fdProcess.kill("SIGTERM")
    xargsProcess.kill("SIGTERM")
  }
  fdProcess.on("error", (error) =>
    fail(new Error(`无法启动 fd：${error.message}`))
  )
  xargsProcess.on("error", (error) =>
    fail(new Error(`无法启动 xargs：${error.message}`))
  )

  const timeout = setTimeout(() => {
    fail(
      new Error(
        `扫描超过 ${Math.round(SCAN_TIMEOUT_MS / 60000)} 分钟仍未结束，已中止`
      )
    )
  }, SCAN_TIMEOUT_MS)
  timeout.unref?.()

  const commit = (row: StatLine): void => {
    if (isDirStatType(row.type)) {
      tree.addDir(row.path, row.mtime)
      return
    }
    // 只统计普通文件：符号链接、设备节点等不计入，避免重复计算。
    if (!isRegularFileStatType(row.type)) return
    tree.addFile(row.path, row.size, row.mtime)
    report({
      files: tree.totalFiles,
      dirs: tree.dirCount,
      bytes: tree.totalBytes,
      stage: "统计文件",
      currentTarget: row.path,
    })
  }

  const reader = readline.createInterface({
    input: xargsProcess.stdout,
    crlfDelay: Number.POSITIVE_INFINITY,
  })
  let pending: StatLine | null = null
  for await (const line of reader) {
    const parsed = parseStatLine(line)
    if (!parsed) {
      if (pending) pending.path += `\n${line}`
      continue
    }
    if (pending) commit(pending)
    pending = parsed
  }
  if (pending) commit(pending)

  const [fdCode, xargsCode] = await Promise.all([fdClosed, xargsClosed])
  clearTimeout(timeout)

  if (failure) throw failure
  if (fdCode !== 0) {
    throw new Error(`文件遍历失败（fd 退出码 ${fdCode}），结果不完整`)
  }
  if (tree.totalFiles === 0 && rootPath === "/") {
    throw new Error("没有统计到任何文件，结果不可信")
  }

  report(
    {
      files: tree.totalFiles,
      dirs: tree.dirCount,
      bytes: tree.totalBytes,
      stage: "汇总目录",
      currentTarget: null,
    },
    true
  )
  // xargs 在单个 stat 失败（权限不足、文件刚被移走）时返回非零：如实标记为不完整。
  return toScanResult(tree, xargsCode !== 0)
}

/**
 * 纯 Node.js 遍历：用于增量变更时的小目录刷新、无 fd 环境的目录级重建与测试。
 * 迭代式遍历（不递归），带条目预算，超出即停止并标记 budgetExceeded。
 */
export const scanWithNodeWalk = (
  config: ScanConfig,
  rawRootPath: string,
  onProgress: (progress: ScanProgress) => void
): ScanResult => {
  const rootPath = normalizeTreePath(rawRootPath)
  const tree = createTree(config, rootPath)
  const report = createProgressReporter(onProgress)
  const budget = config.entryBudget ?? Number.POSITIVE_INFINITY
  let visited = 0
  let incomplete = false

  try {
    tree.addDir(rootPath, Math.floor(lstatSync(rootPath).mtimeMs / 1000))
  } catch {
    return toScanResult(tree, true)
  }

  const stack: string[] = [rootPath]
  while (stack.length > 0) {
    const dir = stack.pop() as string
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      incomplete = true
      continue
    }
    for (const name of names) {
      visited += 1
      if (visited > budget) return toScanResult(tree, incomplete, true)
      const full = dir === "/" ? `/${name}` : `${dir}/${name}`
      if (tree.isPruned(full) || config.prunePaths.has(full)) continue
      let info: ReturnType<typeof lstatSync>
      try {
        info = lstatSync(full)
      } catch {
        incomplete = true
        continue
      }
      if (info.isSymbolicLink()) continue
      const mtime = Math.floor(info.mtimeMs / 1000)
      if (info.isDirectory()) {
        tree.addDir(full, mtime)
        stack.push(full)
      } else if (info.isFile()) {
        tree.addFile(full, info.size, mtime)
        report({
          files: tree.totalFiles,
          dirs: tree.dirCount,
          bytes: tree.totalBytes,
          stage: "统计文件",
          currentTarget: full,
        })
      }
    }
  }
  return toScanResult(tree, incomplete)
}
