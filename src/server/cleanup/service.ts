import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { lstat, readdir, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { moveToTrashWithDest } from "@server/common/file-actions"
import {
  type FreewindFsIndexClient,
  getFsIndexClient,
} from "@server/fs-index/client"
import type {
  CleanupCategory,
  CleanupCategoryMeta,
  CleanupDeleteMode,
  CleanupDiskSpace,
  CleanupExecuteResult,
  CleanupItem,
  CleanupScanMode,
  CleanupScanResponse,
  CleanupSizeEntry,
  CleanupSizeStatus,
  TaskProgress,
} from "@shared/api-contract"
import {
  ALLOWED_ARCHIVE_EXTS,
  CLEANUP_CATEGORY_MAP,
  CLEANUP_CATEGORY_SPECS,
  FIXED_CACHE_SPECS,
  isAllowedCleanupTarget,
  isUpdaterCacheName,
  LIBRARY_CACHE_PACKAGE_NAMES,
  PROJECT_ARTIFACT_RULES,
  SKIP_LIBRARY_CACHE_NAMES,
} from "./rules"

const SIZE_CACHE_TTL_MS = 60_000
const SIZE_MEASURE_TIMEOUT_MS = 15_000
const SIZE_MEASURE_CONCURRENCY = 4

type CachedSize = {
  entry: CleanupSizeEntry
  cachedAt: number
}

const sizeCache = new Map<string, CachedSize>()

export const clearCleanupSizeCache = (): void => {
  sizeCache.clear()
}

const readDiskSpace = (mountPoint: string): Promise<CleanupDiskSpace | null> =>
  new Promise((resolve) => {
    execFile(
      "/bin/df",
      ["-k", mountPoint],
      { timeout: 5_000 },
      (error, stdout) => {
        if (error) {
          resolve(null)
          return
        }
        const lines = stdout
          .trim()
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
        const dataLine = lines[lines.length - 1]
        if (!dataLine) {
          resolve(null)
          return
        }
        const parts = dataLine.split(/\s+/)
        if (parts.length < 6) {
          resolve(null)
          return
        }
        const totalKb = Number.parseInt(parts[1] ?? "", 10)
        const usedKb = Number.parseInt(parts[2] ?? "", 10)
        const availKb = Number.parseInt(parts[3] ?? "", 10)
        if (
          !Number.isFinite(totalKb) ||
          !Number.isFinite(usedKb) ||
          !Number.isFinite(availKb) ||
          totalKb <= 0
        ) {
          resolve(null)
          return
        }
        const totalBytes = totalKb * 1024
        const usedBytes = usedKb * 1024
        const availableBytes = availKb * 1024
        const capacityPercent = Math.min(
          100,
          Math.max(0, Math.round((usedBytes / totalBytes) * 100))
        )
        resolve({
          mountPoint: parts[parts.length - 1] ?? mountPoint,
          totalBytes,
          usedBytes,
          availableBytes,
          capacityPercent,
        })
      }
    )
  })

const measureWithDu = (
  target: string
): Promise<{
  sizeBytes: number | null
  status: CleanupSizeStatus
  error: string | null
}> =>
  new Promise((resolve) => {
    execFile(
      "/usr/bin/du",
      ["-sk", target],
      { timeout: SIZE_MEASURE_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (stdout) {
          const firstLine = stdout.trim().split("\n").pop() ?? ""
          const kb = Number.parseInt(firstLine.split(/\s+/)[0] ?? "", 10)
          if (Number.isFinite(kb) && kb >= 0) {
            resolve({
              sizeBytes: kb * 1024,
              status: "ok",
              error: null,
            })
            return
          }
        }
        if (error) {
          const err = error as NodeJS.ErrnoException & {
            killed?: boolean
            signal?: NodeJS.Signals | null
          }
          if (err.killed || err.signal === "SIGTERM") {
            resolve({
              sizeBytes: null,
              status: "timeout",
              error: "目录较大，测量超时（15 秒）",
            })
            return
          }
          const detail = (stderr || err.message || "").trim()
          if (
            detail.includes("Operation not permitted") ||
            detail.includes("Permission denied")
          ) {
            resolve({
              sizeBytes: null,
              status: "permission_denied",
              error: "无权限读取该目录大小",
            })
            return
          }
          resolve({
            sizeBytes: null,
            status: "error",
            error: detail || "测量失败",
          })
          return
        }
        resolve({ sizeBytes: null, status: "error", error: "未返回大小" })
      }
    )
  })

const measureOne = async (
  rawPath: string,
  homeDir: string,
  force: boolean
): Promise<CleanupSizeEntry> => {
  const check = isAllowedCleanupTarget(rawPath, homeDir)
  if (!check.allowed) {
    return {
      path: rawPath,
      sizeBytes: null,
      status: "error",
      error: check.reason,
    }
  }
  const target = check.normalized
  if (!force) {
    const hit = sizeCache.get(target)
    if (hit && Date.now() - hit.cachedAt < SIZE_CACHE_TTL_MS) {
      return hit.entry
    }
  }
  try {
    const info = await lstat(target)
    if (!info.isDirectory()) {
      const entry: CleanupSizeEntry = {
        path: target,
        sizeBytes: info.size,
        status: "ok",
        error: null,
      }
      sizeCache.set(target, { entry, cachedAt: Date.now() })
      return entry
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code === "ENOENT") {
      return {
        path: target,
        sizeBytes: null,
        status: "missing",
        error: "目标已不存在",
      }
    }
    if (code === "EACCES" || code === "EPERM") {
      return {
        path: target,
        sizeBytes: null,
        status: "permission_denied",
        error: "无权限读取",
      }
    }
    return {
      path: target,
      sizeBytes: null,
      status: "error",
      error: error instanceof Error ? error.message : "读取失败",
    }
  }

  const measured = await measureWithDu(target)
  const entry: CleanupSizeEntry = {
    path: target,
    sizeBytes: measured.sizeBytes,
    status: measured.status,
    error: measured.error,
  }
  if (measured.status === "ok" || measured.status === "permission_denied") {
    sizeCache.set(target, { entry, cachedAt: Date.now() })
  }
  return entry
}

export const measureCleanupSizes = async (
  paths: readonly string[],
  options?: { force?: boolean; homeDir?: string }
): Promise<CleanupSizeEntry[]> => {
  const homeDir = options?.homeDir ?? os.homedir()
  const force = options?.force ?? false
  const uniquePaths = [...new Set(paths)]
  const results = new Array<CleanupSizeEntry>(uniquePaths.length)
  let nextIndex = 0

  const worker = async (): Promise<void> => {
    while (true) {
      const idx = nextIndex
      if (idx >= uniquePaths.length) return
      nextIndex += 1
      const target = uniquePaths[idx]
      if (!target) return
      results[idx] = await measureOne(target, homeDir, force)
    }
  }

  const workers = Array.from(
    { length: Math.min(SIZE_MEASURE_CONCURRENCY, uniquePaths.length) },
    () => worker()
  )
  await Promise.all(workers)
  return results
}

const safeMtimeMs = async (target: string): Promise<number | null> => {
  try {
    const info = await stat(target)
    return info.mtimeMs
  } catch {
    return null
  }
}

const isInsideAnyAncestor = (
  target: string,
  ancestors: ReadonlySet<string>
): boolean => {
  let current = path.dirname(target)
  while (true) {
    if (ancestors.has(current)) return true
    const parent = path.dirname(current)
    if (parent === current) return false
    current = parent
  }
}

const projectLabelFor = (projectDir: string, homeDir: string): string => {
  const rel = path.relative(homeDir, projectDir)
  if (!rel || rel.startsWith("..")) return path.basename(projectDir)
  const cleanRel = rel.replace(/^workspace\//, "")
  return cleanRel || path.basename(projectDir)
}

export const scanCleanup = async (options?: {
  mode?: CleanupScanMode
  fsIndex?: FreewindFsIndexClient
  homeDir?: string
}): Promise<CleanupScanResponse> => {
  const mode: CleanupScanMode = options?.mode ?? "index"
  const homeDir = path.resolve(options?.homeDir ?? os.homedir())
  const client = options?.fsIndex ?? getFsIndexClient()
  const notes: string[] = []
  const itemsByPath = new Map<string, CleanupItem>()

  let indexReady = false
  let indexUpdatedAt: number | null = null
  let indexWarning: string | null = null

  const diskMount =
    process.platform === "darwin" && existsSync("/System/Volumes/Data")
      ? "/System/Volumes/Data"
      : "/"
  const disk = await readDiskSpace(diskMount)

  try {
    const status = await client.status()
    indexReady = status.ready
    indexUpdatedAt = status.updated_at_ms
    if (!status.ready) {
      indexWarning = "文件索引尚未建立，仅列出已知系统与工具链缓存目录。"
    }
  } catch (error) {
    indexWarning = `读取 freewind-fs-index 状态失败：${error instanceof Error ? error.message : String(error)}`
  }

  // 1. 通过 fs-index 毫秒级定位所有项目 manifest 文件，并校验同级构建产物目录
  if (indexReady) {
    const rulesByManifest = new Map<
      string,
      (typeof PROJECT_ARTIFACT_RULES)[number][]
    >()
    for (const rule of PROJECT_ARTIFACT_RULES) {
      const list = rulesByManifest.get(rule.manifest) ?? []
      list.push(rule)
      rulesByManifest.set(rule.manifest, list)
    }

    await Promise.all(
      [...rulesByManifest.entries()].map(async ([manifest, rules]) => {
        try {
          const searchRes = await client.search({
            keyword: manifest,
            mode: "exact",
            kind: "file",
            roots: [homeDir],
            limit: 0,
          })
          for (const entry of searchRes.items) {
            const projectDir = path.dirname(entry.path)
            // 跳过位于 node_modules 或缓存目录里的 manifest（二次保险）
            if (
              projectDir.includes(`${path.sep}node_modules${path.sep}`) ||
              projectDir.includes(`${path.sep}.cargo${path.sep}`) ||
              projectDir.includes(`${path.sep}.cache${path.sep}`)
            ) {
              continue
            }
            for (const rule of rules) {
              if (
                rule.excludeSiblings?.some((sib) =>
                  existsSync(path.join(projectDir, sib))
                )
              ) {
                continue
              }
              const candidate = path.resolve(projectDir, rule.dirName)
              if (itemsByPath.has(candidate)) continue
              if (!existsSync(candidate)) continue
              try {
                const st = await lstat(candidate)
                if (!st.isDirectory()) continue
                const spec = CLEANUP_CATEGORY_MAP.get(rule.category)
                if (!spec) continue
                const cached = sizeCache.get(candidate)
                itemsByPath.set(candidate, {
                  path: candidate,
                  name: rule.dirName,
                  category: rule.category,
                  kind: "dir",
                  groupLabel: projectLabelFor(projectDir, homeDir),
                  reason: rule.reason,
                  hint: rule.hint,
                  riskLevel: spec.riskLevel,
                  source: "fs-index",
                  sizeBytes:
                    cached && Date.now() - cached.cachedAt < SIZE_CACHE_TTL_MS
                      ? cached.entry.sizeBytes
                      : null,
                  mtimeMs: st.mtimeMs,
                  recommended: rule.recommended,
                })
              } catch {
                // 无法读取时跳过
              }
            }
          }
        } catch (error) {
          notes.push(
            `检索 ${manifest} 失败：${error instanceof Error ? error.message : String(error)}`
          )
        }
      })
    )

    // 2. 通过 fs-index 检索常见应用更新器/版本目录里的旧安装包（> 20 MB）
    const archiveLookups = [
      {
        label: "应用更新器待安装压缩包",
        glob: "**/updater/pending/*",
      },
      {
        label: "应用历史版本压缩包",
        glob: "**/QQ/versions/*",
      },
    ]
    for (const lookup of archiveLookups) {
      try {
        const res = await client.search({
          roots: [path.join(homeDir, "Library")],
          kind: "file",
          glob: lookup.glob,
          minSize: 20 * 1024 * 1024,
          limit: 50,
        })
        for (const item of res.items) {
          const ext = path.extname(item.path).toLowerCase()
          if (!ALLOWED_ARCHIVE_EXTS.has(ext)) continue
          const normalized = path.resolve(item.path)
          if (itemsByPath.has(normalized)) continue
          const check = isAllowedCleanupTarget(normalized, homeDir)
          if (!check.allowed) continue
          itemsByPath.set(normalized, {
            path: normalized,
            name: item.name,
            category: "updaters",
            kind: "file",
            groupLabel: path.basename(path.dirname(normalized)),
            reason: lookup.label,
            hint: "历史安装包，删除不影响当前已安装版本",
            riskLevel: "low",
            source: "fs-index",
            sizeBytes: item.size,
            mtimeMs: item.mtime_ms,
            recommended: true,
          })
        }
      } catch {
        // 忽略单个 glob 检索异常
      }
    }
  }

  // 3-5. 仅在 full 模式下扫描已知缓存根与 ~/Library/Caches 一级目录（默认被 fs-index 排除）
  if (mode === "full") {
    for (const spec of FIXED_CACHE_SPECS) {
      const candidate = path.resolve(homeDir, spec.relPath)
      if (itemsByPath.has(candidate) || !existsSync(candidate)) continue
      try {
        const st = await lstat(candidate)
        if (!st.isDirectory()) continue
        const catSpec = CLEANUP_CATEGORY_MAP.get(spec.category)
        if (!catSpec) continue
        const cached = sizeCache.get(candidate)
        itemsByPath.set(candidate, {
          path: candidate,
          name: spec.label,
          category: spec.category,
          kind: "dir",
          groupLabel: spec.relPath,
          reason: spec.reason,
          hint: spec.hint,
          riskLevel: catSpec.riskLevel,
          source: "cache-root",
          sizeBytes:
            cached && Date.now() - cached.cachedAt < SIZE_CACHE_TTL_MS
              ? cached.entry.sizeBytes
              : null,
          mtimeMs: st.mtimeMs,
          recommended: spec.recommended,
        })
      } catch {
        // 跳过无权限目录
      }
    }

    // 直列 ~/Library/Caches 一级子目录（不递归）
    const cachesRoot = path.resolve(homeDir, "Library/Caches")
    if (existsSync(cachesRoot)) {
      try {
        const entries = await readdir(cachesRoot, { withFileTypes: true })
        for (const entry of entries) {
          if (!entry.isDirectory()) continue
          if (SKIP_LIBRARY_CACHE_NAMES.has(entry.name)) continue
          const fullPath = path.resolve(cachesRoot, entry.name)
          if (itemsByPath.has(fullPath)) continue
          const mtimeMs = await safeMtimeMs(fullPath)
          const cached = sizeCache.get(fullPath)
          let category: CleanupCategory = "app-caches"
          let reason = "~/Library/Caches 应用缓存"
          let hint = "清理后应用可能需重新生成缓存或索引"
          let recommended = false
          if (LIBRARY_CACHE_PACKAGE_NAMES.has(entry.name)) {
            category = "package-caches"
            reason = "包管理器 / 开发工具全局缓存"
            hint = "下次安装或构建时会自动按需重建"
            recommended = true
          } else if (isUpdaterCacheName(entry.name)) {
            category = "updaters"
            reason = "应用升级器 / 迁移残留目录"
            hint = "通常是旧版本更新包残留，安全可删"
            recommended = true
          }
          const catSpec = CLEANUP_CATEGORY_MAP.get(category)
          if (!catSpec) continue
          itemsByPath.set(fullPath, {
            path: fullPath,
            name: entry.name,
            category,
            kind: "dir",
            groupLabel: `Library/Caches/${entry.name}`,
            reason,
            hint,
            riskLevel: catSpec.riskLevel,
            source: "cache-root",
            sizeBytes:
              cached && Date.now() - cached.cachedAt < SIZE_CACHE_TTL_MS
                ? cached.entry.sizeBytes
                : null,
            mtimeMs,
            recommended,
          })
        }
      } catch (error) {
        notes.push(
          `读取 ~/Library/Caches 失败：${error instanceof Error ? error.message : String(error)}`
        )
      }
    }

    // ~/Library/pnpm 下的孤立 _tmp_* 临时目录
    const pnpmRoot = path.resolve(homeDir, "Library/pnpm")
    if (existsSync(pnpmRoot)) {
      try {
        const entries = await readdir(pnpmRoot, { withFileTypes: true })
        for (const entry of entries) {
          if (!entry.isDirectory() || !entry.name.startsWith("_tmp_")) continue
          const fullPath = path.resolve(pnpmRoot, entry.name)
          const mtimeMs = await safeMtimeMs(fullPath)
          const cached = sizeCache.get(fullPath)
          itemsByPath.set(fullPath, {
            path: fullPath,
            name: entry.name,
            category: "updaters",
            kind: "dir",
            groupLabel: "Library/pnpm",
            reason: "pnpm 安装中断残留临时目录",
            hint: "安全可删",
            riskLevel: "low",
            source: "cache-root",
            sizeBytes:
              cached && Date.now() - cached.cachedAt < SIZE_CACHE_TTL_MS
                ? cached.entry.sizeBytes
                : null,
            mtimeMs,
            recommended: true,
          })
        }
      } catch {
        // ignore
      }
    }
  }

  // 对目录做祖先去重，避免父子产物同时出现造成重复统计
  const allPaths = new Set(itemsByPath.keys())
  const items: CleanupItem[] = []
  for (const item of itemsByPath.values()) {
    if (isInsideAnyAncestor(item.path, allPaths)) continue
    items.push(item)
  }

  // 默认排序：已知大小降序 -> 未测大小在前 -> 修改时间升序（越久未改越靠前）
  items.sort((a, b) => {
    const aSize = a.sizeBytes ?? -1
    const bSize = b.sizeBytes ?? -1
    if (aSize !== bSize) return bSize - aSize
    const aTime = a.mtimeMs ?? Number.MAX_SAFE_INTEGER
    const bTime = b.mtimeMs ?? Number.MAX_SAFE_INTEGER
    return aTime - bTime
  })

  const countByCategory = new Map<CleanupCategory, number>()
  for (const item of items) {
    countByCategory.set(
      item.category,
      (countByCategory.get(item.category) ?? 0) + 1
    )
  }
  const CACHE_ROOT_CATEGORIES = new Set<CleanupCategory>([
    "apple",
    "package-caches",
    "updaters",
    "app-caches",
    "logs-temp",
  ])
  const categories: CleanupCategoryMeta[] = CLEANUP_CATEGORY_SPECS.map(
    (spec) => {
      const includesCacheRoots = CACHE_ROOT_CATEGORIES.has(spec.id)
      return {
        id: spec.id,
        label: spec.label,
        description: spec.description,
        riskLevel: spec.riskLevel,
        itemCount: countByCategory.get(spec.id) ?? 0,
        includesCacheRoots,
        discovered: mode === "full" || !includesCacheRoots,
      }
    }
  )

  return {
    mode,
    scannedAt: Date.now(),
    platform: process.platform,
    homeDir,
    indexReady,
    indexUpdatedAt,
    indexWarning,
    disk,
    categories,
    items,
    notes,
  }
}

export const executeCleanup = async (options: {
  paths: readonly string[]
  mode: CleanupDeleteMode
  homeDir?: string
  report?: (progress: TaskProgress) => void
}): Promise<{
  result: CleanupExecuteResult
  message: string
  partial: boolean
}> => {
  const homeDir = path.resolve(options.homeDir ?? os.homedir())
  const mode = options.mode
  const uniquePaths = [...new Set(options.paths)]

  // 去掉已被选中的祖先目录下面的子路径，避免重复删除导致误报失败
  const pathSet = new Set(uniquePaths.map((p) => path.resolve(p)))
  const orderedPaths = uniquePaths.filter(
    (p) => !isInsideAnyAncestor(path.resolve(p), pathSet)
  )

  const completed: string[] = []
  const failed: { path: string; message: string }[] = []
  const skipped: string[] = []
  let reclaimedBytes = 0

  const total = orderedPaths.length
  let done = 0

  for (const rawPath of orderedPaths) {
    options.report?.({
      done,
      total,
      bytesDone: reclaimedBytes,
      bytesTotal: null,
      stage: mode === "trash" ? "移到废纸篓中" : "永久删除中",
      currentTarget: rawPath,
    })

    const check = isAllowedCleanupTarget(rawPath, homeDir)
    if (!check.allowed) {
      failed.push({ path: rawPath, message: check.reason })
      done += 1
      continue
    }

    const target = check.normalized
    try {
      const info = await lstat(target)
      // 符号链接不跟随递归删除目标，避免越界误删
      if (info.isSymbolicLink()) {
        failed.push({ path: target, message: "目标是符号链接，已拒绝递归清理" })
        done += 1
        continue
      }
      // 优先从缓存取已测体积；无缓存时快速测一次（只用于统计，不阻断删除）
      const cached = sizeCache.get(target)
      const knownBytes =
        cached?.entry.status === "ok" && cached.entry.sizeBytes !== null
          ? cached.entry.sizeBytes
          : info.isDirectory()
            ? null
            : info.size

      if (mode === "trash") {
        await moveToTrashWithDest(target)
      } else {
        await rm(target, { recursive: true, force: false })
      }
      sizeCache.delete(target)
      completed.push(target)
      if (knownBytes !== null) {
        reclaimedBytes += knownBytes
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code === "ENOENT") {
        sizeCache.delete(target)
        skipped.push(target)
      } else {
        failed.push({
          path: target,
          message: error instanceof Error ? error.message : "删除失败",
        })
      }
    }
    done += 1
  }

  options.report?.({
    done,
    total,
    bytesDone: reclaimedBytes,
    bytesTotal: null,
    stage: "完成",
    currentTarget: null,
  })

  const partial = failed.length > 0 && completed.length > 0
  const actionLabel = mode === "trash" ? "已移到废纸篓" : "已永久删除"
  const parts = [`${actionLabel} ${completed.length} 项`]
  if (skipped.length > 0) parts.push(`跳过 ${skipped.length} 项（已不存在）`)
  if (failed.length > 0) parts.push(`失败 ${failed.length} 项`)

  // 全部目标都失败时不能把任务标成完成，交由任务执行器标记为 failed
  if (completed.length === 0 && failed.length > 0) {
    const first = failed[0]
    throw new Error(
      `${parts.join("，")}${first ? `：${first.path}（${first.message}）` : ""}`
    )
  }

  return {
    result: {
      mode,
      completed,
      failed,
      skipped,
      reclaimedBytes,
    },
    message: parts.join("，"),
    partial,
  }
}
