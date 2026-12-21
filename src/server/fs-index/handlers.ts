import {
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { collectDisks } from "@server/disks/service"
import { resolveExistingDirectory } from "@server/files/service"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type FsIndexBrowseNode,
  type FsIndexRebuildResult,
  type FsIndexSettings,
  type FsIndexStatus,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { fsIndexRoutes } from "@shared/api-contract/routes/fs-index"
import { FsIndexRebuildResultSchema } from "@shared/api-contract/schemas/fs-index"
import { fsIndexRebuildTaskTarget } from "@shared/task-targets"
import {
  type CliConfig,
  type CliEntryItem,
  type CliMountInfo,
  type CliPruneResponse,
  type CliStatusResponse,
  type CliUpdateResponse,
  type FreewindFsIndexClient,
  FreewindFsIndexError,
  getFsIndexClient,
} from "./client"
import { FS_INDEX_REBUILD_KIND } from "./task"

export const toFsIndexStatus = (raw: CliStatusResponse): FsIndexStatus => ({
  ready: raw.ready,
  dataDir: raw.data_dir,
  indexPath: raw.index_path,
  configPath: raw.config_path,
  platform: raw.platform,
  builtAt: raw.built_at_ms !== null ? Math.floor(raw.built_at_ms / 1000) : null,
  updatedAt:
    raw.updated_at_ms !== null ? Math.floor(raw.updated_at_ms / 1000) : null,
  roots: raw.roots,
  dirCount: raw.dir_count,
  fileCount: raw.file_count,
  totalSize: raw.total_size,
  totalAllocatedSize: raw.total_allocated_size,
  indexSizeBytes: raw.index_size_bytes,
  incrementalCapable: raw.incremental_capable,
  incrementalReason: raw.incremental_reason,
  skippedCount: raw.skipped_count,
  skippedPaths: raw.skipped_paths,
  freshness: raw.freshness ?? (raw.ready ? "fresh" : "not_ready"),
  stale: raw.stale ?? !raw.ready,
  staleReason: raw.stale_reason ?? null,
  updating: raw.updating ?? false,
  ageMs: raw.age_ms ?? null,
  configRoots: raw.config_roots ?? raw.roots,
  configRootsChanged: raw.config_roots_changed ?? false,
  cursorEventId: raw.cursor_event_id ?? null,
  currentEventId: raw.current_event_id ?? null,
  eventLag: raw.event_lag ?? null,
  watchInstalled: raw.watch_installed ?? false,
  watchRunning: raw.watch_running ?? false,
  watchPid: raw.watch_pid ?? null,
  syncProgress: raw.sync_progress
    ? {
        phase: raw.sync_progress.phase,
        mode: raw.sync_progress.mode,
        dirs: raw.sync_progress.dirs,
        files: raw.sync_progress.files,
        skipped: raw.sync_progress.skipped,
        totalSize: raw.sync_progress.total_size,
        changedDirsDone: raw.sync_progress.changed_dirs_done ?? null,
        changedDirsTotal: raw.sync_progress.changed_dirs_total ?? null,
        currentPath: raw.sync_progress.current_path ?? null,
        elapsedMs: raw.sync_progress.elapsed_ms,
      }
    : null,
  configExcludeChanged: raw.config_exclude_changed ?? false,
  pendingMountsCount: raw.pending_mounts_count ?? 0,
  blockedMountsCount: raw.blocked_mounts_count ?? 0,
})

export const toFsIndexSettings = (raw: CliConfig): FsIndexSettings => ({
  roots: raw.roots,
  exclude: raw.exclude,
  respectGitignore: raw.respect_gitignore ?? true,
  workers: raw.workers,
  defaultSearchLimit: raw.default_search_limit,
  allowMounts: raw.allow_mounts ?? [],
  denyMounts: raw.deny_mounts ?? [],
})

export const toMountInfo = (raw: CliMountInfo) => ({
  id: raw.id,
  path: raw.path,
  source: raw.source,
  fstype: raw.fstype,
  isLocal: raw.is_local,
  uuid: raw.uuid ?? null,
  dev: raw.dev ?? null,
  category: raw.category,
  decision: raw.decision,
  mounted: raw.mounted,
  indexed: raw.indexed,
  reason: raw.reason,
})

const normalizeMountPath = (value: string): string =>
  value.length > 1 ? value.replace(/\/+$/, "") : value

/** 关联磁盘探测结果，补齐可推出/可卸载/内置等标记（与侧栏「磁盘与卷」一致）。 */
export const enrichMountsWithDisks = async (
  rawMounts: readonly CliMountInfo[]
) => {
  const mounts = rawMounts.map(toMountInfo)
  let volumes: Awaited<ReturnType<typeof collectDisks>>["volumes"] = []
  try {
    volumes = (await collectDisks()).volumes
  } catch {
    return mounts
  }
  const byMountPoint = new Map<string, (typeof volumes)[number]>()
  for (const volume of volumes) {
    if (volume.mountPoint) {
      byMountPoint.set(normalizeMountPath(volume.mountPoint), volume)
    }
  }
  return mounts.map((mount) => {
    const volume = mount.path
      ? byMountPoint.get(normalizeMountPath(mount.path))
      : undefined
    if (!volume) return mount
    return {
      ...mount,
      canUnmount: volume.canUnmount,
      canEject: volume.canEject,
      removable: volume.removable,
      internal: volume.internal,
    }
  })
}

const toPruneResult = (raw: CliPruneResponse) => ({
  removedEntries: raw.removed_entries,
  removedSkipped: raw.removed_skipped,
  changed: raw.changed,
  dirCount: raw.dir_count,
  fileCount: raw.file_count,
  totalSize: raw.total_size,
  totalAllocatedSize: raw.total_allocated_size,
  skippedCount: raw.skipped_count,
  indexSizeBytes: raw.index_size_bytes,
  elapsedMs: raw.elapsed_ms,
})

const toRebuildResult = (raw: CliUpdateResponse): FsIndexRebuildResult => ({
  scope:
    raw.mode === "full"
      ? "full"
      : raw.mode === "directory"
        ? "directory"
        : "incremental",
  mode: raw.mode,
  roots: raw.roots,
  changedDirs: raw.changed_dirs,
  fallbackReason: raw.fallback_reason,
  dirCount: raw.dir_count,
  fileCount: raw.file_count,
  totalSize: raw.total_size,
  totalAllocatedSize: raw.total_allocated_size,
  indexSizeBytes: raw.index_size_bytes,
  skippedCount: raw.skipped_count,
  updatedAt: Math.floor(raw.updated_at_ms / 1000),
  elapsedMs: raw.elapsed_ms,
})

const toBrowseNode = (item: CliEntryItem): FsIndexBrowseNode => ({
  path: item.path,
  name: item.name,
  kind: item.kind,
  size: item.size,
  allocatedSize: item.allocated_size,
  mtime: Math.floor(item.mtime_ms / 1000),
  hidden: item.hidden,
  fileCount: item.file_count,
  dirCount: item.dir_count,
  score: item.score,
})

const mapCliError = (error: unknown): unknown => {
  if (error instanceof FreewindFsIndexError) {
    if (error.isNotReady) {
      return new PublicOperationError(
        409,
        "尚未建立文件索引，请先执行全量重建或增量更新"
      )
    }
    if (error.isLockConflict) {
      return new PublicOperationError(
        409,
        "当前已有索引更新任务正在执行，请稍后再试或先取消当前扫描"
      )
    }
  }
  return error
}

const mapPreviewError = (error: unknown): unknown => {
  if (error instanceof FreewindFsIndexError) {
    const msg = error.stderr || error.message
    if (error.exitCode === 504 || /timed out/i.test(msg)) {
      return new PublicOperationError(
        500,
        "预览挂载目录超时（3 秒），该挂载可能已断开或响应过慢"
      )
    }
    if (error.exitCode === 403 || /not inside any active mount/i.test(msg)) {
      return new PublicOperationError(403, "只能预览当前活跃挂载点内的目录")
    }
  }
  return mapCliError(error)
}

export const createFsIndexApp = (
  runtime: TaskRuntime,
  injectedClient?: FreewindFsIndexClient
) => {
  const client = injectedClient ?? getFsIndexClient()

  return createDomainApp()
    .openapi(fsIndexRoutes.getStatus, async (c) => {
      try {
        return c.json(toFsIndexStatus(await client.status()), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.browse, async (c) => {
      const query = c.req.valid("query")
      const trimmedQuery = query.query.trim()
      const targetPath = query.path.trim() || "/"
      try {
        if (trimmedQuery.length > 0) {
          const res = await client.search({
            keyword: trimmedQuery,
            roots: targetPath === "/" ? undefined : [targetPath],
            mode: query.mode,
            kind: query.kind,
            sort: query.sort,
            order: query.order,
            limit: query.limit,
            offset: query.offset,
          })
          return c.json(
            {
              path: targetPath,
              query: trimmedQuery,
              mode: "search" as const,
              indexedAt:
                res.indexed_at_ms !== null
                  ? Math.floor(res.indexed_at_ms / 1000)
                  : null,
              totalCount: res.total_matches,
              truncated: res.truncated,
              items: res.items.map(toBrowseNode),
            },
            200
          )
        }

        const res = await client.browse({
          path: targetPath,
          kind: query.kind,
          sort: query.sort,
          order: query.order,
          limit: query.limit,
          offset: query.offset,
        })
        return c.json(
          {
            path: res.path,
            query: "",
            mode: "browse" as const,
            indexedAt:
              res.indexed_at_ms !== null
                ? Math.floor(res.indexed_at_ms / 1000)
                : null,
            totalCount: res.total_count,
            truncated: res.truncated,
            items: res.items.map(toBrowseNode),
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
    .openapi(fsIndexRoutes.getSettings, async (c) => {
      try {
        return c.json(toFsIndexSettings(await client.getConfig()), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.updateSettings, async (c) => {
      const body = c.req.valid("json")
      try {
        const updated = await client.updateConfig({
          roots: body.roots,
          exclude: body.exclude,
          respect_gitignore: body.respectGitignore,
          workers: body.workers,
          default_search_limit: body.defaultSearchLimit,
          allow_mounts: body.allowMounts,
          deny_mounts: body.denyMounts,
        })
        return c.json(toFsIndexSettings(updated), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.rebuild, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        let resolvedPaths: string[] | undefined
        if (body.scope === "directory") {
          const rawPaths = [
            ...(body.paths ?? []),
            ...(body.path ? [body.path] : []),
          ]
            .map((item) => item.trim())
            .filter((item) => item.length > 0)
          const candidates = rawPaths.length > 0 ? rawPaths : ["/"]
          const resolved: string[] = []
          for (const candidate of candidates) {
            const normalized = await resolveExistingDirectory(candidate)
            if (!resolved.includes(normalized)) {
              resolved.push(normalized)
            }
          }
          resolvedPaths = resolved
        }
        const targetArg =
          resolvedPaths && resolvedPaths.length === 1
            ? resolvedPaths[0]
            : resolvedPaths
        const outcome = await runtime.runner.submit<FsIndexRebuildResult>({
          kind: FS_INDEX_REBUILD_KIND,
          target: fsIndexRebuildTaskTarget(body.scope, targetArg),
          payload: {
            scope: body.scope,
            ...(resolvedPaths && resolvedPaths.length === 1
              ? { path: resolvedPaths[0] }
              : {}),
            ...(resolvedPaths && resolvedPaths.length > 0
              ? { paths: resolvedPaths }
              : {}),
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = FsIndexRebuildResultSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("索引更新结果不符合契约，无法作为完成结果返回")
            }
            return { status: 201, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.clean, async (c) => {
      try {
        const res = await client.clean()
        return c.json({ removed: res.removed }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.search, async (c) => {
      const body = c.req.valid("json")
      try {
        const res = await client.search({
          roots: body.roots,
          keyword: body.keyword,
          mode: body.mode,
          caseSensitive: body.caseSensitive,
          kind: body.kind,
          ext: body.ext,
          glob: body.pathGlob,
          exclude: body.exclude,
          maxDepth: body.maxDepth,
          noHidden: body.noHidden,
          minSize: body.minSize,
          sort: body.sortBy,
          order: body.sortOrder,
          limit: body.limit,
          offset: body.offset,
        })
        return c.json(
          {
            roots: res.roots,
            keyword: res.keyword,
            items: res.items.map((item) => ({
              path: item.path,
              name: item.name,
              kind: item.kind,
              size: item.size,
              allocatedSize: item.allocated_size,
              mtime: Math.floor(item.mtime_ms / 1000),
              hidden: item.hidden,
              score: item.score ?? 0,
            })),
            totalMatches: res.total_matches,
            limit: res.limit,
            offset: res.offset,
            truncated: res.truncated,
            indexedAt:
              res.indexed_at_ms !== null
                ? Math.floor(res.indexed_at_ms / 1000)
                : null,
            elapsedMs: res.elapsed_ms,
            debug: res.debug,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
    .openapi(fsIndexRoutes.listMounts, async (c) => {
      try {
        const res = await client.listMounts()
        return c.json(
          {
            mounts: await enrichMountsWithDisks(res.mounts),
            pendingCount: res.pending_count,
            allowedCount: res.allowed_count,
            deniedCount: res.denied_count,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
    .openapi(fsIndexRoutes.setMountDecision, async (c) => {
      const body = c.req.valid("json")
      if (!body.id && !body.path) {
        return respondPublicError(
          c,
          new PublicOperationError(400, "必须提供挂载点 id 或 path")
        )
      }
      try {
        const res = await client.setMountDecision({
          id: body.id,
          path: body.path,
          decision: body.decision,
          apply: body.apply,
        })
        return c.json(
          {
            key: res.key,
            decision: res.decision,
            allowMounts: res.allow_mounts,
            denyMounts: res.deny_mounts,
            action: res.action ?? null,
            pruned: res.pruned ? toPruneResult(res.pruned) : null,
            updated: res.updated ? toRebuildResult(res.updated) : null,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
    .openapi(fsIndexRoutes.previewMount, async (c) => {
      const query = c.req.valid("query")
      try {
        const res = await client.previewMount(query.path, query.limit)
        return c.json(
          {
            mountPath: res.mount_path,
            path: res.path,
            items: res.items.map((item) => ({
              name: item.name,
              path: item.path,
              kind: item.kind,
              size: item.size,
              mtime: Math.floor(item.mtime_ms / 1000),
              hidden: item.hidden,
            })),
            totalCount: res.total_count,
            truncated: res.truncated,
            elapsedMs: res.elapsed_ms,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapPreviewError(error))
      }
    })
    .openapi(fsIndexRoutes.prune, async (c) => {
      try {
        return c.json(toPruneResult(await client.prune()), 200)
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
    .openapi(fsIndexRoutes.cancel, async (c) => {
      try {
        const res = await client.cancel()
        return c.json(
          {
            cancelled: res.cancelled,
            method: res.method,
            message: res.message,
            pid: res.pid ?? null,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
}
