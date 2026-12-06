/**
 * 文件管理模块存储、路径边界、原子落盘与任务互斥契约（SSOT）。
 *
 * 对应源码：
 * - `src/server/env.ts`（`FILE_ROOT`）
 * - `src/server/files/service.ts`
 * - `src/server/files/search.ts`
 * - `src/server/files/task.ts`
 * - `src/shared/task-targets.ts`
 */

export const FILES_STORAGE_BOUNDARY = {
  /** 允许访问的文件系统根目录；默认 `/`，可用环境变量 `FILE_ROOT` 收窄。 */
  rootEnvVar: "FILE_ROOT",
  defaultRoot: "/",
  /** 现有目标一律拒绝符号链接（403），解析 realpath 后必须仍在 FILE_ROOT 内。 */
  forbidSymlinks: true,
  /** 递归删除遇到子目录内符号链接时只删链接本身，不跟随进入。 */
  deleteDoesNotFollowNestedSymlinks: true,
} as const

/** 落盘过程临时后缀；`listDirectory` 会过滤这些半成品，不向前端暴露。 */
export const FILES_TEMP_SUFFIXES = {
  uploadPart: ".uploading.part",
  operationPart: ".operation.part",
  writeTempSuffix: ".writing",
} as const

/** 读写、上传、批量操作与搜索的硬上限。 */
export const FILES_LIMITS = {
  /** 在线编辑读取与保存的大小上限（2 MiB）。 */
  maxEditableBytes: 2 * 1024 * 1024,
  /** 单文件上传大小上限（512 MiB）。 */
  maxUploadBytes: 512 * 1024 * 1024,
  /** 单次上传请求超时（10 分钟）。 */
  uploadTimeoutMs: 10 * 60 * 1000,
  /** 批量删除/复制/移动一次最多携带的路径数。 */
  maxBatchPaths: 64,
  /** `listDirectory` 并发 stat 批大小。 */
  statBatchSize: 64,
  /** 递归复制/删除共享并发池上限。 */
  transferConcurrency: 8,
  /** 常规文件复制分块大小（256 KiB）。 */
  copyBufferBytes: 256 * 1024,
  /** `find` 搜索超时（10 秒）。 */
  searchTimeoutMs: 10_000,
  /** 单次搜索最多读取的候选文件数，达到即截断并设 `truncated: true`。 */
  searchScannedFileLimit: 2000,
  /** 内容搜索单文件大小上限（2 MiB）。 */
  searchMaxFileBytes: 2 * 1024 * 1024,
  /** 内容命中摘录最大字符数。 */
  searchSnippetMaxChars: 200,
  /** `find` 输出最大缓冲（16 MiB）。 */
  findMaxBufferBytes: 16 * 1024 * 1024,
  /** 搜索深度与条数契约边界。 */
  searchCurrentDepth: 1,
  searchSubtreeDepth: 3,
  searchMinDepth: 1,
  searchMaxDepth: 8,
  searchDefaultLimit: 200,
  searchMaxLimit: 500,
  searchMaxQueryLength: 256,
} as const

/** 支持在线文本读写的文件扩展名（小写，不含前导点）。 */
export const EDITABLE_TEXT_EXTENSIONS: readonly string[] = [
  "bash",
  "c",
  "cc",
  "cfg",
  "conf",
  "cpp",
  "css",
  "csv",
  "env",
  "gitignore",
  "go",
  "gradle",
  "groovy",
  "h",
  "hpp",
  "htm",
  "html",
  "ini",
  "java",
  "js",
  "json",
  "jsx",
  "kt",
  "kts",
  "less",
  "log",
  "md",
  "mjs",
  "php",
  "properties",
  "py",
  "rs",
  "scss",
  "sh",
  "sql",
  "svg",
  "toml",
  "ts",
  "tsx",
  "txt",
  "vue",
  "xml",
  "yaml",
  "yml",
  "zsh",
] as const

/** 支持在线文本读写的无扩展名或点开头文件名（小写）。 */
export const EDITABLE_TEXT_NAMES: readonly string[] = [
  "dockerfile",
  "makefile",
  "gemfile",
  "rakefile",
  ".gitignore",
  ".editorconfig",
  ".env",
] as const

/**
 * 写操作互斥锁与任务类型。
 * 所有文件写操作共用域级冲突键 `files:mutations`，防止同树并发删改。
 */
export const FILES_TASK_STORAGE = {
  lockTarget: "files:mutations",
  kinds: {
    create: "file.create",
    rename: "file.rename",
    delete: "file.delete",
    copy: "file.copy",
    move: "file.move",
    writeContent: "file.write-content",
  },
} as const

/**
 * 原子发布与竞争保护规则（跨语言实现必须保持一致）。
 */
export const FILES_ATOMIC_PUBLISH_RULES = {
  createFileFlag: "wx",
  renameForbidsOverwrite: true,
  copyUsesStagingAndHardlinkPublish: true,
  copyRollbackVerifiesDevAndIno: true,
  moveFallsBackToCopyThenRemoveOnExdev: true,
  writeContentVerifiesTargetDevInoBeforeRename: true,
  uploadUsesExclusivePartAndHardlinkPublish: true,
} as const
