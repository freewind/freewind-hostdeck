import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type {
  GeminiConfigFileEntry,
  GeminiExportFormat,
  GeminiFileContentResponse,
  GeminiOverviewResponse,
  GeminiSessionExportResponse,
  GeminiSessionSource,
  GeminiSessionSourceSummary,
  GeminiSessionSummary,
  GeminiSessionsResponse,
} from "@shared/api-contract"

const MAX_CONFIG_FILES = 200
const MAX_CONFIG_DEPTH = 4
const MAX_READ_BYTES = 512 * 1024

/** 扫描配置目录时跳过的运行态/缓存/大体积目录。 */
const SKIPPED_TOP_DIRS = new Set([
  "antigravity",
  "antigravity-cli",
  "tmp",
  "history",
  "sandbox",
  "node_modules",
  ".git",
])

const SKIPPED_SUB_DIRS = new Set([
  "node_modules",
  ".git",
  "skills.bak-202612051256",
])

const SOURCE_META: Record<
  GeminiSessionSource,
  { title: string; dirName: string }
> = {
  antigravity: { title: "Antigravity (IDE)", dirName: "antigravity" },
  "antigravity-cli": {
    title: "Antigravity CLI",
    dirName: "antigravity-cli",
  },
}

const isSensitiveFile = (relativePath: string): boolean => {
  const base = path.basename(relativePath).toLowerCase()
  return (
    base === "oauth_creds.json" ||
    base.includes("oauth-token") ||
    base.includes("oauth_token")
  )
}

const isLikelyTextEditable = (relativePath: string): boolean => {
  if (isSensitiveFile(relativePath)) return false
  const base = path.basename(relativePath).toLowerCase()
  if (base === "installation_id" || base.startsWith(".")) return false
  const ext = path.extname(base)
  return (
    ext === "" ||
    ext === ".md" ||
    ext === ".json" ||
    ext === ".txt" ||
    ext === ".yaml" ||
    ext === ".yml" ||
    ext === ".toml" ||
    ext === ".bak" ||
    ext === ".ts" ||
    ext === ".js"
  )
}

export const resolveGeminiConfigDir = (): string =>
  path.join(os.homedir(), ".gemini")

const assertPathInsideRoot = (
  rootDir: string,
  relativePath: string
): string => {
  const cleaned = relativePath.trim()
  if (!cleaned || path.isAbsolute(cleaned)) {
    throw new PublicOperationError(400, "文件路径必须为非空相对路径")
  }
  const resolvedRoot = path.resolve(rootDir)
  const target = path.resolve(resolvedRoot, cleaned)
  const rel = path.relative(resolvedRoot, target)
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new PublicOperationError(403, "不允许访问配置目录之外的路径")
  }
  return target
}

const collectConfigFiles = async (
  rootDir: string
): Promise<GeminiConfigFileEntry[]> => {
  const entries: GeminiConfigFileEntry[] = []

  const walk = async (currentDir: string, depth: number): Promise<void> => {
    if (depth > MAX_CONFIG_DEPTH || entries.length >= MAX_CONFIG_FILES) return
    let dirents: fs.Dirent[]
    try {
      dirents = await fsp.readdir(currentDir, { withFileTypes: true })
    } catch {
      return
    }
    dirents.sort((a, b) => a.name.localeCompare(b.name))

    for (const item of dirents) {
      if (entries.length >= MAX_CONFIG_FILES) break
      if (
        depth === 0 &&
        item.isDirectory() &&
        SKIPPED_TOP_DIRS.has(item.name)
      ) {
        continue
      }
      if (
        item.isDirectory() &&
        (SKIPPED_SUB_DIRS.has(item.name) || item.name.startsWith("skills.bak-"))
      ) {
        continue
      }

      const fullPath = path.join(currentDir, item.name)
      if (item.isDirectory()) {
        await walk(fullPath, depth + 1)
        continue
      }
      if (!item.isFile()) continue

      try {
        const stat = await fsp.stat(fullPath)
        const relativePath = path
          .relative(rootDir, fullPath)
          .split(path.sep)
          .join("/")
        const sensitive = isSensitiveFile(relativePath)
        entries.push({
          relativePath,
          name: item.name,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          editable: isLikelyTextEditable(relativePath),
          sensitive,
        })
      } catch {
        // 忽略瞬时失效或无权限文件
      }
    }
  }

  await walk(rootDir, 0)
  // 根目录文件优先，其余按路径字典序排列
  entries.sort((a, b) => {
    const aNested = a.relativePath.includes("/") ? 1 : 0
    const bNested = b.relativePath.includes("/") ? 1 : 0
    if (aNested !== bNested) return aNested - bNested
    return a.relativePath.localeCompare(b.relativePath)
  })
  return entries
}

const countSessionsInDb = (dbPath: string): number => {
  if (!fs.existsSync(dbPath)) return 0
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const row = db
      .prepare("SELECT COUNT(*) AS cnt FROM conversation_summaries")
      .get() as { cnt?: number } | undefined
    return Number(row?.cnt ?? 0)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 Gemini 会话摘要库失败（${dbPath}）：${detail}`, {
      tag: "gemini",
    })
    throw error
  } finally {
    db?.close()
  }
}

export const getGeminiOverview = async (): Promise<GeminiOverviewResponse> => {
  const configDir = resolveGeminiConfigDir()
  const exists = fs.existsSync(configDir)
  const files = exists ? await collectConfigFiles(configDir) : []
  const sources: GeminiSessionSourceSummary[] = (
    ["antigravity", "antigravity-cli"] as const
  ).map((id) => {
    const meta = SOURCE_META[id]
    const dbPath = path.join(
      configDir,
      meta.dirName,
      "conversation_summaries.db"
    )
    const dbExists = fs.existsSync(dbPath)
    return {
      id,
      title: meta.title,
      dbPath,
      exists: dbExists,
      sessionCount: dbExists ? countSessionsInDb(dbPath) : 0,
    }
  })

  return { configDir, exists, files, sources }
}

const maskSensitiveContent = (relativePath: string): string =>
  `# 该文件 (${relativePath}) 包含认证凭据，出于安全策略已脱敏，不支持在线查看或编辑。`

export const readGeminiConfigFile = async (
  relativePath: string
): Promise<GeminiFileContentResponse> => {
  const rootDir = resolveGeminiConfigDir()
  const target = assertPathInsideRoot(rootDir, relativePath)
  const stat = await fsp.stat(target)
  if (!stat.isFile()) {
    throw new PublicOperationError(400, "目标不是文件")
  }

  const normalizedRel = path.relative(rootDir, target).split(path.sep).join("/")
  const sensitive = isSensitiveFile(normalizedRel)
  const editable = isLikelyTextEditable(normalizedRel)

  if (sensitive) {
    return {
      relativePath: normalizedRel,
      fullPath: target,
      content: maskSensitiveContent(normalizedRel),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      editable: false,
      sensitive: true,
      truncated: false,
    }
  }

  const truncated = stat.size > MAX_READ_BYTES
  const buffer = await fsp.readFile(target)
  const slice = truncated ? buffer.subarray(0, MAX_READ_BYTES) : buffer
  return {
    relativePath: normalizedRel,
    fullPath: target,
    content: slice.toString("utf8"),
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    editable: editable && !truncated,
    sensitive: false,
    truncated,
  }
}

export const saveGeminiConfigFile = async (
  relativePath: string,
  content: string
): Promise<GeminiFileContentResponse> => {
  const rootDir = resolveGeminiConfigDir()
  const target = assertPathInsideRoot(rootDir, relativePath)
  const normalizedRel = path.relative(rootDir, target).split(path.sep).join("/")

  if (isSensitiveFile(normalizedRel)) {
    throw new PublicOperationError(403, "凭据文件禁止在线修改")
  }
  if (!isLikelyTextEditable(normalizedRel)) {
    throw new PublicOperationError(403, "该文件类型为只读，不支持编辑")
  }
  if (path.extname(normalizedRel).toLowerCase() === ".json") {
    try {
      JSON.parse(content)
    } catch {
      throw new PublicOperationError(400, "JSON 格式不合法，请检查后再保存")
    }
  }

  const stat = await fsp.stat(target)
  if (!stat.isFile()) {
    throw new PublicOperationError(400, "目标不是文件")
  }

  await fsp.writeFile(target, content, "utf8")
  return readGeminiConfigFile(normalizedRel)
}

const parseWorkspaceUris = (raw: string): string[] => {
  if (!raw.trim()) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("workspace_uris 不是 JSON 数组")
    }
    return parsed.filter((item): item is string => typeof item === "string")
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 Gemini workspace_uris 失败：${detail}`, {
      tag: "gemini",
    })
    throw new Error(`解析 Gemini workspace_uris 失败：${detail}`, {
      cause: error,
    })
  }
}

export const listGeminiSessions = (
  source: GeminiSessionSource,
  query?: string
): GeminiSessionsResponse => {
  const configDir = resolveGeminiConfigDir()
  const meta = SOURCE_META[source]
  const sourceDir = path.join(configDir, meta.dirName)
  const dbPath = path.join(sourceDir, "conversation_summaries.db")
  if (!fs.existsSync(dbPath)) {
    return {
      source,
      title: meta.title,
      dbPath,
      exists: false,
      sessions: [],
    }
  }

  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const trimmed = query?.trim() ?? ""
    const rows = trimmed
      ? (db
          .prepare(
            `SELECT conversation_id, title, preview, step_count, last_modified_time, last_user_input_time, workspace_uris, status
             FROM conversation_summaries
             WHERE title LIKE ? OR preview LIKE ? OR workspace_uris LIKE ?
             ORDER BY last_modified_time DESC
             LIMIT 200`
          )
          .all(`%${trimmed}%`, `%${trimmed}%`, `%${trimmed}%`) as Array<
          Record<string, unknown>
        >)
      : (db
          .prepare(
            `SELECT conversation_id, title, preview, step_count, last_modified_time, last_user_input_time, workspace_uris, status
             FROM conversation_summaries
             ORDER BY last_modified_time DESC
             LIMIT 200`
          )
          .all() as Array<Record<string, unknown>>)

    const sessions: GeminiSessionSummary[] = rows.map((row) => {
      const conversationId = String(row.conversation_id ?? "")
      const detailPath = path.join(
        sourceDir,
        "conversations",
        `${conversationId}.db`
      )
      return {
        conversationId,
        title: String(row.title ?? ""),
        preview: String(row.preview ?? ""),
        stepCount: Number(row.step_count ?? 0),
        lastModifiedTime: String(row.last_modified_time ?? ""),
        lastUserInputTime: String(row.last_user_input_time ?? ""),
        workspaceUris: parseWorkspaceUris(String(row.workspace_uris ?? "[]")),
        status: String(row.status ?? ""),
        hasDetailDb: fs.existsSync(detailPath),
      }
    })

    return {
      source,
      title: meta.title,
      dbPath,
      exists: true,
      sessions,
    }
  } finally {
    db?.close()
  }
}

const sanitizeFilePart = (value: string): string =>
  value
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "session"

type TranscriptMedia = {
  mime_type?: unknown
  uri?: unknown
}

type TranscriptEntry = {
  step_index?: unknown
  source?: unknown
  type?: unknown
  status?: unknown
  created_at?: unknown
  content?: unknown
  error?: unknown
  media?: unknown
  [key: string]: unknown
}

const extractUserRequestText = (content: string): string => {
  const startTag = "<USER_REQUEST>"
  const endTag = "</USER_REQUEST>"
  const startIndex = content.indexOf(startTag)
  const endIndex = content.lastIndexOf(endTag)
  if (startIndex === -1 || endIndex <= startIndex) {
    return content.trim()
  }
  return content.slice(startIndex + startTag.length, endIndex).trim()
}

const readTranscriptEntries = (
  transcriptPath: string
): TranscriptEntry[] | null => {
  if (!fs.existsSync(transcriptPath)) return null
  const raw = fs.readFileSync(transcriptPath, "utf8")
  const entries: TranscriptEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      entries.push(parsed as TranscriptEntry)
    }
  }
  return entries
}

const formatSectionHeading = (label: string, createdAt: unknown): string =>
  typeof createdAt === "string" && createdAt.trim()
    ? `## ${label} · ${createdAt.trim()}`
    : `## ${label}`

const formatTranscriptMarkdown = (entries: TranscriptEntry[]): string[] => {
  const lines: string[] = []
  for (const entry of entries) {
    const type = typeof entry.type === "string" ? entry.type : ""
    if (type === "USER_INPUT") {
      const rawContent = typeof entry.content === "string" ? entry.content : ""
      const text = extractUserRequestText(rawContent)
      const mediaItems = Array.isArray(entry.media)
        ? (entry.media as TranscriptMedia[])
            .map((item) => (typeof item?.uri === "string" ? item.uri : ""))
            .filter(Boolean)
        : []
      if (!text && mediaItems.length === 0) continue
      lines.push(formatSectionHeading("User", entry.created_at), "")
      if (text) lines.push(text, "")
      if (mediaItems.length > 0) {
        for (const uri of mediaItems) {
          lines.push(`- 附件: \`${uri}\``)
        }
        lines.push("")
      }
      continue
    }

    if (type === "PLANNER_RESPONSE") {
      const text = typeof entry.content === "string" ? entry.content.trim() : ""
      const err = typeof entry.error === "string" ? entry.error.trim() : ""
      if (text) {
        lines.push(formatSectionHeading("Assistant", entry.created_at), "")
        lines.push(text, "")
      }
      if (err) {
        lines.push(
          formatSectionHeading("Assistant Error", entry.created_at),
          ""
        )
        lines.push(`> ${err}`, "")
      }
      continue
    }

    if (type === "ERROR_MESSAGE") {
      const err = typeof entry.error === "string" ? entry.error.trim() : ""
      if (!err) continue
      lines.push(formatSectionHeading("Error", entry.created_at), "")
      lines.push(`> ${err}`, "")
    }
  }
  return lines
}

export const exportGeminiSession = (
  source: GeminiSessionSource,
  conversationId: string,
  format: GeminiExportFormat
): GeminiSessionExportResponse => {
  if (
    !conversationId ||
    conversationId.includes("/") ||
    conversationId.includes("\\") ||
    conversationId.includes("..")
  ) {
    throw new PublicOperationError(400, "会话 ID 格式无效")
  }

  const configDir = resolveGeminiConfigDir()
  const meta = SOURCE_META[source]
  const sourceDir = path.join(configDir, meta.dirName)
  const summaryDbPath = path.join(sourceDir, "conversation_summaries.db")
  if (!fs.existsSync(summaryDbPath)) {
    throw new PublicOperationError(404, "会话索引数据库不存在")
  }

  let summaryRow: Record<string, unknown> | undefined
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(summaryDbPath, { readOnly: true })
    summaryRow = db
      .prepare(
        `SELECT conversation_id, title, preview, step_count, last_modified_time, last_user_input_time, workspace_uris, status, source, project_id, agent_name
         FROM conversation_summaries
         WHERE conversation_id = ?`
      )
      .get(conversationId) as Record<string, unknown> | undefined

    if (!summaryRow) {
      throw new PublicOperationError(404, "未找到指定会话")
    }
  } finally {
    db?.close()
  }

  const transcriptPath = path.join(
    sourceDir,
    "brain",
    conversationId,
    ".system_generated",
    "logs",
    "transcript_full.jsonl"
  )
  const transcriptEntries = readTranscriptEntries(transcriptPath)

  const detailDbPath = path.join(
    sourceDir,
    "conversations",
    `${conversationId}.db`
  )
  let detailSteps: Array<Record<string, unknown>> = []
  if (fs.existsSync(detailDbPath)) {
    let detailDb: DatabaseSync | null = null
    try {
      detailDb = new DatabaseSync(detailDbPath, { readOnly: true })
      detailSteps = detailDb
        .prepare(
          "SELECT idx, step_type, status, step_format, length(metadata) AS metadata_bytes, length(step_payload) AS payload_bytes FROM steps ORDER BY idx ASC"
        )
        .all() as Array<Record<string, unknown>>
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`读取 Gemini 会话详情库失败（${detailDbPath}）：${detail}`, {
        tag: "gemini",
      })
      throw error
    } finally {
      detailDb?.close()
    }
  }

  const title = String(summaryRow.title ?? "") || conversationId
  const workspaceUris = parseWorkspaceUris(
    String(summaryRow.workspace_uris ?? "[]")
  )
  const baseName = `${source}-${sanitizeFilePart(title)}-${conversationId.slice(0, 8)}`
  const note =
    transcriptEntries === null
      ? "未找到完整会话日志文件（transcript_full.jsonl），当前仅导出索引元数据。"
      : format === "markdown"
        ? "已从 transcript_full.jsonl 导出完整对话（Markdown 仅含用户与助手正文及错误；JSON 包含全部工具调用与输出）。"
        : "已从 transcript_full.jsonl 导出完整会话记录。"

  if (format === "json") {
    const payload = {
      source,
      sourceTitle: meta.title,
      exportedAt: new Date().toISOString(),
      conversationId,
      title,
      preview: String(summaryRow.preview ?? ""),
      stepCount: Number(summaryRow.step_count ?? 0),
      lastModifiedTime: String(summaryRow.last_modified_time ?? ""),
      lastUserInputTime: String(summaryRow.last_user_input_time ?? ""),
      workspaceUris,
      status: String(summaryRow.status ?? ""),
      transcript: {
        exists: transcriptEntries !== null,
        path: transcriptPath,
        entryCount: transcriptEntries?.length ?? 0,
        entries: transcriptEntries ?? [],
      },
      detailDb: {
        exists: fs.existsSync(detailDbPath),
        path: detailDbPath,
        stepSummary: detailSteps,
      },
    }
    return {
      filename: `${baseName}.json`,
      mimeType: "application/json;charset=utf-8",
      content: JSON.stringify(payload, null, 2),
      note,
    }
  }

  const mdLines: string[] = [
    `# ${title}`,
    "",
    `- **来源**: ${meta.title} (\`${source}\`)`,
    `- **会话 ID**: \`${conversationId}\``,
    `- **最后更新**: ${String(summaryRow.last_modified_time ?? "")}`,
    `- **步数**: ${Number(summaryRow.step_count ?? 0)}`,
    ...(workspaceUris.length > 0
      ? [`- **工作区**: ${workspaceUris.join(", ")}`]
      : []),
    "",
  ]

  if (transcriptEntries !== null) {
    const dialogueLines = formatTranscriptMarkdown(transcriptEntries)
    if (dialogueLines.length > 0) {
      mdLines.push(...dialogueLines)
    } else {
      mdLines.push("_暂无可导出的对话文本_", "")
    }
  } else {
    const preview = String(summaryRow.preview ?? "").trim()
    if (preview) {
      mdLines.push("## 摘要预览", "", preview, "")
    }
    mdLines.push(`_未找到会话日志文件：\`${transcriptPath}\`_`, "")
  }

  return {
    filename: `${baseName}.md`,
    mimeType: "text/markdown;charset=utf-8",
    content: mdLines.join("\n"),
    note,
  }
}
