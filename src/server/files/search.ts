import { promises as fs } from "node:fs"
import { PublicOperationError } from "@server/common/public-error"
import {
  type FreewindFsIndexClient,
  FreewindFsIndexError,
  getFsIndexClient,
} from "@server/fs-index/client"
import { resolveEffectiveFilesSettings } from "@server/server-config/service"
import type { FileSearchMatch, FileSearchResponse } from "@shared/api-contract"
import { isInside, resolveExistingDirectory } from "./service"

/** 单次内容搜索的硬边界：读文件上限与数量上限，避免拖垮服务。 */
export const SEARCH_SCANNED_FILE_LIMIT = 2000
export const SEARCH_MAX_FILE_BYTES = 2 * 1024 * 1024
export const SEARCH_SNIPPET_MAX_CHARS = 200

export type FileSearchInput = {
  root: string
  query: string
  mode: "fuzzy" | "substring" | "wildcard" | "exact"
  caseSensitive: boolean
  searchContent: boolean
  scope?: "current" | "subtree" | "global"
  maxDepth: number
  limit: number
  /** 测试可注入受控 CLI 客户端，避免读取宿主机真实索引。 */
  fsIndex?: FreewindFsIndexClient
}

const matchFuzzySubsequence = (haystack: string, needle: string): boolean => {
  if (needle.length === 0) return true
  let j = 0
  for (let i = 0; i < haystack.length && j < needle.length; i += 1) {
    if (haystack[i] === needle[j]) j += 1
  }
  return j === needle.length
}

/** 文件名匹配：支持子序列模糊（fuzzy）、子串、通配与精确匹配。 */
export const matchFileName = (
  name: string,
  query: string,
  mode: FileSearchInput["mode"],
  caseSensitive: boolean
): boolean => {
  const haystack = caseSensitive ? name : name.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()

  if (mode === "fuzzy") return matchFuzzySubsequence(haystack, needle)
  if (mode === "exact") return haystack === needle
  if (mode === "substring") return haystack.includes(needle)
  const pattern = needle
    .split("")
    .map((char) => {
      if (char === "*") return ".*"
      if (char === "?") return "."
      return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    })
    .join("")
  return new RegExp(`^${pattern}$`).test(haystack)
}

/** 内容匹配：返回首个命中行（截断）与行号，行号从 1 开始。 */
export const findSnippet = (
  content: string,
  query: string,
  caseSensitive: boolean
): { lineNumber: number; text: string } | null => {
  const needle = caseSensitive ? query : query.toLowerCase()
  const lines = content.split("\n")
  for (const [index, line] of lines.entries()) {
    const haystack = caseSensitive ? line : line.toLowerCase()
    if (haystack.includes(needle)) {
      return {
        lineNumber: index + 1,
        text: line.slice(0, SEARCH_SNIPPET_MAX_CHARS),
      }
    }
  }
  return null
}

const toIndexError = (error: unknown): unknown => {
  if (error instanceof FreewindFsIndexError && error.isNotReady) {
    return new PublicOperationError(
      409,
      "文件索引尚未建立，请先在「文件索引」中初始化"
    )
  }
  return error
}

/**
 * 统一搜索入口（严格基于 freewind-fs-index，不再回退 `/usr/bin/find` 实时扫盘）：
 * - 仅搜文件名（searchContent = false）时，直接调用 `freewind-fs-index search --json`；
 * - 开启搜文件内容时，由索引给出受限候选文件列表，再逐个读取真实文件内容匹配片段；
 * - 索引未建立时明确返回 409，由用户先建立索引。
 */
export const searchFiles = async (
  input: FileSearchInput
): Promise<FileSearchResponse> => {
  const effectiveSettings = resolveEffectiveFilesSettings()
  const scope = input.scope ?? (input.maxDepth <= 1 ? "current" : "subtree")
  const root =
    scope === "global"
      ? await resolveExistingDirectory(effectiveSettings.rootPath)
      : await resolveExistingDirectory(input.root)

  const client = input.fsIndex ?? getFsIndexClient()

  if (!input.searchContent) {
    const res = await client
      .search({
        keyword: input.query,
        roots: [root],
        mode: input.mode,
        caseSensitive: input.caseSensitive,
        maxDepth: scope === "current" ? 1 : undefined,
        kind: "all",
        limit: input.limit,
      })
      .catch((error) => {
        throw toIndexError(error)
      })

    const matches: FileSearchMatch[] = res.items
      .filter((item) => isInside(root, item.path))
      .map((item) => ({
        path: item.path,
        name: item.name,
        kind: item.kind,
        size: item.size,
        modified: Math.floor(item.mtime_ms / 1000),
        source: "name",
        snippet: null,
        lineNumber: null,
      }))

    const scannedCandidates =
      typeof res.debug?.scanned_candidates === "number"
        ? res.debug.scanned_candidates
        : res.total_matches

    return {
      root,
      query: input.query,
      matches,
      scannedFiles: scannedCandidates,
      truncated: res.truncated,
      engine: "index",
      indexedAt:
        res.indexed_at_ms !== null
          ? Math.floor(res.indexed_at_ms / 1000)
          : null,
      debug: res.debug,
    }
  }

  // 内容搜索：由索引枚举候选文件（受 maxDepth 和数量上限约束），再读真实文件内容
  const contentMaxDepth =
    scope === "current"
      ? 1
      : scope === "global"
        ? Math.min(input.maxDepth, 4)
        : input.maxDepth

  const candidateRes = await client
    .search({
      roots: [root],
      kind: "file",
      maxDepth: contentMaxDepth,
      limit: SEARCH_SCANNED_FILE_LIMIT,
    })
    .catch((error) => {
      throw toIndexError(error)
    })

  const matches: FileSearchMatch[] = []
  let scannedFiles = 0
  let truncated = candidateRes.truncated

  for (const item of candidateRes.items) {
    if (matches.length >= input.limit) {
      truncated = true
      break
    }
    if (scannedFiles >= SEARCH_SCANNED_FILE_LIMIT) {
      truncated = true
      break
    }
    if (!isInside(root, item.path)) continue

    const info = await fs.stat(item.path).catch(() => null)
    if (!info?.isFile()) continue
    scannedFiles += 1

    const base = {
      path: item.path,
      name: item.name,
      kind: "file" as const,
      size: info.size,
      modified: Math.floor(info.mtimeMs / 1000),
    }

    if (
      matchFileName(base.name, input.query, input.mode, input.caseSensitive)
    ) {
      matches.push({ ...base, source: "name", snippet: null, lineNumber: null })
      continue
    }
    if (info.size > SEARCH_MAX_FILE_BYTES) continue

    const content = await fs.readFile(item.path, "utf8").catch(() => null)
    if (content === null) continue
    const hit = findSnippet(content, input.query, input.caseSensitive)
    if (hit) {
      matches.push({
        ...base,
        source: "content",
        snippet: hit.text,
        lineNumber: hit.lineNumber,
      })
    }
  }

  return {
    root,
    query: input.query,
    matches,
    scannedFiles,
    truncated,
    engine: "index",
    indexedAt:
      candidateRes.indexed_at_ms !== null
        ? Math.floor(candidateRes.indexed_at_ms / 1000)
        : null,
  }
}
