import {
  browseFsIndex,
  fetchDirectory,
  fetchFileContent,
  fetchFsIndexStatus,
  searchFsIndex,
} from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"
import {
  fromIndexNode,
  getSmartFolderMeta,
  mergeDirectoryItems,
  normalizePath,
} from "./domain"
import type { FinderItem, FinderSearchFilters, SmartFolderId } from "./types"

export const filesKeys = {
  all: ["files"] as const,
  hostAll: (hostId?: string) => ["files", hostId ?? "active"] as const,
  home: (hostId?: string) => ["files", hostId ?? "active", "home"] as const,
  status: (hostId?: string) =>
    ["files", hostId ?? "active", "fs-index-status"] as const,
  directory: (path: string, hostId?: string) =>
    ["files", hostId ?? "active", "dir", normalizePath(path)] as const,
  flatten: (path: string, showHidden: boolean, hostId?: string) =>
    [
      "files",
      hostId ?? "active",
      "flatten",
      normalizePath(path),
      showHidden,
    ] as const,
  smart: (
    id: SmartFolderId,
    showHidden: boolean,
    rootPath?: string,
    hostId?: string
  ) =>
    [
      "files",
      hostId ?? "active",
      "smart",
      id,
      showHidden,
      rootPath ?? "global",
    ] as const,
  tagged: (hostId?: string) => ["files", hostId ?? "active", "tagged"] as const,
  search: (
    filters: FinderSearchFilters,
    currentPath: string,
    showHidden: boolean,
    hostId?: string
  ) =>
    [
      "files",
      hostId ?? "active",
      "search",
      filters.query,
      filters.scope,
      filters.mode,
      filters.kind,
      filters.ext,
      filters.minSizeMb,
      currentPath,
      showHidden,
    ] as const,
  content: (path: string, hostId?: string) =>
    ["files", hostId ?? "active", "content", normalizePath(path)] as const,
  dirSummary: (path: string, hostId?: string) =>
    ["files", hostId ?? "active", "dir-summary", normalizePath(path)] as const,
}

export type FinderDirectoryResult = {
  path: string
  items: FinderItem[]
  source: "hybrid" | "live" | "index"
  indexedAt: number | null
  totalCount: number
  truncated: boolean
  trashPath?: string
}

/** 读取服务端默认路径（通常是当前用户 Home 目录）。 */
export const useFinderHomeQuery = (hostId?: string) =>
  useQuery({
    queryKey: filesKeys.home(hostId),
    queryFn: async () => {
      const res = await fetchDirectory("", hostId)
      return res.path
    },
    staleTime: 5 * 60 * 1000,
  })

export const useFinderIndexStatusQuery = (hostId?: string) =>
  useQuery({
    queryKey: filesKeys.status(hostId),
    queryFn: () => fetchFsIndexStatus(hostId),
    staleTime: 30_000,
    retry: false,
  })

/**
 * 混合目录查询：并发读取实时文件系统与 freewind-fs-index 聚合目录，
 * 既保证文件增删改实时准确，又让每个子目录毫秒级展示递归总大小与文件数。
 */
export const useFinderDirectoryQuery = (
  path: string,
  enabled: boolean,
  hostId?: string
) => {
  const normalized = normalizePath(path)
  return useQuery({
    queryKey: filesKeys.directory(normalized, hostId),
    enabled,
    staleTime: 10_000,
    queryFn: async (): Promise<FinderDirectoryResult> => {
      const [liveResult, indexResult] = await Promise.allSettled([
        fetchDirectory(normalized, hostId),
        browseFsIndex(
          {
            path: normalized,
            limit: 0,
            sort: "size",
            order: "desc",
            withAttrs: true,
          },
          hostId
        ),
      ])

      const live = liveResult.status === "fulfilled" ? liveResult.value : null
      const indexed =
        indexResult.status === "fulfilled" ? indexResult.value : null

      if (!live && !indexed) {
        throw liveResult.status === "rejected"
          ? liveResult.reason
          : new Error("读取目录失败")
      }

      const items = mergeDirectoryItems(
        live ? live.entries : null,
        indexed ? indexed.items : null
      )

      return {
        path: live?.path ?? indexed?.path ?? normalized,
        items,
        source: live && indexed ? "hybrid" : live ? "live" : "index",
        indexedAt: indexed?.indexedAt ?? null,
        totalCount: items.length,
        truncated: indexed?.truncated ?? false,
        trashPath: live?.trashPath,
      }
    },
  })
}

/** 递归平铺当前目录：通过 freewind-fs-index 返回该目录下所有子目录与子文件。 */
export const useFinderFlattenQuery = (
  path: string,
  showHidden: boolean,
  enabled: boolean,
  hostId?: string
) => {
  const normalized = normalizePath(path)
  return useQuery({
    queryKey: filesKeys.flatten(normalized, showHidden, hostId),
    enabled,
    staleTime: 15_000,
    retry: false,
    queryFn: async () => {
      const res = hostId
        ? await searchFsIndex(
            {
              roots: [normalized],
              kind: "all",
              noHidden: !showHidden,
              sortBy: "mtime",
              sortOrder: "desc",
              limit: 0,
              withAttrs: true,
            },
            hostId
          )
        : await searchFsIndex({
            roots: [normalized],
            kind: "all",
            noHidden: !showHidden,
            sortBy: "mtime",
            sortOrder: "desc",
            limit: 0,
            withAttrs: true,
          })
      const items = res.items
        .map(fromIndexNode)
        .filter((item) => normalizePath(item.path) !== normalized)
      return {
        path: normalized,
        items,
        totalMatches: res.totalMatches,
        truncated: res.truncated,
        indexedAt: res.indexedAt,
        elapsedMs: res.elapsedMs,
      }
    },
  })
}

/** 智能分类：由 freewind-fs-index search 毫秒级驱动，支持高上限返回以完整构建目录树。 */
export const useFinderSmartFolderQuery = (
  smartId: SmartFolderId,
  showHidden: boolean,
  enabled: boolean,
  rootPath?: string,
  hostId?: string
) =>
  useQuery({
    queryKey: filesKeys.smart(smartId, showHidden, rootPath, hostId),
    enabled,
    staleTime: 20_000,
    retry: false,
    queryFn: async () => {
      const meta = getSmartFolderMeta(smartId)
      const body = {
        ...(meta.buildQuery({ rootPath, showHidden }) as Parameters<
          typeof searchFsIndex
        >[0]),
        withAttrs: true,
      }
      const res = hostId
        ? await searchFsIndex(body, hostId)
        : await searchFsIndex(body)
      return {
        items: res.items.map(fromIndexNode),
        totalMatches: res.totalMatches,
        truncated: res.truncated,
        indexedAt: res.indexedAt,
        elapsedMs: res.elapsedMs,
      }
    },
  })

/** 本机索引搜索：支持当前目录与全盘、模糊/子串/通配/精确、扩展名、最小体积。 */
export const useFinderSearchQuery = (
  filters: FinderSearchFilters,
  currentPath: string,
  showHidden: boolean,
  enabled: boolean,
  hostId?: string
) => {
  const trimmed = filters.query.trim()
  const exts = filters.ext
    .split(/[,\s]+/)
    .map((s) => s.trim().replace(/^\./, ""))
    .filter(Boolean)

  return useQuery({
    queryKey: filesKeys.search(filters, currentPath, showHidden, hostId),
    enabled:
      enabled &&
      (trimmed.length > 0 || exts.length > 0 || filters.minSizeMb > 0),
    staleTime: 10_000,
    retry: false,
    queryFn: async () => {
      const body = {
        keyword: trimmed || undefined,
        roots:
          filters.scope === "current" && currentPath !== "/"
            ? [normalizePath(currentPath)]
            : undefined,
        mode: filters.mode,
        caseSensitive: false,
        kind: filters.kind,
        ext: exts.length > 0 ? exts : undefined,
        noHidden: !showHidden,
        minSize:
          filters.minSizeMb > 0
            ? Math.round(filters.minSizeMb * 1024 * 1024)
            : undefined,
        sortBy: (trimmed ? "score" : "size") as "score" | "size",
        sortOrder: "desc" as const,
        limit: 0,
        withAttrs: true,
      }
      const res = hostId
        ? await searchFsIndex(body, hostId)
        : await searchFsIndex(body)
      return {
        items: res.items.map(fromIndexNode),
        totalMatches: res.totalMatches,
        truncated: res.truncated,
        indexedAt: res.indexedAt,
        elapsedMs: res.elapsedMs,
      }
    },
  })
}

/** 查询所有带标签属性的文件/目录（走 freewind-fs-index --has-attr 反向索引快路径）。 */
export const useFinderTaggedQuery = (enabled: boolean, hostId?: string) =>
  useQuery({
    queryKey: filesKeys.tagged(hostId),
    enabled,
    staleTime: 20_000,
    retry: false,
    queryFn: async () => {
      const body = {
        hasAttr: ["tags"],
        withAttrs: true,
        sortBy: "mtime" as const,
        sortOrder: "desc" as const,
        limit: 0,
      }
      const res = hostId
        ? await searchFsIndex(body, hostId)
        : await searchFsIndex(body)
      return res.items.map(fromIndexNode)
    },
  })

/** 文本/代码文件内容查询，用于快速预览与检验器在线编辑。 */
export const useFinderTextContentQuery = (
  path: string | null,
  enabled: boolean,
  hostId?: string
) =>
  useQuery({
    queryKey: filesKeys.content(path ?? "", hostId),
    enabled: enabled && Boolean(path),
    staleTime: 15_000,
    retry: false,
    queryFn: () => fetchFileContent(path ?? "", hostId),
  })

/** 目录内最大子项摘要（用于快速预览与检验器展示目录体积分布）。 */
export const useFinderDirTopChildrenQuery = (
  path: string | null,
  enabled: boolean,
  hostId?: string
) =>
  useQuery({
    queryKey: filesKeys.dirSummary(path ?? "", hostId),
    enabled: enabled && Boolean(path),
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const res = await browseFsIndex(
        {
          path: path ?? "/",
          sort: "size",
          order: "desc",
          limit: 8,
        },
        hostId
      )
      return res.items.map(fromIndexNode)
    },
  })
