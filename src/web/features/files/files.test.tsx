// @vitest-environment jsdom
import type { FileEntry, FsIndexBrowseNode } from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { TooltipProvider } from "@web/components/ui/tooltip"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  buildBreadcrumbs,
  buildColumnDirs,
  getFileCategory,
  getPreviewKind,
  getSmartFolderMeta,
  groupFinderItemsByDirectory,
  mergeDirectoryItems,
  sortFinderItems,
} from "./domain"
import { FilesPage } from "./FilesPage"
import { buildResultTree, collectAllFilesInTreeOrder } from "./resultTree"
import { useFilesLocalStore } from "./store"
import type { FinderItem } from "./types"

const mockFetchDirectory = vi.fn()
const mockBrowseFsIndex = vi.fn()
const mockSearchFsIndex = vi.fn()
const mockFetchFsIndexStatus = vi.fn()
const mockDeleteEntries = vi.fn()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchDirectory: (...args: unknown[]) => mockFetchDirectory(...args),
    browseFsIndex: (...args: unknown[]) => mockBrowseFsIndex(...args),
    searchFsIndex: (...args: unknown[]) => mockSearchFsIndex(...args),
    fetchFsIndexStatus: (...args: unknown[]) => mockFetchFsIndexStatus(...args),
    deleteEntries: (...args: unknown[]) => mockDeleteEntries(...args),
  }
})

const makeFile = (
  path: string,
  size: number,
  modified = 1700000000
): FinderItem => ({
  path,
  name: path.split("/").pop() ?? path,
  kind: "file",
  size,
  allocatedSize: size,
  modified,
  hidden: false,
  folded: false,
  fileCount: null,
  dirCount: null,
  indexed: true,
})

describe("files domain & resultTree", () => {
  it("mergeDirectoryItems 融合实时目录条目与 fs-index 目录聚合大小", () => {
    const live: FileEntry[] = [
      {
        name: "src",
        path: "/Users/dev/app/src",
        kind: "dir",
        size: 0,
        modified: 1700000100,
      },
      {
        name: "new-file.ts",
        path: "/Users/dev/app/new-file.ts",
        kind: "file",
        size: 256,
        modified: 1700000200,
      },
    ]
    const indexed: FsIndexBrowseNode[] = [
      {
        name: "src",
        path: "/Users/dev/app/src",
        kind: "dir",
        size: 1048576,
        allocatedSize: 1060000,
        mtime: 1700000000,
        folded: false,
        hidden: false,
        fileCount: 42,
        dirCount: 5,
      },
    ]

    const merged = mergeDirectoryItems(live, indexed)
    expect(merged).toHaveLength(2)
    expect(merged[0]).toMatchObject({
      name: "src",
      size: 1048576,
      allocatedSize: 1060000,
      fileCount: 42,
      dirCount: 5,
      indexed: true,
    })
    expect(merged[1]).toMatchObject({
      name: "new-file.ts",
      size: 256,
      indexed: false,
    })
  })

  it("sortFinderItems 支持文件夹置顶与按大小降序排序", () => {
    const items = mergeDirectoryItems(
      [
        { name: "b.txt", path: "/b.txt", kind: "file", size: 500, modified: 1 },
        { name: "a.txt", path: "/a.txt", kind: "file", size: 100, modified: 2 },
        { name: "docs", path: "/docs", kind: "dir", size: 0, modified: 3 },
      ],
      null
    )

    const sorted = sortFinderItems(items, "size", "desc", true)
    expect(sorted.map((i) => i.name)).toEqual(["docs", "b.txt", "a.txt"])
  })

  it("buildBreadcrumbs 与 buildColumnDirs 正确拆分路径链", () => {
    expect(buildBreadcrumbs("/Users/peng/workspace")).toEqual([
      { name: "Macintosh HD", path: "/" },
      { name: "Users", path: "/Users" },
      { name: "peng", path: "/Users/peng" },
      { name: "workspace", path: "/Users/peng/workspace" },
    ])

    expect(
      buildColumnDirs("/Users/peng", "/Users/peng/workspace/app", true)
    ).toEqual([
      "/Users/peng",
      "/Users/peng/workspace",
      "/Users/peng/workspace/app",
    ])
    expect(
      buildColumnDirs("/Users/peng", "/Users/peng/workspace/readme.md", false)
    ).toEqual(["/Users/peng", "/Users/peng/workspace"])
  })

  it("视频智能分类使用高上限 10000 并包含常见视频格式", () => {
    const meta = getSmartFolderMeta("videos")
    const q = meta.buildQuery({ showHidden: true })
    expect(q.limit).toBe(10000)
    expect(q.noHidden).toBe(false)
    expect(q.ext).toContain("mp4")
    expect(q.ext).toContain("wmv")
    expect(q.ext).toContain("rmvb")
  })

  it("getFileCategory 与 getPreviewKind 识别常见类型", () => {
    expect(getFileCategory({ name: "photo.webp", kind: "file" })).toBe("image")
    expect(getPreviewKind({ name: "photo.webp", kind: "file" })).toBe("image")
    expect(getPreviewKind({ name: "movie.mp4", kind: "file" })).toBe("video")
    expect(getFileCategory({ name: "clip.rmvb", kind: "file" })).toBe("video")
    expect(getPreviewKind({ name: "doc.pdf", kind: "file" })).toBe("pdf")
    expect(getPreviewKind({ name: "main.tsx", kind: "file" })).toBe("text")
    expect(getFileCategory({ name: "Safari.app", kind: "dir" })).toBe("app")
  })

  it("groupFinderItemsByDirectory 按相对目录聚合条目并自然排序", () => {
    const items = [
      makeFile("/Users/tester/sub/b.mp4", 100),
      makeFile("/Users/tester/a.txt", 50),
      makeFile("/Users/tester/sub/nested/c.mp4", 200),
    ]
    const groups = groupFinderItemsByDirectory(items, "/Users/tester")
    expect(
      groups.map((g) => ({ title: g.title, count: g.items.length }))
    ).toEqual([
      { title: "当前目录", count: 1 },
      { title: "sub", count: 1 },
      { title: "sub/nested", count: 1 },
    ])
  })

  it("buildResultTree 正确构建剪枝目录树、折叠单子链并按总大小排序", () => {
    const items = [
      makeFile("/Users/tester/Movies/trip/a.mp4", 100),
      makeFile("/Users/tester/Movies/trip/b.mp4", 400),
      makeFile("/Users/tester/Downloads/clips/c.mkv", 200),
    ]

    const tree = buildResultTree(items, {
      compactSingleChild: true,
      sortBy: "size",
    })

    expect(tree.totalFiles).toBe(3)
    expect(tree.totalSize).toBe(700)
    expect(tree.roots).toHaveLength(1)
    expect(tree.roots[0].path).toBe("/Users/tester")
    expect(tree.roots[0].label).toBe("Users/tester")
    expect(tree.roots[0].subdirs.map((d) => d.path)).toEqual([
      "/Users/tester/Movies/trip",
      "/Users/tester/Downloads/clips",
    ])
    expect(tree.roots[0].subdirs[0].allMatchedFilePaths).toEqual([
      "/Users/tester/Movies/trip/b.mp4",
      "/Users/tester/Movies/trip/a.mp4",
    ])

    const ordered = collectAllFilesInTreeOrder(tree.roots)
    expect(ordered.map((f) => f.name)).toEqual(["b.mp4", "a.mp4", "c.mkv"])
  })

  it("buildResultTree 支持关闭路径压缩与按关键词过滤", () => {
    const items = [
      makeFile("/Users/tester/Movies/a.mp4", 100),
      makeFile("/Users/tester/Downloads/b.mp4", 200),
    ]

    const uncompressed = buildResultTree(items, {
      compactSingleChild: false,
      sortBy: "name",
    })
    expect(uncompressed.roots[0].label).toBe("Users")

    const filtered = buildResultTree(items, {
      compactSingleChild: true,
      filterText: "movies",
    })
    expect(filtered.totalFiles).toBe(1)
    expect(filtered.roots[0].path).toBe("/Users/tester/Movies")
  })
})

describe("FilesPage", () => {
  beforeEach(() => {
    window.localStorage.clear()
    useFilesLocalStore.setState({
      viewMode: "list",
      resultViewMode: "tree",
      treeSortBy: "size",
      treeCompact: true,
      showHidden: false,
      showInspector: true,
      sidebarOpen: true,
      initializedRoot: false,
      favorites: [],
      clipboard: null,
    })

    Element.prototype.getAnimations = () => []
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("min-width"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })

    mockFetchDirectory.mockResolvedValue({
      path: "/Users/tester",
      entries: [
        {
          name: "Projects",
          path: "/Users/tester/Projects",
          kind: "dir",
          size: 0,
          modified: 1700000100,
        },
        {
          name: "notes.md",
          path: "/Users/tester/notes.md",
          kind: "file",
          size: 1024,
          modified: 1700000200,
        },
      ],
    })
    mockBrowseFsIndex.mockResolvedValue({
      path: "/Users/tester",
      query: "",
      mode: "browse",
      indexedAt: 1700000300,
      totalCount: 2,
      truncated: false,
      items: [
        {
          name: "Projects",
          path: "/Users/tester/Projects",
          kind: "dir",
          size: 5242880,
          allocatedSize: 5300000,
          mtime: 1700000100,
          folded: false,
          hidden: false,
          fileCount: 120,
          dirCount: 8,
        },
      ],
    })
    mockFetchFsIndexStatus.mockResolvedValue({
      ready: true,
      dataDir: "/Users/tester/.freewind-fs-index",
      indexPath: "/Users/tester/.freewind-fs-index/index.fsidx",
      configPath: "/Users/tester/.freewind-fs-index/config.toml",
      platform: "macos",
      builtAt: 1700000000,
      updatedAt: 1700000300,
      roots: ["/"],
      dirCount: 100,
      fileCount: 500,
      foldedCount: 2,
      totalSize: 1024 * 1024,
      totalAllocatedSize: 1024 * 1024,
      indexSizeBytes: 2048,
      incrementalCapable: true,
      incrementalReason: null,
      skippedCount: 0,
      skippedPaths: [],
    })
    mockSearchFsIndex.mockResolvedValue({
      roots: ["/"],
      keyword: null,
      items: [
        {
          name: "demo-1.mp4",
          path: "/Users/tester/Movies/demo-1.mp4",
          kind: "file",
          size: 250 * 1024 * 1024,
          allocatedSize: 250 * 1024 * 1024,
          mtime: 1700000500,
          folded: false,
          hidden: false,
          score: 1,
        },
        {
          name: "demo-2.mov",
          path: "/Users/tester/Movies/demo-2.mov",
          kind: "file",
          size: 100 * 1024 * 1024,
          allocatedSize: 100 * 1024 * 1024,
          mtime: 1700000400,
          folded: false,
          hidden: false,
          score: 1,
        },
      ],
      totalMatches: 2,
      limit: 10000,
      truncated: false,
      indexedAt: 1700000300,
      elapsedMs: 12,
    })
    mockDeleteEntries.mockResolvedValue({
      kind: "completed",
      status: 200,
      body: {
        completed: ["/Users/tester/Movies/demo-1.mp4"],
        failed: [],
        partial: [],
      },
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  const renderPage = () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    return render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <FilesPage />
        </TooltipProvider>
      </QueryClientProvider>
    )
  }

  it("渲染目录内容、切换到视频智能分类以目录树展示并支持预览与删除", async () => {
    renderPage()

    expect(await screen.findByText("Projects")).toBeTruthy()
    expect(screen.getByText("notes.md")).toBeTruthy()
    expect(screen.getByText("120 项")).toBeTruthy()
    expect(screen.queryByText("fs-index 聚合加速")).toBeNull()
    expect(screen.queryByText("更新本目录索引")).toBeNull()

    // 验证「向上」按钮与「..（上一级）」行均可见，且可将当前目录添加到个人收藏
    expect(screen.getByRole("button", { name: "向上" })).toBeTruthy()
    expect(screen.getByText("..（上一级）")).toBeTruthy()
    const favBtn = screen.getByRole("button", {
      name: "将当前目录添加到个人收藏",
    })
    fireEvent.click(favBtn)
    expect(
      await screen.findByRole("button", { name: "移出个人收藏" })
    ).toBeTruthy()

    // 验证「平铺」与「按目录分组」开关
    fireEvent.click(screen.getByRole("switch", { name: "平铺" }))
    expect(await screen.findByText(/目录平铺/)).toBeTruthy()
    expect(await screen.findByText("demo-1.mp4")).toBeTruthy()

    fireEvent.click(screen.getByRole("switch", { name: "按目录分组" }))
    expect(await screen.findByText("Movies")).toBeTruthy()

    // 关闭平铺与分组以便继续后续智能分类测试
    fireEvent.click(screen.getByRole("switch", { name: "按目录分组" }))
    fireEvent.click(screen.getByRole("switch", { name: "平铺" }))

    // 切换到智能分类「视频」，默认以结果目录树展示
    fireEvent.click(screen.getByText("视频"))
    expect(await screen.findByText("Movies")).toBeTruthy()
    expect(screen.getByText("demo-1.mp4")).toBeTruthy()
    expect(screen.getByText("demo-2.mov")).toBeTruthy()
    expect(mockSearchFsIndex).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 10000 })
    )

    // 通过「...」菜单回收单个视频：弹出 AlertDialog 确认后执行回收（permanent=false）并从树中即时隐藏
    fireEvent.click(screen.getByLabelText("文件 demo-1.mp4 操作菜单"))
    fireEvent.click(await screen.findByText("回收"))
    expect(await screen.findByText("回收文件「demo-1.mp4」？")).toBeTruthy()
    fireEvent.click(screen.getByText("回收此文件"))

    await waitFor(() => {
      expect(mockDeleteEntries).toHaveBeenCalledWith(
        expect.any(String),
        ["/Users/tester/Movies/demo-1.mp4"],
        { permanent: false }
      )
    })
    await waitFor(() => {
      expect(screen.queryByText("demo-1.mp4")).toBeNull()
    })
    expect(screen.getByText("demo-2.mov")).toBeTruthy()

    // 同一菜单也提供真实「删除」入口（permanent=true）
    mockDeleteEntries.mockResolvedValueOnce({
      kind: "completed",
      status: 200,
      body: {
        completed: ["/Users/tester/Movies/demo-2.mov"],
        failed: [],
        partial: [],
      },
    })
    fireEvent.click(screen.getByLabelText("文件 demo-2.mov 操作菜单"))
    fireEvent.click(await screen.findByText("删除"))
    expect(await screen.findByText("永久删除文件「demo-2.mov」？")).toBeTruthy()
    fireEvent.click(screen.getByText("永久删除此文件"))

    await waitFor(() => {
      expect(mockDeleteEntries).toHaveBeenCalledWith(
        expect.any(String),
        ["/Users/tester/Movies/demo-2.mov"],
        { permanent: true }
      )
    })
  })
})
