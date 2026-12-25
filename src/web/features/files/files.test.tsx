// @vitest-environment jsdom

import { TooltipProvider } from "@freewind-ui/primitives/tooltip"
import type {
  FileEntry,
  FsIndexBrowseNode,
  ManagedDiskVolume,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  buildBreadcrumbs,
  getFileCategory,
  getLocationTitle,
  getPreviewKind,
  getSmartFolderMeta,
  groupFinderItemsByDirectory,
  isSameLocation,
  mergeDirectoryItems,
  sortFinderItems,
  summarizeFinderItems,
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
const mockFetchDisksOverview = vi.fn()
const mockRunDiskAction = vi.fn()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchDirectory: (...args: unknown[]) => mockFetchDirectory(...args),
    browseFsIndex: (...args: unknown[]) => mockBrowseFsIndex(...args),
    searchFsIndex: (...args: unknown[]) => mockSearchFsIndex(...args),
    fetchFsIndexStatus: (...args: unknown[]) => mockFetchFsIndexStatus(...args),
    deleteEntries: (...args: unknown[]) => mockDeleteEntries(...args),
    fetchDisksOverview: (...args: unknown[]) => mockFetchDisksOverview(...args),
    runDiskAction: (...args: unknown[]) => mockRunDiskAction(...args),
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

const GB = 1024 ** 3

const makeVolume = (
  overrides: Partial<ManagedDiskVolume> & Pick<ManagedDiskVolume, "id" | "name">
): ManagedDiskVolume => ({
  device: `/dev/${overrides.id}`,
  mountPoint: "/",
  fileSystem: "apfs",
  totalBytes: 500 * GB,
  usedBytes: 380 * GB,
  availableBytes: 120 * GB,
  capacityPercent: 76,
  removable: false,
  internal: true,
  canMount: false,
  canUnmount: false,
  canEject: false,
  ...overrides,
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

  it("buildBreadcrumbs 正确拆分路径链", () => {
    expect(buildBreadcrumbs("/Users/peng/workspace")).toEqual([
      { name: "Macintosh HD", path: "/" },
      { name: "Users", path: "/Users" },
      { name: "peng", path: "/Users/peng" },
      { name: "workspace", path: "/Users/peng/workspace" },
    ])
  })

  it("视频智能分类不设条数上限并包含常见视频格式", () => {
    const meta = getSmartFolderMeta("videos")
    const q = meta.buildQuery({ showHidden: true })
    expect(q.limit).toBe(0)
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

  it("groupFinderItemsByDirectory 与 summarizeFinderItems 正确统计目录数、文件数与总大小", () => {
    const items: FinderItem[] = [
      { ...makeFile("/Users/tester/sub", 500), kind: "dir", name: "sub" },
      makeFile("/Users/tester/sub/b.mp4", 100),
      makeFile("/Users/tester/a.txt", 50),
      makeFile("/Users/tester/sub/nested/c.mp4", 200),
    ]
    expect(summarizeFinderItems(items)).toEqual({
      totalCount: 4,
      dirCount: 1,
      fileCount: 3,
      fileTotalSize: 350,
    })

    const groups = groupFinderItemsByDirectory(items, "/Users/tester")
    expect(
      groups.map((g) => ({
        title: g.title,
        dirCount: g.dirCount,
        fileCount: g.fileCount,
        totalSize: g.totalSize,
      }))
    ).toEqual([
      { title: "当前目录", dirCount: 1, fileCount: 1, totalSize: 50 },
      { title: "sub", dirCount: 0, fileCount: 1, totalSize: 100 },
      { title: "sub/nested", dirCount: 0, fileCount: 1, totalSize: 200 },
    ])
  })

  it("磁盘视图的位置标题与位置同一性判断", () => {
    expect(getLocationTitle({ type: "disks" })).toBe("磁盘与卷")
    expect(isSameLocation({ type: "disks" }, { type: "disks" })).toBe(true)
    expect(
      isSameLocation({ type: "disks" }, { type: "directory", path: "/" })
    ).toBe(false)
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
      tabs: [
        {
          id: "test-tab",
          location: { type: "directory", path: "/" },
          history: [{ type: "directory", path: "/" }],
          historyIndex: 0,
        },
      ],
      activeTabId: "test-tab",
      viewMode: "list",
      treeSortBy: "size",
      treeCompact: true,
      includeSubdirs: false,
      groupByDirectory: false,
      showHidden: false,
      showInspector: true,
      sidebarOpen: true,
      initializedRoot: false,
      favorites: [],
      clipboard: null,
      search: {
        query: "",
        scope: "global",
        mode: "fuzzy",
        kind: "all",
        ext: "",
        minSizeMb: 0,
      },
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
      totalSize: 1024 * 1024,
      totalAllocatedSize: 1024 * 1024,
      indexSizeBytes: 2048,
      incrementalCapable: true,
      incrementalReason: null,
      skippedCount: 0,
      skippedPaths: [],
      freshness: "fresh",
      stale: false,
      staleReason: null,
      updating: false,
      ageMs: 1000,
      configRoots: ["/"],
      configRootsChanged: false,
      cursorEventId: 100,
      currentEventId: 100,
      eventLag: 0,
      watchInstalled: true,
      watchRunning: true,
      watchPid: 1234,
      syncProgress: null,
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
    mockFetchDisksOverview.mockResolvedValue({
      platform: "darwin",
      sampledAt: 1700000000,
      note: null,
      volumes: [
        makeVolume({ id: "/", name: "Macintosh HD" }),
        makeVolume({
          id: "/Volumes/Data",
          name: "Data",
          mountPoint: "/Volumes/Data",
          fileSystem: "exfat",
          totalBytes: 200 * GB,
          usedBytes: 80 * GB,
          availableBytes: 120 * GB,
          capacityPercent: 40,
          removable: true,
          internal: false,
          canUnmount: true,
          canEject: true,
        }),
        makeVolume({
          id: "disk3",
          name: "USB Drive",
          mountPoint: null,
          totalBytes: 64 * GB,
          usedBytes: null,
          availableBytes: null,
          capacityPercent: null,
          removable: true,
          internal: false,
          canMount: true,
        }),
      ],
      devices: [
        {
          id: "dev-1",
          device: "/dev/disk1",
          name: "APPLE SSD",
          model: "AP1024",
          serial: null,
          sizeBytes: 500 * GB,
          type: "disk",
          fileSystem: null,
          label: null,
          mountPoints: ["/"],
          removable: false,
          internal: true,
        },
      ],
    })
    mockRunDiskAction.mockResolvedValue({ message: "操作完成" })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  const renderPage = (props: { onOpenCleanup?: () => void } = {}) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    return render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <FilesPage {...props} />
        </TooltipProvider>
      </QueryClientProvider>
    )
  }

  it("统一提供列表/相册/树形三种展示模式，支持含子目录、按目录分组以及视频分类操作", async () => {
    renderPage()

    expect(await screen.findByText("Projects")).toBeTruthy()
    expect(screen.getByText("notes.md")).toBeTruthy()
    expect(screen.getByText("120 项")).toBeTruthy()
    expect(screen.queryByText("fs-index 聚合加速")).toBeNull()
    expect(screen.queryByText("更新本目录索引")).toBeNull()

    // 展示模式只保留 列表 / 相册 / 树形 3 种，不再有画廊与分栏
    expect(screen.getByRole("button", { name: "列表视图" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "相册视图" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "树形视图" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "画廊视图" })).toBeNull()
    expect(screen.queryByRole("button", { name: "分栏视图" })).toBeNull()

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

    // 验证「含子目录」与「按目录分组」控制开关
    fireEvent.click(screen.getByRole("switch", { name: "含子目录" }))
    expect(await screen.findByText(/含全部子目录与子文件/)).toBeTruthy()
    expect(await screen.findByText("demo-1.mp4")).toBeTruthy()

    fireEvent.click(screen.getByRole("switch", { name: "按目录分组" }))
    expect(await screen.findByText("Movies")).toBeTruthy()

    // 切换到相册视图，仍保留按目录分组
    fireEvent.click(screen.getByRole("button", { name: "相册视图" }))
    expect(await screen.findByText("Movies")).toBeTruthy()
    expect(screen.getByText("demo-1.mp4")).toBeTruthy()

    // 切回列表并关闭含子目录与分组
    fireEvent.click(screen.getByRole("button", { name: "列表视图" }))
    fireEvent.click(screen.getByRole("switch", { name: "按目录分组" }))
    fireEvent.click(screen.getByRole("switch", { name: "含子目录" }))

    // 切换到智能分类「视频」，默认列表直接展示所有视频文件，不再被折叠在目录树里
    fireEvent.click(screen.getByText("视频"))
    expect(await screen.findByText("demo-1.mp4")).toBeTruthy()
    expect(screen.getByText("demo-2.mov")).toBeTruthy()
    expect(mockSearchFsIndex).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 0 })
    )

    // 在视频智能分类下开启「按目录分组」可按目录分块展示
    fireEvent.click(screen.getByRole("switch", { name: "按目录分组" }))
    expect(await screen.findByText("/Users/tester/Movies")).toBeTruthy()

    // 切换到「树形视图」，验证树形展示与回收/永久删除
    fireEvent.click(screen.getByRole("button", { name: "树形视图" }))
    expect(await screen.findByText("Movies")).toBeTruthy()
    expect(screen.getByText("demo-1.mp4")).toBeTruthy()
    expect(screen.getByText("demo-2.mov")).toBeTruthy()

    // 通过「...」菜单回收单个视频：直接执行回收（permanent=false）并从树中即时隐藏
    const user = userEvent.setup()
    await user.click(screen.getByLabelText("文件 demo-1.mp4 操作菜单"))
    await user.click(await screen.findByRole("menuitem", { name: "回收" }))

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
    await user.click(screen.getByLabelText("文件 demo-2.mov 操作菜单"))
    await user.click(await screen.findByRole("menuitem", { name: "删除" }))
    await user.click(
      await screen.findByRole("button", { name: "确认永久删除此文件" })
    )

    await waitFor(() => {
      expect(mockDeleteEntries).toHaveBeenCalledWith(
        expect.any(String),
        ["/Users/tester/Movies/demo-2.mov"],
        { permanent: true }
      )
    })
  })

  it("开启「含子目录」时若预计递归数量 >= 1000，先弹出确认 AlertDialog 再执行", async () => {
    useFilesLocalStore
      .getState()
      .navigate({ type: "directory", path: "/Users/tester" })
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
          hidden: false,
          fileCount: 1200,
          dirCount: 80,
        },
      ],
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <FilesPage />
      </QueryClientProvider>
    )

    expect(await screen.findByText("Projects")).toBeTruthy()
    mockSearchFsIndex.mockClear()

    // 预计 1200 + 80 + 2 = 1282 >= 1000，点击开关后应弹出确认框，不立即发递归查询
    fireEvent.click(screen.getByRole("switch", { name: "含子目录" }))
    const expandAllButton = await screen.findByRole("button", {
      name: "确认展开全部",
    })
    expect(screen.getByText("确认展开全部？")).toBeTruthy()
    expect(mockSearchFsIndex).not.toHaveBeenCalled()

    // 点「确认展开全部」后才发起递归查询
    fireEvent.click(expandAllButton)
    await waitFor(() => {
      expect(mockSearchFsIndex).toHaveBeenCalledWith(
        expect.objectContaining({
          roots: ["/Users/tester"],
          limit: 0,
        })
      )
    })
  })

  it("侧栏磁盘与卷分区展示卷与容量，根目录入口不重复", async () => {
    renderPage()
    expect(await screen.findByText("Projects")).toBeTruthy()

    expect(await screen.findByText("Data")).toBeTruthy()
    expect(screen.getByText("可用 120 GB / 200 GB")).toBeTruthy()
    expect(screen.getByText("USB Drive")).toBeTruthy()
    expect(screen.getByText("未挂载")).toBeTruthy()

    // 磁盘区已列出挂载于 / 的真实卷，个人收藏不再重复渲染 Macintosh HD
    expect(screen.getAllByRole("group", { name: "Macintosh HD" })).toHaveLength(
      1
    )
  })

  it("点击已挂载卷直接导航到挂载点目录", async () => {
    renderPage()
    await screen.findByText("Data")

    fireEvent.click(screen.getByRole("button", { name: "Data" }))

    await waitFor(() => {
      expect(mockFetchDirectory).toHaveBeenCalledWith(
        "/Volumes/Data",
        undefined
      )
    })
  })

  it("点击卷卡片下方的容量文字或未挂载文字也能切换", async () => {
    renderPage()
    await screen.findByText("Data")

    fireEvent.click(screen.getByText("可用 120 GB / 200 GB"))

    await waitFor(() => {
      expect(mockFetchDirectory).toHaveBeenCalledWith(
        "/Volumes/Data",
        undefined
      )
    })

    fireEvent.click(screen.getByText("未挂载"))
    expect(await screen.findByRole("button", { name: "磁盘与卷" })).toBeTruthy()
  })

  it("点击管理磁盘与卷进入磁盘视图，块设备完整且可点浏览回到目录", async () => {
    renderPage()
    expect(await screen.findByText("Projects")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "管理磁盘与卷" }))

    expect(await screen.findByRole("button", { name: "磁盘与卷" })).toBeTruthy()
    expect(screen.getByText("块设备")).toBeTruthy()
    expect(screen.getByText("/dev/disk1")).toBeTruthy()
    // 磁盘视图隐藏仅适用于文件列表的控件
    expect(screen.queryByRole("button", { name: "列表视图" })).toBeNull()
    expect(screen.queryByRole("switch", { name: "按目录分组" })).toBeNull()
    expect(
      screen.queryByRole("button", { name: "将当前目录添加到个人收藏" })
    ).toBeNull()

    // 从卷卡片点「浏览」直接回到挂载目录
    fireEvent.click(await screen.findByRole("button", { name: "浏览 Data" }))
    await waitFor(() => {
      expect(mockFetchDirectory).toHaveBeenCalledWith(
        "/Volumes/Data",
        undefined
      )
    })

    // 磁盘卡片的二次确认气泡也写明具体卷名，取消不执行动作
    fireEvent.click(screen.getByRole("button", { name: "管理磁盘与卷" }))
    fireEvent.click(await screen.findByRole("button", { name: "卸载" }))
    expect(await screen.findByText("卸载「Data」？")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "取消" }))
    expect(mockRunDiskAction).not.toHaveBeenCalled()
  })

  it("卸载/推出/挂载先弹二次确认，确认后才调用 runDiskAction", async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText("Data")

    await user.click(screen.getByRole("button", { name: "卸载 Data" }))
    expect(mockRunDiskAction).not.toHaveBeenCalled()

    // 气泡改成带卷名的问句 + 双按钮，且不再出现误导性的勾号图标
    expect(await screen.findByText("卸载「Data」？")).toBeTruthy()
    expect(
      document.querySelector('[data-slot="confirm-menu-content"] svg')
    ).toBeNull()
    await user.click(screen.getByRole("button", { name: "取消" }))
    await waitFor(() => {
      expect(screen.queryByText("卸载「Data」？")).toBeNull()
    })
    expect(mockRunDiskAction).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: "卸载 Data" }))
    await user.click(await screen.findByRole("button", { name: "确认卸载" }))
    await waitFor(() => {
      expect(mockRunDiskAction).toHaveBeenCalledWith(
        { action: "unmount", id: "/Volumes/Data" },
        expect.anything()
      )
    })

    mockRunDiskAction.mockClear()
    await user.click(screen.getByRole("button", { name: "推出 Data" }))
    expect(mockRunDiskAction).not.toHaveBeenCalled()
    expect(await screen.findByText("推出「Data」？")).toBeTruthy()
    await user.click(await screen.findByRole("button", { name: "确认推出" }))
    await waitFor(() => {
      expect(mockRunDiskAction).toHaveBeenCalledWith(
        { action: "eject", id: "/Volumes/Data" },
        expect.anything()
      )
    })

    mockRunDiskAction.mockClear()
    await user.click(screen.getByRole("button", { name: "挂载 USB Drive" }))
    expect(mockRunDiskAction).not.toHaveBeenCalled()
    expect(await screen.findByText("挂载「USB Drive」？")).toBeTruthy()
    await user.click(await screen.findByRole("button", { name: "确认挂载" }))
    await waitFor(() => {
      expect(mockRunDiskAction).toHaveBeenCalledWith(
        { action: "mount", id: "disk3" },
        expect.anything()
      )
    })
  })

  it("浏览目录时底部状态栏显示所属卷可用空间，点击跳到磁盘视图", async () => {
    renderPage()
    expect(await screen.findByText("Projects")).toBeTruthy()

    const usage = await screen.findByRole("button", {
      name: "Macintosh HD · 可用 120 GB / 500 GB",
    })
    fireEvent.click(usage)

    expect(await screen.findByRole("button", { name: "磁盘与卷" })).toBeTruthy()
    expect(screen.getByText("块设备")).toBeTruthy()
  })

  it("磁盘视图的「空间清理」按钮触发 onOpenCleanup", async () => {
    const onOpenCleanup = vi.fn()
    useFilesLocalStore.getState().navigate({ type: "disks" })
    renderPage({ onOpenCleanup })

    fireEvent.click(await screen.findByRole("button", { name: "空间清理" }))
    expect(onOpenCleanup).toHaveBeenCalled()
  })

  it("固定显示用户目录、分屏仅保留当前主机，且空目录仍显示 ..（上一级）", async () => {
    mockFetchDirectory.mockResolvedValue({
      path: "/Users/tester/Empty",
      entries: [],
    })
    mockBrowseFsIndex.mockResolvedValue({
      path: "/Users/tester/Empty",
      query: "",
      mode: "browse",
      indexedAt: null,
      totalCount: 0,
      truncated: false,
      items: [],
    })
    useFilesLocalStore
      .getState()
      .navigate({ type: "directory", path: "/Users/tester/Empty" })

    renderPage()

    // 1. 固定显示用户目录（标题 + 唯一入口）
    expect(await screen.findByText("用户目录")).toBeTruthy()
    expect(screen.getAllByRole("button", { name: "tester" })).toHaveLength(1)

    // 2. 空目录仍然显示 ..（上一级）
    expect(await screen.findByText("此文件夹为空")).toBeTruthy()
    expect(screen.getByText("..（上一级）")).toBeTruthy()

    // 3. 分屏直接打开当前主机窗格，不出现主机选择器下拉框
    const splitBtn = screen.getByRole("button", { name: "添加分屏窗格" })
    fireEvent.click(splitBtn)
    expect(
      await screen.findByRole("button", { name: "关闭分屏窗格" })
    ).toBeTruthy()
    expect(screen.queryByLabelText("选择窗格主机")).toBeNull()
  })
})
