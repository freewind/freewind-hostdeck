import { basenameOf, dirnameOf, normalizePath } from "./domain"
import type { FinderItem, ResultTreeSortBy } from "./types"

export type ResultTreeDirNode = {
  /** 该目录节点的完整绝对路径。 */
  path: string
  /** 显示名称；开启压缩空目录路径时可能为 `Users/peng.li/Downloads` 形态。 */
  label: string
  /** 仅最后一段目录名（如 `Downloads`）。 */
  leafName: string
  /** 压缩后的前缀路径（若有），用于弱化展示。 */
  prefixLabel: string
  /** 该目录下（含子目录）命中的文件总数。 */
  matchedFileCount: number
  /** 该目录下（含子目录）命中文件的总字节数。 */
  totalSize: number
  /** 该目录下最新修改时间（秒级时间戳）。 */
  latestModified: number
  /** 该目录下（含子目录）所有命中文件的路径列表，用于「仅删除匹配文件」。 */
  allMatchedFilePaths: string[]
  /** 如果检索结果本身包含该目录条目，则保留其原始元数据。 */
  selfItem: FinderItem | null
  subdirs: ResultTreeDirNode[]
  files: FinderItem[]
}

export type ResultTreeSummary = {
  roots: ResultTreeDirNode[]
  totalDirs: number
  totalFiles: number
  totalSize: number
}

type MutableDir = {
  path: string
  name: string
  subdirs: Map<string, MutableDir>
  files: FinderItem[]
  selfItem: FinderItem | null
}

const createMutableDir = (path: string, name: string): MutableDir => ({
  path,
  name,
  subdirs: new Map(),
  files: [],
  selfItem: null,
})

const ensureDirChain = (root: MutableDir, dirPath: string): MutableDir => {
  const normalized = normalizePath(dirPath)
  if (normalized === "/") return root
  const parts = normalized.split("/").filter(Boolean)
  let cursor = root
  let currentPath = ""
  for (const part of parts) {
    currentPath = `${currentPath}/${part}`
    let next = cursor.subdirs.get(part)
    if (!next) {
      next = createMutableDir(currentPath, part)
      cursor.subdirs.set(part, next)
    }
    cursor = next
  }
  return cursor
}

const compareDirs = (
  a: ResultTreeDirNode,
  b: ResultTreeDirNode,
  sortBy: ResultTreeSortBy
): number => {
  let diff = 0
  if (sortBy === "size") {
    diff = b.totalSize - a.totalSize
  } else if (sortBy === "count") {
    diff = b.matchedFileCount - a.matchedFileCount
  } else if (sortBy === "modified") {
    diff = b.latestModified - a.latestModified
  } else {
    diff = a.label.localeCompare(b.label, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  }
  if (diff !== 0) return diff
  return a.label.localeCompare(b.label, undefined, {
    numeric: true,
    sensitivity: "base",
  })
}

const compareFiles = (
  a: FinderItem,
  b: FinderItem,
  sortBy: ResultTreeSortBy
): number => {
  let diff = 0
  if (sortBy === "size" || sortBy === "count") {
    diff = b.size - a.size
  } else if (sortBy === "modified") {
    diff = b.modified - a.modified
  } else {
    diff = a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  }
  if (diff !== 0) return diff
  return a.name.localeCompare(b.name, undefined, {
    numeric: true,
    sensitivity: "base",
  })
}

const splitCompactLabel = (
  label: string
): { prefixLabel: string; leafName: string } => {
  const idx = label.lastIndexOf("/")
  if (idx <= 0) {
    return { prefixLabel: "", leafName: label }
  }
  return {
    prefixLabel: label.slice(0, idx + 1),
    leafName: label.slice(idx + 1),
  }
}

const finalizeDir = (
  dir: MutableDir,
  compactSingleChild: boolean,
  sortBy: ResultTreeSortBy
): ResultTreeDirNode => {
  const rawSubdirs = Array.from(dir.subdirs.values()).map((sub) =>
    finalizeDir(sub, compactSingleChild, sortBy)
  )

  // 当目录本身没有直接命中文件、不是检索直接命中的目录、且仅有一个子目录时，折叠成单段路径
  if (
    compactSingleChild &&
    dir.path !== "/" &&
    dir.files.length === 0 &&
    dir.selfItem === null &&
    rawSubdirs.length === 1
  ) {
    const only = rawSubdirs[0]
    const mergedLabel = `${dir.name}/${only.label}`
    const { prefixLabel, leafName } = splitCompactLabel(mergedLabel)
    return {
      ...only,
      label: mergedLabel,
      prefixLabel,
      leafName,
    }
  }

  const sortedSubdirs = rawSubdirs.sort((a, b) => compareDirs(a, b, sortBy))
  const sortedFiles = [...dir.files].sort((a, b) => compareFiles(a, b, sortBy))

  const allMatchedFilePaths: string[] = []
  let totalSize = 0
  let latestModified = dir.selfItem?.modified ?? 0

  for (const file of sortedFiles) {
    allMatchedFilePaths.push(file.path)
    totalSize += file.size
    if (file.modified > latestModified) latestModified = file.modified
  }
  for (const sub of sortedSubdirs) {
    for (const p of sub.allMatchedFilePaths) {
      allMatchedFilePaths.push(p)
    }
    totalSize += sub.totalSize
    if (sub.latestModified > latestModified) {
      latestModified = sub.latestModified
    }
  }

  const label = dir.path === "/" ? "/" : dir.name
  return {
    path: dir.path,
    label,
    leafName: basenameOf(dir.path),
    prefixLabel: "",
    matchedFileCount: allMatchedFilePaths.length,
    totalSize,
    latestModified,
    allMatchedFilePaths,
    selfItem: dir.selfItem,
    subdirs: sortedSubdirs,
    files: sortedFiles,
  }
}

/**
 * 将扁平的索引搜索/智能分类结果构建为剪枝后的目录树：
 * 仅保留包含命中条目的目录分支，支持折叠单子目录空链与按总大小/数量/名称/修改时间排序。
 */
export const buildResultTree = (
  items: readonly FinderItem[],
  options?: {
    compactSingleChild?: boolean
    sortBy?: ResultTreeSortBy
    filterText?: string
  }
): ResultTreeSummary => {
  const compactSingleChild = options?.compactSingleChild ?? true
  const sortBy = options?.sortBy ?? "size"
  const filter = options?.filterText?.trim().toLowerCase() ?? ""

  const filtered = filter
    ? items.filter((item) => item.path.toLowerCase().includes(filter))
    : items

  if (filtered.length === 0) {
    return { roots: [], totalDirs: 0, totalFiles: 0, totalSize: 0 }
  }

  const virtualRoot = createMutableDir("/", "/")
  for (const item of filtered) {
    const normalized = normalizePath(item.path)
    if (item.kind === "dir") {
      const node = ensureDirChain(virtualRoot, normalized)
      node.selfItem = item
    } else {
      const parent = ensureDirChain(virtualRoot, dirnameOf(normalized))
      parent.files.push(item)
    }
  }

  const rootNode = finalizeDir(virtualRoot, compactSingleChild, sortBy)
  const roots: ResultTreeDirNode[] =
    rootNode.files.length > 0 || rootNode.selfItem !== null
      ? [rootNode]
      : rootNode.subdirs

  // 统计包含文件或作为分支的目录节点数
  let totalDirs = 0
  const countDirs = (nodes: readonly ResultTreeDirNode[]): void => {
    for (const node of nodes) {
      totalDirs += 1
      countDirs(node.subdirs)
    }
  }
  countDirs(roots)

  return {
    roots,
    totalDirs,
    totalFiles: rootNode.matchedFileCount,
    totalSize: rootNode.totalSize,
  }
}

/** 收集树中所有目录路径（用于一键全部展开）。 */
export const collectAllDirPaths = (
  roots: readonly ResultTreeDirNode[]
): string[] => {
  const result: string[] = []
  const visit = (nodes: readonly ResultTreeDirNode[]): void => {
    for (const node of nodes) {
      result.push(node.path)
      visit(node.subdirs)
    }
  }
  visit(roots)
  return result
}

/** 按目录树顺序展平全部文件，供 Quick Look 上一项/下一项顺滑切换。 */
export const collectAllFilesInTreeOrder = (
  roots: readonly ResultTreeDirNode[]
): FinderItem[] => {
  const result: FinderItem[] = []
  const visit = (nodes: readonly ResultTreeDirNode[]): void => {
    for (const node of nodes) {
      for (const file of node.files) {
        result.push(file)
      }
      visit(node.subdirs)
    }
  }
  visit(roots)
  return result
}

/** 将树目录节点转成 FinderItem，以便在右侧检验器与弹窗中复用。 */
export const dirNodeToFinderItem = (node: ResultTreeDirNode): FinderItem => {
  if (node.selfItem) return node.selfItem
  return {
    path: node.path,
    name: node.leafName,
    kind: "dir",
    size: node.totalSize,
    allocatedSize: null,
    modified: node.latestModified,
    hidden: node.leafName.startsWith("."),
    folded: false,
    fileCount: node.matchedFileCount,
    dirCount: node.subdirs.length,
    indexed: true,
  }
}
