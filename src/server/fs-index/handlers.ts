import {
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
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
  type CliStatusResponse,
  type FreewindFsIndexClient,
  FreewindFsIndexError,
  getFsIndexClient,
} from "./client"
import { FS_INDEX_REBUILD_KIND } from "./task"

const toFsIndexStatus = (raw: CliStatusResponse): FsIndexStatus => ({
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
})

const toFsIndexSettings = (raw: CliConfig): FsIndexSettings => ({
  roots: raw.roots,
  exclude: raw.exclude,
  respectGitignore: raw.respect_gitignore ?? true,
  workers: raw.workers,
  defaultSearchLimit: raw.default_search_limit,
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
  ...(item.attrs ? { attrs: item.attrs } : {}),
})

const mapCliError = (error: unknown): unknown => {
  if (error instanceof FreewindFsIndexError && error.isNotReady) {
    return new PublicOperationError(
      409,
      "尚未建立文件索引，请先执行全量重建或增量更新"
    )
  }
  return error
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
            withAttrs: query.withAttrs,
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
          withAttrs: query.withAttrs,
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
          withAttrs: body.withAttrs,
          hasAttr: body.hasAttr,
          missingAttr: body.missingAttr,
          whereAttr: body.whereAttr,
          sortAttr: body.sortAttr,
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
              ...(item.attrs ? { attrs: item.attrs } : {}),
            })),
            totalMatches: res.total_matches,
            limit: res.limit,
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
    .openapi(fsIndexRoutes.setAttrs, async (c) => {
      const body = c.req.valid("json")
      try {
        const res = await client.attrsSet(
          body.items.map((item) => ({
            path: item.path,
            attrs: item.attrs,
            ...(item.size !== undefined ? { size: item.size } : {}),
            ...(item.mtimeMs !== undefined ? { mtime_ms: item.mtimeMs } : {}),
          })),
          { replace: body.replace }
        )
        return c.json(
          {
            written: res.written,
            deleted: res.deleted,
            skipped: res.skipped,
            totalEntries: res.total_attrs_count,
            elapsedMs: res.elapsed_ms,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapCliError(error))
      }
    })
}
