import { spawn } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"
import { resolveCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import { stringify as stringifyToml } from "smol-toml"

export type CliSkippedPath = {
  path: string
  reason: string
}

export type CliStatusResponse = {
  ready: boolean
  data_dir: string
  index_path: string
  config_path: string
  platform: string
  built_at_ms: number | null
  updated_at_ms: number | null
  roots: string[]
  dir_count: number
  file_count: number
  total_size: number
  total_allocated_size: number
  index_size_bytes: number
  incremental_capable: boolean
  incremental_reason: string | null
  skipped_count: number
  skipped_paths: CliSkippedPath[]
  freshness?: "fresh" | "syncing" | "stale" | "not_ready"
  stale?: boolean
  stale_reason?: string | null
  updating?: boolean
  age_ms?: number | null
  config_roots?: string[]
  config_roots_changed?: boolean
  cursor_event_id?: number | null
  current_event_id?: number | null
  event_lag?: number | null
  watch_installed?: boolean
  watch_running?: boolean
  watch_pid?: number | null
  sync_progress?: CliUpdateProgress | null
  config_exclude_changed?: boolean
  pending_mounts_count?: number
  blocked_mounts_count?: number
}

export type CliUpdateProgress = {
  event?: string
  phase: string
  mode: string
  dirs: number
  files: number
  skipped: number
  total_size: number
  changed_dirs_done?: number | null
  changed_dirs_total?: number | null
  current_path?: string | null
  elapsed_ms: number
}

export type CliUpdateResponse = {
  mode: string
  roots: string[]
  changed_dirs: number | null
  fallback_reason: string | null
  dir_count: number
  file_count: number
  total_size: number
  total_allocated_size: number
  index_size_bytes: number
  skipped_count: number
  updated_at_ms: number
  elapsed_ms: number
}

export type CliEntryItem = {
  path: string
  name: string
  kind: "file" | "dir"
  size: number
  allocated_size: number
  file_count?: number
  dir_count?: number
  mtime_ms: number
  birthtime_ms?: number
  dev?: number
  inode?: number
  nlink?: number
  hidden: boolean
  readonly?: boolean
  score?: number
}

export type CliSearchStreamMeta = {
  type: "meta"
  total_matches: number
  elapsed_ms: number
}

export type CliSearchResponse = {
  roots: string[]
  keyword: string | null
  mode: string
  items: CliEntryItem[]
  total_matches: number
  limit: number
  offset: number
  truncated: boolean
  indexed_at_ms: number | null
  elapsed_ms: number
  debug?: Record<string, unknown>
}

export type CliBrowseResponse = {
  path: string
  items: CliEntryItem[]
  total_count: number
  limit: number
  offset: number
  truncated: boolean
  indexed_at_ms: number | null
}

export type CliConfig = {
  roots: string[]
  exclude: string
  respect_gitignore: boolean
  workers: number
  default_search_limit: number
  allow_mounts?: string[]
  deny_mounts?: string[]
}

export type CliMountDecision = "pending" | "allow" | "deny"

export type CliMountInfo = {
  id: string
  path: string
  source: string
  fstype: string
  is_local: boolean
  uuid?: string | null
  dev?: number | null
  category: string
  decision: CliMountDecision
  mounted: boolean
  indexed: boolean
  reason: string
}

export type CliMountsResponse = {
  mounts: CliMountInfo[]
  pending_count: number
  allowed_count: number
  denied_count: number
}

export type CliPruneResponse = {
  removed_entries: number
  removed_skipped: number
  changed: boolean
  dir_count: number
  file_count: number
  total_size: number
  total_allocated_size: number
  skipped_count: number
  index_size_bytes: number
  elapsed_ms: number
}

export type CliCancelResponse = {
  cancelled: boolean
  method: string
  message: string
  pid?: number | null
}

export type CliMountDecisionResponse = {
  key: string
  decision: CliMountDecision
  allow_mounts: string[]
  deny_mounts: string[]
  action?: string | null
  pruned?: CliPruneResponse | null
  updated?: CliUpdateResponse | null
}

export type CliMountPreviewItem = {
  name: string
  path: string
  kind: "file" | "dir" | "symlink" | "other"
  size: number
  mtime_ms: number
  hidden: boolean
}

export type CliMountPreviewResponse = {
  mount_path: string
  path: string
  items: CliMountPreviewItem[]
  total_count: number
  truncated: boolean
  elapsed_ms: number
}

export type CliCleanResponse = {
  removed: boolean
}

export type FsIndexPatchOp =
  | { op: "delete"; path: string }
  | { op: "move"; from: string; to: string }
  | { op: "copy"; from: string; to: string }
  | {
      op: "upsert"
      path: string
      kind: "file" | "dir"
      size?: number
      allocated_size?: number
      mtime_ms?: number
      hidden?: boolean
    }

export type CliPatchResponse = {
  applied: number
  skipped: number
  dir_count: number
  file_count: number
  total_size: number
  total_allocated_size: number
  index_size_bytes: number
  updated_at_ms: number
  elapsed_ms: number
}

export type FsIndexSearchOptions = {
  keyword?: string
  roots?: string[]
  mode?: "fuzzy" | "substring" | "wildcard" | "exact"
  caseSensitive?: boolean
  kind?: "all" | "file" | "dir"
  ext?: string[]
  glob?: string
  exclude?: string[]
  maxDepth?: number
  noHidden?: boolean
  minSize?: number
  sort?:
    | "score"
    | "name"
    | "size"
    | "allocated"
    | "mtime"
    | "birthtime"
    | "path"
    | "path-length"
  order?: "asc" | "desc"
  limit?: number
  offset?: number
  signal?: AbortSignal
}

export type FsIndexBrowseOptions = {
  path: string
  kind?: "all" | "file" | "dir"
  sort?:
    | "score"
    | "name"
    | "size"
    | "allocated"
    | "mtime"
    | "birthtime"
    | "path"
    | "path-length"
  order?: "asc" | "desc"
  limit?: number
  offset?: number
  signal?: AbortSignal
}

export type FsIndexUpdateOptions = {
  full?: boolean
  noFullFallback?: boolean
  paths?: string[]
  onProgress?: (progress: CliUpdateProgress) => void
  signal?: AbortSignal
}

export class FreewindFsIndexError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null,
    readonly stderr: string
  ) {
    super(message)
    this.name = "FreewindFsIndexError"
  }

  get isNotReady(): boolean {
    return /index not found|not built/i.test(this.stderr || this.message)
  }

  get isLockConflict(): boolean {
    return /lock|already running|busy/i.test(this.stderr || this.message)
  }
}

export type FreewindFsIndexClientOptions = {
  bin?: string
  dataDir?: string
  /**
   * 本机 freewind-fs-index HTTP 服务地址（默认 http://127.0.0.1:47291，可用 FREEWIND_FS_INDEX_ADDR 覆盖）。
   * 传入自定义 `dataDir` 或显式传 `null` 时禁用 HTTP，改走 CLI 子进程。
   */
  httpUrl?: string | null
}

const DEFAULT_FS_INDEX_HTTP_ADDR = "127.0.0.1:47291"

const resolveHttpBaseUrl = (
  override: string | null | undefined,
  hasCustomDataDir: boolean
): string | null => {
  if (override === null || hasCustomDataDir) return null
  const raw = (
    override ??
    process.env.FREEWIND_FS_INDEX_ADDR ??
    DEFAULT_FS_INDEX_HTTP_ADDR
  ).trim()
  if (!raw) return null
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`
  return withScheme.replace(/\/+$/, "")
}

const buildSearchHttpBody = (
  opts: FsIndexSearchOptions,
  jsonl: boolean
): Record<string, unknown> => {
  const body: Record<string, unknown> = {}
  if (opts.roots && opts.roots.length > 0) {
    const roots = opts.roots.filter((r) => r.trim().length > 0)
    if (roots.length > 0) body.roots = roots
  }
  const keyword = opts.keyword?.trim()
  if (keyword) body.keyword = keyword
  if (opts.mode) body.mode = opts.mode
  if (opts.caseSensitive) body.case_sensitive = true
  if (opts.kind) body.kind = opts.kind
  if (opts.ext && opts.ext.length > 0) body.ext = opts.ext
  if (opts.glob) body.glob = opts.glob
  if (opts.exclude && opts.exclude.length > 0) {
    const exclude = opts.exclude.filter((r) => r.trim().length > 0)
    if (exclude.length > 0) body.exclude = exclude
  }
  if (opts.maxDepth !== undefined) body.max_depth = opts.maxDepth
  if (opts.noHidden) body.no_hidden = true
  if (opts.minSize !== undefined && opts.minSize > 0) {
    body.min_size = Math.floor(opts.minSize)
  }
  if (opts.sort) body.sort = opts.sort
  if (opts.order) body.order = opts.order
  if (opts.limit !== undefined) body.limit = opts.limit
  if (opts.offset !== undefined && opts.offset > 0) body.offset = opts.offset
  if (jsonl) body.jsonl = true
  return body
}

const buildSearchArgs = (
  opts: FsIndexSearchOptions,
  format: "json" | "jsonl"
): string[] => {
  const args: string[] = ["search", format === "json" ? "--json" : "--jsonl"]
  if (opts.roots) {
    for (const root of opts.roots) {
      if (root.trim().length > 0) {
        args.push("--root", root)
      }
    }
  }
  if (opts.mode) args.push("--mode", opts.mode)
  if (opts.caseSensitive) args.push("--case-sensitive")
  if (opts.kind) args.push("--kind", opts.kind)
  if (opts.ext && opts.ext.length > 0) {
    args.push("--ext", opts.ext.join(","))
  }
  if (opts.glob) args.push("--glob", opts.glob)
  if (opts.exclude) {
    for (const rule of opts.exclude) {
      if (rule.trim().length > 0) {
        args.push("--exclude", rule)
      }
    }
  }
  if (opts.maxDepth !== undefined) {
    args.push("--max-depth", String(opts.maxDepth))
  }
  if (opts.noHidden) args.push("--no-hidden")
  if (opts.minSize !== undefined && opts.minSize > 0) {
    args.push("--min-size", String(Math.floor(opts.minSize)))
  }
  if (opts.sort) args.push("--sort", opts.sort)
  if (opts.order) args.push("--order", opts.order)
  if (opts.limit !== undefined) {
    args.push("--limit", String(opts.limit))
  }
  if (opts.offset !== undefined && opts.offset > 0) {
    args.push("--offset", String(opts.offset))
  }
  const keyword = opts.keyword?.trim()
  if (keyword) {
    args.push("--", keyword)
  }
  return args
}

export class FreewindFsIndexClient {
  readonly bin: string
  readonly dataDir?: string
  readonly httpBaseUrl: string | null

  constructor(options?: FreewindFsIndexClientOptions) {
    this.bin =
      options?.bin ??
      process.env.FREEWIND_FS_INDEX_BIN ??
      resolveCliBin("freewind-fs-index")
    this.dataDir = options?.dataDir ?? process.env.FREEWIND_FS_INDEX_HOME
    this.httpBaseUrl = resolveHttpBaseUrl(
      options?.httpUrl,
      Boolean(this.dataDir)
    )
  }

  private async httpJson<T>(
    method: "GET" | "POST" | "PUT",
    endpoint: string,
    body?: unknown,
    signal?: AbortSignal
  ): Promise<T> {
    const url = `${this.httpBaseUrl}${endpoint}`
    let res: Response
    try {
      res = await fetch(url, {
        method,
        headers:
          body !== undefined
            ? { "Content-Type": "application/json" }
            : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      })
    } catch (error) {
      if (signal?.aborted) throw new Error("已取消")
      const msg = error instanceof Error ? error.message : String(error)
      throw new FreewindFsIndexError(
        `请求 freewind-fs-index HTTP 服务失败（${url}）: ${msg}`,
        null,
        msg
      )
    }

    const text = await res.text()
    if (!res.ok) {
      let errMsg = text
      try {
        const parsed = JSON.parse(text) as { error?: string }
        if (parsed.error) errMsg = parsed.error
      } catch {
        // 保留原始响应文本
      }
      throw new FreewindFsIndexError(
        errMsg || `freewind-fs-index HTTP ${res.status}`,
        res.status,
        errMsg
      )
    }
    try {
      return JSON.parse(text) as T
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      throw new FreewindFsIndexError(
        `解析 freewind-fs-index HTTP 响应失败: ${msg}`,
        res.status,
        text
      )
    }
  }

  private withBaseArgs(args: string[]): string[] {
    if (this.dataDir) {
      return ["--data-dir", this.dataDir, ...args]
    }
    return args
  }

  private spawnCli(
    args: string[],
    signal?: AbortSignal
  ): ReturnType<typeof spawn> {
    const child = spawn(this.bin, this.withBaseArgs(args), {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    })
    if (signal) {
      if (signal.aborted) {
        child.kill("SIGTERM")
      } else {
        const onAbort = () => {
          child.kill("SIGTERM")
        }
        signal.addEventListener("abort", onAbort, { once: true })
        child.once("close", () => {
          signal.removeEventListener("abort", onAbort)
        })
      }
    }
    return child
  }

  private execJson<T>(args: string[], signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const child = this.spawnCli(args, signal)
      const stdoutChunks: Buffer[] = []
      const stderrChunks: Buffer[] = []

      child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk))
      child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk))

      child.once("error", (error) => {
        reject(
          new FreewindFsIndexError(
            `启动 freewind-fs-index 失败: ${error.message}`,
            null,
            error.message
          )
        )
      })

      child.once("close", (code) => {
        const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim()
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
        if (signal?.aborted) {
          reject(new Error("已取消"))
          return
        }
        if (code !== 0) {
          reject(
            new FreewindFsIndexError(
              stderr || stdout || `freewind-fs-index 退出码 ${code}`,
              code,
              stderr || stdout
            )
          )
          return
        }
        try {
          resolve(JSON.parse(stdout) as T)
        } catch (error) {
          reject(
            new FreewindFsIndexError(
              `解析 freewind-fs-index JSON 输出失败: ${error instanceof Error ? error.message : String(error)}`,
              code,
              stderr || stdout
            )
          )
        }
      })
    })
  }

  status(signal?: AbortSignal): Promise<CliStatusResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliStatusResponse>(
        "GET",
        "/api/status",
        undefined,
        signal
      )
    }
    return this.execJson<CliStatusResponse>(["status", "--json"], signal)
  }

  update(options: FsIndexUpdateOptions = {}): Promise<CliUpdateResponse> {
    if (this.httpBaseUrl && !options.onProgress) {
      return this.httpJson<CliUpdateResponse>(
        "POST",
        "/api/update",
        {
          full: Boolean(options.full),
          no_full_fallback: Boolean(options.noFullFallback),
          paths: options.paths ?? [],
        },
        options.signal
      )
    }
    const args: string[] = ["update", "--progress", "--json"]
    if (options.full) args.push("--full")
    if (options.noFullFallback) args.push("--no-full-fallback")
    if (options.paths && options.paths.length > 0) {
      args.push("--", ...options.paths)
    }

    return new Promise<CliUpdateResponse>((resolve, reject) => {
      const child = this.spawnCli(args, options.signal)
      const stdoutChunks: Buffer[] = []
      const stderrLines: string[] = []

      child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk))

      if (child.stderr) {
        const rl = createInterface({ input: child.stderr, crlfDelay: Infinity })
        rl.on("line", (line) => {
          const trimmed = line.trim()
          if (!trimmed) return
          try {
            const parsed = JSON.parse(trimmed) as CliUpdateProgress
            if (
              parsed &&
              typeof parsed === "object" &&
              typeof parsed.phase === "string"
            ) {
              options.onProgress?.(parsed)
              return
            }
          } catch {
            // 非 JSONL 进度行作为错误日志保留
          }
          stderrLines.push(trimmed)
        })
      }

      child.once("error", (error) => {
        reject(
          new FreewindFsIndexError(
            `启动 freewind-fs-index 失败: ${error.message}`,
            null,
            error.message
          )
        )
      })

      child.once("close", (code) => {
        const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim()
        const stderr = stderrLines.join("\n").trim()
        if (options.signal?.aborted) {
          reject(new Error("已取消"))
          return
        }
        if (code !== 0) {
          reject(
            new FreewindFsIndexError(
              stderr || stdout || `freewind-fs-index update 退出码 ${code}`,
              code,
              stderr || stdout
            )
          )
          return
        }
        try {
          resolve(JSON.parse(stdout) as CliUpdateResponse)
        } catch (error) {
          reject(
            new FreewindFsIndexError(
              `解析 update 输出失败: ${error instanceof Error ? error.message : String(error)}`,
              code,
              stderr || stdout
            )
          )
        }
      })
    })
  }

  search(options: FsIndexSearchOptions = {}): Promise<CliSearchResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliSearchResponse>(
        "POST",
        "/api/search",
        buildSearchHttpBody(options, false),
        options.signal
      )
    }
    return this.execJson<CliSearchResponse>(
      buildSearchArgs(options, "json"),
      options.signal
    )
  }

  async searchStream(
    options: FsIndexSearchOptions & {
      onMeta?: (meta: CliSearchStreamMeta) => void | Promise<void>
      onItem: (item: CliEntryItem) => void | Promise<void>
    }
  ): Promise<{ count: number; totalMatches: number }> {
    let count = 0
    let totalMatches = 0
    let sawMeta = false
    const handleLine = async (trimmed: string) => {
      if (!trimmed) return
      const parsed = JSON.parse(trimmed) as CliSearchStreamMeta | CliEntryItem
      if (!sawMeta) {
        sawMeta = true
        const meta = parsed as CliSearchStreamMeta
        totalMatches = meta.total_matches
        await options.onMeta?.(meta)
        return
      }
      count += 1
      await options.onItem(parsed as CliEntryItem)
    }

    if (this.httpBaseUrl) {
      const url = `${this.httpBaseUrl}/api/search`
      let res: Response
      try {
        res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/x-ndjson",
          },
          body: JSON.stringify(buildSearchHttpBody(options, true)),
          signal: options.signal,
        })
      } catch (error) {
        if (options.signal?.aborted) throw new Error("已取消")
        const msg = error instanceof Error ? error.message : String(error)
        throw new FreewindFsIndexError(
          `请求 freewind-fs-index HTTP 流式搜索失败（${url}）: ${msg}`,
          null,
          msg
        )
      }
      if (!res.ok) {
        const text = await res.text()
        let errMsg = text
        try {
          const parsed = JSON.parse(text) as { error?: string }
          if (parsed.error) errMsg = parsed.error
        } catch {
          // 保留原始文本
        }
        throw new FreewindFsIndexError(
          errMsg || `freewind-fs-index HTTP ${res.status}`,
          res.status,
          errMsg
        )
      }
      if (res.body) {
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        try {
          while (true) {
            if (options.signal?.aborted) break
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let nl = buffer.indexOf("\n")
            while (nl >= 0) {
              const trimmed = buffer.slice(0, nl).trim()
              buffer = buffer.slice(nl + 1)
              await handleLine(trimmed)
              nl = buffer.indexOf("\n")
            }
          }
          buffer += decoder.decode()
          const tail = buffer.trim()
          if (tail && !options.signal?.aborted) {
            await handleLine(tail)
          }
        } finally {
          reader.releaseLock()
        }
      }
      if (options.signal?.aborted) {
        throw new Error("已取消")
      }
      return { count, totalMatches }
    }

    const args = buildSearchArgs(options, "jsonl")
    const child = this.spawnCli(args, options.signal)
    const stderrChunks: Buffer[] = []
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk))

    const exitPromise = new Promise<number | null>((resolve, reject) => {
      child.once("error", (error) => {
        reject(
          new FreewindFsIndexError(
            `启动 freewind-fs-index 失败: ${error.message}`,
            null,
            error.message
          )
        )
      })
      child.once("close", (code) => resolve(code))
    })

    if (child.stdout) {
      const rl = createInterface({ input: child.stdout, crlfDelay: Infinity })
      try {
        for await (const line of rl) {
          if (options.signal?.aborted) break
          await handleLine(line.trim())
        }
      } finally {
        rl.close()
      }
    }

    const code = await exitPromise
    if (options.signal?.aborted) {
      throw new Error("已取消")
    }
    if (code !== 0) {
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
      throw new FreewindFsIndexError(
        stderr || `freewind-fs-index search 退出码 ${code}`,
        code,
        stderr
      )
    }
    return { count, totalMatches }
  }

  browse(options: FsIndexBrowseOptions): Promise<CliBrowseResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliBrowseResponse>(
        "POST",
        "/api/browse",
        {
          path: options.path,
          ...(options.kind ? { kind: options.kind } : {}),
          ...(options.sort ? { sort: options.sort } : {}),
          ...(options.order ? { order: options.order } : {}),
          ...(options.limit !== undefined ? { limit: options.limit } : {}),
          ...(options.offset !== undefined && options.offset > 0
            ? { offset: options.offset }
            : {}),
        },
        options.signal
      )
    }
    const args: string[] = ["browse", "--json"]
    if (options.kind) args.push("--kind", options.kind)
    if (options.sort) args.push("--sort", options.sort)
    if (options.order) args.push("--order", options.order)
    if (options.limit !== undefined) args.push("--limit", String(options.limit))
    if (options.offset !== undefined && options.offset > 0) {
      args.push("--offset", String(options.offset))
    }
    args.push("--", options.path)
    return this.execJson<CliBrowseResponse>(args, options.signal)
  }

  getConfig(signal?: AbortSignal): Promise<CliConfig> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliConfig>("GET", "/api/config", undefined, signal)
    }
    return this.execJson<CliConfig>(["config", "show", "--json"], signal)
  }

  async getConfigPath(signal?: AbortSignal): Promise<string> {
    if (this.httpBaseUrl) {
      const st = await this.status(signal)
      return st.config_path
    }
    const res = await this.execJson<{ path: string }>(
      ["config", "path", "--json"],
      signal
    )
    return res.path
  }

  async updateConfig(cfg: CliConfig): Promise<CliConfig> {
    const normalized: CliConfig = {
      roots: Array.from(
        new Set(cfg.roots.map((s) => s.trim()).filter((s) => s.length > 0))
      ),
      exclude: cfg.exclude,
      respect_gitignore: Boolean(cfg.respect_gitignore),
      workers: Math.max(0, Math.floor(cfg.workers)),
      default_search_limit: Math.max(1, Math.floor(cfg.default_search_limit)),
      allow_mounts: Array.from(
        new Set(
          (cfg.allow_mounts ?? [])
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        )
      ),
      deny_mounts: Array.from(
        new Set(
          (cfg.deny_mounts ?? [])
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        )
      ),
    }

    if (this.httpBaseUrl) {
      try {
        return await this.httpJson<CliConfig>("PUT", "/api/config", normalized)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new PublicOperationError(400, `索引配置校验失败: ${message}`)
      }
    }

    const configPath = await this.getConfigPath()

    const hadPrevious = existsSync(configPath)
    const previousContent = hadPrevious
      ? readFileSync(configPath, "utf8")
      : null

    mkdirSync(path.dirname(configPath), { recursive: true })
    const tomlContent = stringifyToml(normalized)
    const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmpPath, tomlContent, "utf8")
    renameSync(tmpPath, configPath)

    try {
      const checked = await this.execJson<{
        valid: boolean
        config?: CliConfig
        error?: string
      }>(["config", "check", "--json"])
      if (!checked.valid) {
        throw new Error(checked.error || "配置文件校验未通过")
      }
      return checked.config ?? normalized
    } catch (error) {
      if (previousContent !== null) {
        writeFileSync(configPath, previousContent, "utf8")
      }
      const message = error instanceof Error ? error.message : String(error)
      throw new PublicOperationError(
        400,
        `索引配置校验失败（${configPath}）: ${message}`
      )
    }
  }

  clean(signal?: AbortSignal): Promise<CliCleanResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliCleanResponse>("POST", "/api/clean", {}, signal)
    }
    return this.execJson<CliCleanResponse>(["clean", "--json"], signal)
  }

  listMounts(signal?: AbortSignal): Promise<CliMountsResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliMountsResponse>(
        "GET",
        "/api/mounts",
        undefined,
        signal
      )
    }
    return this.execJson<CliMountsResponse>(
      ["mounts", "list", "--json"],
      signal
    )
  }

  setMountDecision(
    params: {
      id?: string
      path?: string
      decision: CliMountDecision
      apply?: boolean
    },
    signal?: AbortSignal
  ): Promise<CliMountDecisionResponse> {
    const apply = params.apply ?? true
    if (this.httpBaseUrl) {
      return this.httpJson<CliMountDecisionResponse>(
        "POST",
        "/api/mounts/decision",
        {
          ...(params.id ? { id: params.id } : {}),
          ...(params.path ? { path: params.path } : {}),
          decision: params.decision,
          apply,
        },
        signal
      )
    }
    const key = params.id ?? params.path ?? ""
    const sub =
      params.decision === "allow"
        ? "allow"
        : params.decision === "deny"
          ? "deny"
          : "reset"
    const args = ["mounts", sub, "--json"]
    if (!apply) args.push("--no-apply")
    args.push("--", key)
    return this.execJson<CliMountDecisionResponse>(args, signal)
  }

  previewMount(
    targetPath: string,
    limit = 100,
    signal?: AbortSignal
  ): Promise<CliMountPreviewResponse> {
    if (this.httpBaseUrl) {
      const qs = new URLSearchParams({
        path: targetPath,
        limit: String(limit),
      })
      return this.httpJson<CliMountPreviewResponse>(
        "GET",
        `/api/mounts/preview?${qs.toString()}`,
        undefined,
        signal
      )
    }
    return this.execJson<CliMountPreviewResponse>(
      [
        "mounts",
        "preview",
        "--json",
        "--limit",
        String(limit),
        "--",
        targetPath,
      ],
      signal
    )
  }

  prune(signal?: AbortSignal): Promise<CliPruneResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliPruneResponse>("POST", "/api/prune", {}, signal)
    }
    return this.execJson<CliPruneResponse>(["prune", "--json"], signal)
  }

  cancel(signal?: AbortSignal): Promise<CliCancelResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliCancelResponse>(
        "POST",
        "/api/update/cancel",
        {},
        signal
      )
    }
    return this.execJson<CliCancelResponse>(["cancel", "--json"], signal)
  }

  /**
   * 直接对已有索引应用精确变更（删除/移动/复制/新增更新），完全不扫描真实文件系统。
   * 通过 stdin 传递 JSON 数组，避免超长路径列表超过命令行参数上限。
   */
  patch(
    ops: readonly FsIndexPatchOp[],
    signal?: AbortSignal
  ): Promise<CliPatchResponse> {
    if (this.httpBaseUrl) {
      return this.httpJson<CliPatchResponse>(
        "POST",
        "/api/patch",
        { ops },
        signal
      )
    }
    return new Promise<CliPatchResponse>((resolve, reject) => {
      const child = spawn(
        this.bin,
        this.withBaseArgs(["patch", "--stdin", "--json"]),
        {
          stdio: ["pipe", "pipe", "pipe"],
          env: process.env,
        }
      )
      if (signal) {
        if (signal.aborted) {
          child.kill("SIGTERM")
        } else {
          const onAbort = () => child.kill("SIGTERM")
          signal.addEventListener("abort", onAbort, { once: true })
          child.once("close", () => {
            signal.removeEventListener("abort", onAbort)
          })
        }
      }

      const stdoutChunks: Buffer[] = []
      const stderrChunks: Buffer[] = []
      child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk))
      child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk))

      child.once("error", (error) => {
        reject(
          new FreewindFsIndexError(
            `启动 freewind-fs-index 失败: ${error.message}`,
            null,
            error.message
          )
        )
      })

      child.once("close", (code) => {
        const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim()
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
        if (signal?.aborted) {
          reject(new Error("已取消"))
          return
        }
        if (code !== 0) {
          reject(
            new FreewindFsIndexError(
              stderr || stdout || `freewind-fs-index patch 退出码 ${code}`,
              code,
              stderr || stdout
            )
          )
          return
        }
        try {
          resolve(JSON.parse(stdout) as CliPatchResponse)
        } catch (error) {
          reject(
            new FreewindFsIndexError(
              `解析 patch 输出失败: ${error instanceof Error ? error.message : String(error)}`,
              code,
              stderr || stdout
            )
          )
        }
      })

      child.stdin?.end(JSON.stringify(ops))
    })
  }
}

let sharedClient: FreewindFsIndexClient | null = null

export const getFsIndexClient = (): FreewindFsIndexClient => {
  sharedClient ??= new FreewindFsIndexClient()
  return sharedClient
}
