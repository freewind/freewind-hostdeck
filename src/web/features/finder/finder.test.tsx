// @vitest-environment jsdom
import type { FileEntry, FsIndexBrowseNode } from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { TooltipProvider } from "@web/components/ui/tooltip"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  buildBreadcrumbs,
  buildColumnDirs,
  getFileCategory,
  getPreviewKind,
  mergeDirectoryItems,
  sortFinderItems,
} from "./domain"
import { FinderPage } from "./FinderPage"
import { useFinderStore } from "./store"

const mockFetchDirectory = vi.fn()
const mockBrowseFsIndex = vi.fn()
const mockSearchFsIndex = vi.fn()
const mockFetchFsIndexStatus = vi.fn()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchDirectory: (...args: unknown[]) => mockFetchDirectory(...args),
    browseFsIndex: (...args: unknown[]) => mockBrowseFsIndex(...args),
    searchFsIndex: (...args: unknown[]) => mockSearchFsIndex(...args),
    fetchFsIndexStatus: (...args: unknown[]) => mockFetchFsIndexStatus(...args),
  }
})

describe("finder domain", () => {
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

  it("getFileCategory 与 getPreviewKind 识别常见类型", () => {
    expect(getFileCategory({ name: "photo.webp", kind: "file" })).toBe("image")
    expect(getPreviewKind({ name: "photo.webp", kind: "file" })).toBe("image")
    expect(getPreviewKind({ name: "movie.mp4", kind: "file" })).toBe("video")
    expect(getPreviewKind({ name: "doc.pdf", kind: "file" })).toBe("pdf")
    expect(getPreviewKind({ name: "main.tsx", kind: "file" })).toBe("text")
    expect(getFileCategory({ name: "Safari.app", kind: "dir" })).toBe("app")
  })
})

describe("FinderPage", () => {
  beforeEach(() => {
    window.localStorage.clear()
    useFinderStore.setState({
      viewMode: "list",
      showHidden: false,
      showInspector: true,
      sidebarOpen: true,
      initializedRoot: false,
      favorites: [],
      tagsByPath: {},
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
          name: "big-video.mp4",
          path: "/Users/tester/Movies/big-video.mp4",
          kind: "file",
          size: 250 * 1024 * 1024,
          allocatedSize: 250 * 1024 * 1024,
          mtime: 1700000500,
          folded: false,
          hidden: false,
          score: 1,
        },
      ],
      totalMatches: 1,
      limit: 200,
      truncated: false,
      indexedAt: 1700000300,
      elapsedMs: 12,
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
          <FinderPage />
        </TooltipProvider>
      </QueryClientProvider>
    )
  }

  it("渲染目录内容、展示 fs-index 聚合大小并支持智能文件夹与视图切换", async () => {
    renderPage()

    expect(await screen.findByText("Projects")).toBeTruthy()
    expect(screen.getByText("notes.md")).toBeTruthy()
    expect(screen.getByText("120 项")).toBeTruthy()
    expect(screen.getByText("fs-index 聚合加速")).toBeTruthy()

    // 切换到图标视图
    fireEvent.click(screen.getByLabelText("图标视图"))
    expect(screen.getByText("图标大小")).toBeTruthy()

    // 切换到智能文件夹「超大文件」
    fireEvent.click(screen.getByText("超大文件"))
    expect(await screen.findByText("big-video.mp4")).toBeTruthy()
    expect(mockSearchFsIndex).toHaveBeenCalled()
  })
})
