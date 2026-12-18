// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MediaLibraryPanel } from "@web/features/media/MediaLibraryPanel"
import { MediaPageView } from "@web/features/media/MediaPage"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockClientApi = vi.hoisted(() => ({
  fetchMediaFolders: vi.fn(),
  queryMediaItemsBasic: vi.fn(),
  queryMediaItemsBasicStream: vi.fn(),
  queryMediaItemsBatch: vi.fn().mockResolvedValue({ items: [] }),
  fetchMediaTrash: vi.fn(),
  fetchMediaSettings: vi.fn().mockResolvedValue({
    thumbSize: 320,
    thumbCache: { dir: "/tmp/media-thumbs", fileCount: 0, totalBytes: 0 },
  }),
  fetchMediaThumbs: vi.fn().mockResolvedValue({
    dir: "/tmp/media-thumbs",
    fileCount: 0,
    totalBytes: 0,
    items: [],
    prewarm: {
      running: false,
      thumbSize: 320,
      total: 0,
      done: 0,
      generated: 0,
      skipped: 0,
      failed: 0,
    },
  }),
  startMediaThumbsPrewarm: vi.fn(),
  stopMediaThumbsPrewarm: vi.fn(),
  updateMediaSettings: vi.fn(),
  clearMediaThumbs: vi.fn(),
  deleteMediaThumbFile: vi.fn(),
  mediaThumbCacheFileUrl: (name: string) =>
    `/api/media/thumbs/file/${encodeURIComponent(name)}`,
  addMediaFolder: vi.fn(),
  deleteMediaFolder: vi.fn(),
  scanMediaLibrary: vi.fn(),
  scanMediaLibraryStream: vi.fn(),
  deleteMediaItems: vi.fn(),
  deleteMediaDirectory: vi.fn(),
  generateMediaVideoSamples: vi.fn(),
  uploadMediaFile: vi.fn(),
  rebuildFsIndex: vi.fn(),
  mediaThumbUrl: (id: string, t?: number) =>
    typeof t === "number"
      ? `/api/media/thumb/${id}?t=${t}`
      : `/api/media/thumb/${id}`,
  mediaStreamUrl: (id: string, download = false) =>
    `/api/media/stream/${id}${download ? "?download=1" : ""}`,
  mediaBatchDownloadUrl: (ids: string[]) =>
    `/api/media/download?ids=${ids.join(",")}`,
}))

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    ...mockClientApi,
  }
})

const renderWithQuery = (ui: ReactNode) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

type MockLibraryPayload = {
  lastScannedAt: number | null
  folders: Array<{
    id: string
    path: string
    label: string
    createdAt: number
  }>
  items: Array<{
    id: string
    folderId: string
    kind: "photos" | "videos" | "music"
    name: string
    path: string
    ext: string
    size: number
    mtimeMs: number
    durationSec?: number | null
    width?: number | null
    height?: number | null
    favorite?: boolean
  }>
}

const toMockFoldersResponse = (data: MockLibraryPayload) => ({
  folders: data.folders.map((f) => ({
    ...f,
    counts: { videos: 0, photos: 0, audio: 0 },
    totalSize: 0,
  })),
  lastScannedAt: data.lastScannedAt,
})

const toMockBasicResponse = (data: MockLibraryPayload) => ({
  items: data.items.map((item) => ({
    id: item.id,
    kind: item.kind,
    folderId: item.folderId,
    path: item.path,
    dirPath: item.path.slice(0, Math.max(0, item.path.lastIndexOf("/"))) || "/",
    name: item.name,
    ext: item.ext,
    size: item.size,
    mtimeMs: item.mtimeMs,
    streamPath: `/api/media/stream/${item.id}`,
    thumbPath: `/api/media/thumb/${item.id}`,
    favorite: item.favorite ?? false,
  })),
  total: data.items.length,
  lastScannedAt: data.lastScannedAt,
})

const bindBatchMock = (data: MockLibraryPayload) => {
  const byId = new Map(data.items.map((item) => [item.id, item]))
  mockClientApi.queryMediaItemsBatch.mockImplementation(
    async (body: { items: Array<{ id: string }> }) => ({
      items: body.items.map((entry) => {
        const item = byId.get(entry.id)
        return {
          id: entry.id,
          width: item?.width ?? null,
          height: item?.height ?? null,
          durationSec: item?.durationSec ?? null,
        }
      }),
    })
  )
}

const mockMediaLibrary = (data: MockLibraryPayload) => {
  mockClientApi.fetchMediaFolders.mockResolvedValue(toMockFoldersResponse(data))
  mockClientApi.queryMediaItemsBasicStream.mockResolvedValue(
    toMockBasicResponse(data)
  )
  bindBatchMock(data)
}

const mockMediaLibraryOnce = (data: MockLibraryPayload) => {
  mockClientApi.fetchMediaFolders.mockResolvedValueOnce(
    toMockFoldersResponse(data)
  )
  mockClientApi.queryMediaItemsBasicStream.mockResolvedValueOnce(
    toMockBasicResponse(data)
  )
  bindBatchMock(data)
}

describe("media feature pages", () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it("统一目录支持同时展示图片/视频/音乐，并支持列数调节、Shift 连选与图片预览", async () => {
    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "p1",
          folderId: "f1",
          kind: "photos",
          name: "alpha.jpg",
          path: "/tmp/media/alpha.jpg",
          ext: "jpg",
          size: 1024,
          mtimeMs: 3000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        {
          id: "v1",
          folderId: "f1",
          kind: "videos",
          name: "clip.mp4",
          path: "/tmp/media/clip.mp4",
          ext: "mp4",
          size: 10240,
          mtimeMs: 2500,
          durationSec: 125,
          width: 1920,
          height: 1080,
        },
        {
          id: "p2",
          folderId: "f1",
          kind: "photos",
          name: "beta.png",
          path: "/tmp/media/beta.png",
          ext: "png",
          size: 2048,
          mtimeMs: 2000,
          durationSec: null,
          width: 1024,
          height: 768,
        },
      ],
    })

    renderWithQuery(
      <MediaLibraryPanel visibleKinds={["photos", "videos", "music"]} />
    )

    expect(
      await screen.findByText("共 3 项（图片 2 · 视频 1 · 音乐 0）")
    ).toBeTruthy()
    expect(screen.getByText("02:05")).toBeTruthy()

    // 调节每行数量（默认 5 列 -> 6 列）
    fireEvent.click(screen.getByRole("button", { name: "增加每行数量" }))
    expect(window.localStorage.getItem("media.grid.columns")).toBe("6")

    // Shift 连选 p1 -> p2
    fireEvent.click(screen.getByRole("button", { name: "选择 alpha.jpg" }))
    fireEvent.click(screen.getByRole("button", { name: "选择 beta.png" }), {
      shiftKey: true,
    })
    expect(await screen.findByText("已选 3 项")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "取消选择" }))

    // 点击图片打开大图预览并切换下一张
    fireEvent.click(screen.getByRole("button", { name: "预览 alpha.jpg" }))
    expect(
      await screen.findByRole("heading", { name: "alpha.jpg" })
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "下一张" }))
    expect(
      await screen.findByRole("heading", { name: "beta.png" })
    ).toBeTruthy()
  })

  it("支持播放视频与仅显示音乐时的列表点播", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {})

    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "v1",
          folderId: "f1",
          kind: "videos",
          name: "clip.mp4",
          path: "/tmp/media/clip.mp4",
          ext: "mp4",
          size: 10240,
          mtimeMs: 4000,
          durationSec: 125,
          width: 1920,
          height: 1080,
        },
        {
          id: "m1",
          folderId: "f1",
          kind: "music",
          name: "song-one.mp3",
          path: "/tmp/media/song-one.mp3",
          ext: "mp3",
          size: 3000,
          mtimeMs: 3000,
          durationSec: 180,
          width: null,
          height: null,
        },
      ],
    })

    const { rerender } = renderWithQuery(
      <MediaLibraryPanel visibleKinds={["videos"]} />
    )
    expect(await screen.findByText("02:05")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "播放 clip.mp4" }))
    expect(
      await screen.findByRole("heading", { name: "clip.mp4" })
    ).toBeTruthy()
    await waitFor(() => {
      const videoEl = document.querySelector("video")
      expect(videoEl).not.toBeNull()
      expect(videoEl?.getAttribute("src")).toContain("/api/media/stream/v1")
    })

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    rerender(
      <QueryClientProvider client={client}>
        <MediaLibraryPanel visibleKinds={["music"]} />
      </QueryClientProvider>
    )

    await screen.findByText("共 1 项（音乐 1）")
    fireEvent.click(screen.getByRole("button", { name: "播放 song-one.mp3" }))
    expect(await screen.findByText("播放中")).toBeTruthy()
    const audioEl = document.querySelector("audio")
    expect(audioEl?.getAttribute("src")).toContain("/api/media/stream/m1")
  })

  it("MediaPageView 支持多选筛选显示的媒体类型", async () => {
    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [],
      items: [],
    })

    const onChangeKinds = vi.fn()
    const onChangeShowFileName = vi.fn()
    renderWithQuery(
      <MediaPageView
        kinds={["photos", "videos", "music"]}
        onChangeKinds={onChangeKinds}
        showFileName={false}
        onChangeShowFileName={onChangeShowFileName}
      />
    )

    expect(screen.getByRole("heading", { name: "媒体库" })).toBeTruthy()
    expect(
      await screen.findByText("共 0 项（图片 0 · 视频 0 · 音乐 0）")
    ).toBeTruthy()

    fireEvent.click(screen.getByRole("switch", { name: "视频" }))
    expect(onChangeKinds).toHaveBeenCalledWith(["photos", "music"])

    fireEvent.click(screen.getByRole("switch", { name: "显示文件名" }))
    expect(onChangeShowFileName).toHaveBeenCalledWith(true)
  })

  it("大数量媒体项启用虚拟列表，只渲染可视区域附近节点", async () => {
    mockMediaLibraryOnce({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "海量媒体",
          createdAt: 1000,
        },
      ],
      items: Array.from({ length: 200 }, (_, i) => ({
        id: `p-${i}`,
        folderId: "f1",
        kind: "photos" as const,
        name: `photo-${i}.jpg`,
        path: `/tmp/media/photo-${i}.jpg`,
        ext: "jpg",
        size: 1024,
        mtimeMs: 3000 - i,
        durationSec: null,
        width: 800,
        height: 600,
      })),
    })

    const gridView = renderWithQuery(
      <MediaLibraryPanel visibleKinds={["photos", "videos", "music"]} />
    )
    expect(
      await screen.findByText("共 200 项（图片 200 · 视频 0 · 音乐 0）")
    ).toBeTruthy()
    const renderedPhotos = gridView.container.querySelectorAll(
      'button[aria-label^="预览 "]'
    ).length
    expect(renderedPhotos).toBeGreaterThan(0)
    expect(renderedPhotos).toBeLessThan(60)
    gridView.unmount()

    mockMediaLibraryOnce({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "海量音乐",
          createdAt: 1000,
        },
      ],
      items: Array.from({ length: 200 }, (_, i) => ({
        id: `m-${i}`,
        folderId: "f1",
        kind: "music" as const,
        name: `track-${i}.mp3`,
        path: `/tmp/media/track-${i}.mp3`,
        ext: "mp3",
        size: 3000,
        mtimeMs: 3000 - i,
        durationSec: 180,
        width: null,
        height: null,
      })),
    })

    const listView = renderWithQuery(
      <MediaLibraryPanel visibleKinds={["music"]} />
    )
    expect(await screen.findByText("共 200 项（音乐 200）")).toBeTruthy()
    const renderedTracks = listView.container.querySelectorAll("li").length
    expect(renderedTracks).toBeGreaterThan(0)
    expect(renderedTracks).toBeLessThan(50)
  })

  it("支持多格/列表/按目录分块切换及常用排序方式", async () => {
    const user = userEvent.setup()
    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体根目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "root-1",
          folderId: "f1",
          kind: "photos",
          name: "root-b.jpg",
          path: "/tmp/media/root-b.jpg",
          ext: "jpg",
          size: 500,
          mtimeMs: 1000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        {
          id: "sub-1",
          folderId: "f1",
          kind: "photos",
          name: "sub-a.jpg",
          path: "/tmp/media/sub/sub-a.jpg",
          ext: "jpg",
          size: 3000,
          mtimeMs: 3000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        {
          id: "deep-1",
          folderId: "f1",
          kind: "videos",
          name: "deep-c.mp4",
          path: "/tmp/media/sub/deep/deep-c.mp4",
          ext: "mp4",
          size: 2000,
          mtimeMs: 2000,
          durationSec: 60,
          width: 1920,
          height: 1080,
        },
      ],
    })

    const { container } = renderWithQuery(
      <MediaLibraryPanel visibleKinds={["photos", "videos", "music"]} />
    )
    expect(
      await screen.findByText("共 3 项（图片 2 · 视频 1 · 音乐 0）")
    ).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "列表" }))
    expect(window.localStorage.getItem("media.viewMode")).toBe("list")
    expect(
      container.querySelector('[data-virtual-scroll="list"]')
    ).not.toBeNull()
    // 列表模式显示去掉根目录前缀和末尾文件名的相对目录，title 保留完整路径
    expect(screen.getByText("媒体根目录 / sub/deep")).toBeTruthy()
    expect(
      screen.getByText("媒体根目录 / sub/deep").getAttribute("title")
    ).toBe("/tmp/media/sub/deep/deep-c.mp4")

    // 开启「按目录分组」开关：列表模式支持按目录分组，行内省去重复路径
    const groupSwitch = screen.getByRole("switch", { name: "按目录分组" })
    fireEvent.click(groupSwitch)
    expect(window.localStorage.getItem("media.groupByDirectory")).toBe("1")
    expect(
      container.querySelector('[data-virtual-scroll="list-folders"]')
    ).not.toBeNull()
    expect(screen.queryByText("媒体根目录 / sub/deep")).toBeNull()
    expect(screen.getByText("媒体根目录")).toBeTruthy()
    expect(screen.getByText("sub")).toBeTruthy()
    expect(screen.getByText("sub/deep")).toBeTruthy()

    // 切回多格模式时，保持「按目录分组」开启
    fireEvent.click(screen.getByRole("button", { name: "多格" }))
    expect(window.localStorage.getItem("media.viewMode")).toBe("grid")
    expect(
      container.querySelector('[data-virtual-scroll="folders"]')
    ).not.toBeNull()
    expect(screen.getByText("媒体根目录")).toBeTruthy()

    // 在分组头「...」菜单中同时提供「回收」与「删除」：先测真实删除
    mockClientApi.deleteMediaDirectory.mockResolvedValueOnce({
      deletedDirPath: "/tmp/media/sub/deep",
      removedItemCount: 1,
      message: "已从磁盘永久删除目录：deep",
    })
    mockMediaLibraryOnce({
      lastScannedAt: 3000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体根目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "root-1",
          folderId: "f1",
          kind: "photos",
          name: "root-b.jpg",
          path: "/tmp/media/root-b.jpg",
          ext: "jpg",
          size: 500,
          mtimeMs: 1000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        {
          id: "sub-1",
          folderId: "f1",
          kind: "photos",
          name: "sub-a.jpg",
          path: "/tmp/media/sub/sub-a.jpg",
          ext: "jpg",
          size: 3000,
          mtimeMs: 3000,
          durationSec: null,
          width: 800,
          height: 600,
        },
      ],
    })
    await user.click(
      screen.getByRole("button", { name: "目录 sub/deep 更多操作" })
    )
    expect(await screen.findByRole("menuitem", { name: "回收" })).toBeTruthy()
    await user.click(await screen.findByRole("menuitem", { name: "删除" }))
    await user.click(await screen.findByRole("menuitem", { name: "删除目录" }))
    await waitFor(() => {
      expect(mockClientApi.deleteMediaDirectory).toHaveBeenCalledWith(
        "/tmp/media/sub/deep",
        { permanent: true }
      )
    })
    // 即使后端 fetchMediaLibrary 尚未同步索引，前端缓存也应立即移除已删除目录下的条目
    await waitFor(() => {
      expect(screen.queryByText("deep-c.mp4")).toBeNull()
      expect(screen.queryByText("sub/deep")).toBeNull()
    })

    // 关闭「按目录分组」并切回列表模式验证排序
    fireEvent.click(groupSwitch)
    expect(window.localStorage.getItem("media.groupByDirectory")).toBe("0")
    fireEvent.click(screen.getByRole("button", { name: "列表" }))
    await user.click(screen.getByRole("combobox", { name: "排序方式" }))
    await user.click(await screen.findByRole("option", { name: "文件最大" }))
    expect(window.localStorage.getItem("media.sortBy")).toBe("size-desc")
    const listItems = Array.from(container.querySelectorAll("li")).map(
      (li) => li.textContent ?? ""
    )
    expect(listItems[0]).toContain("sub-a.jpg")
    expect(listItems[1]).toContain("root-b.jpg")
  })

  it("支持图片大图左右键切换与视频播放弹窗放大/缩小/还原", async () => {
    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "p1",
          folderId: "f1",
          kind: "photos",
          name: "cover.jpg",
          path: "/tmp/media/cover.jpg",
          ext: "jpg",
          size: 1000,
          mtimeMs: 5000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        {
          id: "p2",
          folderId: "f1",
          kind: "photos",
          name: "second.png",
          path: "/tmp/media/second.png",
          ext: "png",
          size: 1000,
          mtimeMs: 4000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        {
          id: "v1",
          folderId: "f1",
          kind: "videos",
          name: "movie.mp4",
          path: "/tmp/media/movie.mp4",
          ext: "mp4",
          size: 10240,
          mtimeMs: 3000,
          durationSec: 120,
          width: 1920,
          height: 1080,
        },
      ],
    })

    renderWithQuery(<MediaLibraryPanel visibleKinds={["photos", "videos"]} />)
    expect(await screen.findByText("02:00")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "预览 cover.jpg" }))
    expect(
      await screen.findByRole("heading", { name: "cover.jpg" })
    ).toBeTruthy()

    fireEvent.keyDown(window, { key: "ArrowRight" })
    expect(
      await screen.findByRole("heading", { name: "second.png" })
    ).toBeTruthy()
    fireEvent.keyDown(window, { key: "ArrowLeft" })
    expect(
      await screen.findByRole("heading", { name: "cover.jpg" })
    ).toBeTruthy()

    const closeButtons = screen.getAllByRole("button", { name: "Close" })
    const topClose = closeButtons.at(-1)
    if (topClose) fireEvent.click(topClose)

    fireEvent.click(screen.getByRole("button", { name: "播放 movie.mp4" }))
    expect(
      await screen.findByRole("heading", { name: "movie.mp4" })
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "放大弹窗" }))
    expect(
      screen.getByRole("button", { name: "放大弹窗" }).hasAttribute("disabled")
    ).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "最大化弹窗" }))
    expect(screen.getByRole("button", { name: "退出最大化" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "退出最大化" }))
    expect(screen.getByRole("button", { name: "最大化弹窗" })).toBeTruthy()
    expect(
      screen.getByRole("button", { name: "放大弹窗" }).hasAttribute("disabled")
    ).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "缩小弹窗" }))
    expect(
      screen.getByRole("button", { name: "缩小弹窗" }).hasAttribute("disabled")
    ).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "还原弹窗" }))
    expect(
      screen.getByRole("button", { name: "还原弹窗" }).hasAttribute("disabled")
    ).toBe(true)

    // 默认开启长宽锁定，拖拽调整大小并自动记住到 localStorage
    const resizeHandle = screen.getByRole("button", {
      name: "拖拽调整弹窗大小",
    })
    fireEvent.pointerDown(resizeHandle, { clientX: 500, clientY: 500 })
    fireEvent.pointerMove(window, { clientX: 560, clientY: 530 })
    fireEvent.pointerUp(window)
    expect(
      window.localStorage.getItem("media.videoDialog.customSize")
    ).not.toBeNull()
    expect(
      screen.getByRole("button", { name: "还原弹窗" }).hasAttribute("disabled")
    ).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "还原弹窗" }))
    expect(
      window.localStorage.getItem("media.videoDialog.customSize")
    ).toBeNull()
    expect(
      screen.getByRole("button", { name: "还原弹窗" }).hasAttribute("disabled")
    ).toBe(true)
  })

  it("扫描时流式接收批次结果并实时在下方展示", async () => {
    mockMediaLibrary({
      lastScannedAt: null,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体目录",
          createdAt: 1000,
        },
      ],
      items: [],
    })

    let emitBatch:
      | ((
          items: {
            id: string
            folderId: string
            kind: "photos" | "videos" | "music"
            name: string
            path: string
            ext: string
            size: number
            mtimeMs: number
            durationSec: number | null
            width: number | null
            height: number | null
          }[],
          progress: {
            stage: "scanning" | "probing"
            scannedCount: number
            probedCount: number
            probeTotal: number
            counts: { photos: number; videos: number; music: number }
          }
        ) => void)
      | undefined
    let emitUpdate: typeof emitBatch
    let finishScan:
      | ((result: {
          scannedCount: number
          folderCount: number
          counts: { photos: number; videos: number; music: number }
          scannedAt: number
        }) => void)
      | undefined

    mockClientApi.scanMediaLibraryStream.mockImplementation(
      (options?: {
        onBatch?: typeof emitBatch
        onUpdate?: typeof emitUpdate
      }) =>
        new Promise((resolve) => {
          emitBatch = options?.onBatch
          emitUpdate = options?.onUpdate
          finishScan = resolve
        })
    )

    renderWithQuery(
      <MediaLibraryPanel
        visibleKinds={["photos", "videos", "music"]}
        showFileName
      />
    )

    expect(await screen.findByText("当前目录还没有扫描到媒体索引")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "立即扫描" }))

    // 扫描开始但尚未收到首批数据时，显示正在扫描而非空提示
    expect(await screen.findByText("正在扫描媒体目录…")).toBeTruthy()
    expect(screen.queryByText("当前目录还没有扫描到媒体索引")).toBeNull()

    // 第一批流式到达：未结束扫描就已经展示在下方
    emitBatch?.(
      [
        {
          id: "p1",
          folderId: "f1",
          kind: "photos",
          name: "stream-photo.jpg",
          path: "/tmp/media/stream-photo.jpg",
          ext: "jpg",
          size: 1024,
          mtimeMs: 3000,
          durationSec: null,
          width: 800,
          height: 600,
        },
      ],
      {
        stage: "scanning",
        scannedCount: 1,
        probedCount: 0,
        probeTotal: 0,
        counts: { photos: 1, videos: 0, music: 0 },
      }
    )

    expect(await screen.findByText("stream-photo.jpg")).toBeTruthy()
    expect(screen.getByText("共 1 项（图片 1 · 视频 0 · 音乐 0）")).toBeTruthy()
    expect(screen.getByText("· 正在扫描…（已发现 1 项）")).toBeTruthy()

    // 第二批视频到达，再通过 update 补齐时长
    const videoItem = {
      id: "v1",
      folderId: "f1",
      kind: "videos" as const,
      name: "stream-video.mp4",
      path: "/tmp/media/stream-video.mp4",
      ext: "mp4",
      size: 2048,
      mtimeMs: 2000,
      durationSec: null,
      width: null,
      height: null,
    }
    emitBatch?.([videoItem], {
      stage: "scanning",
      scannedCount: 2,
      probedCount: 0,
      probeTotal: 1,
      counts: { photos: 1, videos: 1, music: 0 },
    })

    expect(await screen.findByText("stream-video.mp4")).toBeTruthy()

    emitUpdate?.(
      [{ ...videoItem, durationSec: 65, width: 1280, height: 720 }],
      {
        stage: "probing",
        scannedCount: 2,
        probedCount: 1,
        probeTotal: 1,
        counts: { photos: 1, videos: 1, music: 0 },
      }
    )
    expect(await screen.findByText("01:05")).toBeTruthy()

    // 扫描完成后更新缓存并结束扫描状态
    mockMediaLibrary({
      lastScannedAt: 5000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "p1",
          folderId: "f1",
          kind: "photos",
          name: "stream-photo.jpg",
          path: "/tmp/media/stream-photo.jpg",
          ext: "jpg",
          size: 1024,
          mtimeMs: 3000,
          durationSec: null,
          width: 800,
          height: 600,
        },
        { ...videoItem, durationSec: 65, width: 1280, height: 720 },
      ],
    })
    finishScan?.({
      scannedCount: 2,
      folderCount: 1,
      counts: { photos: 1, videos: 1, music: 0 },
      scannedAt: 5000,
    })

    await waitFor(() => {
      expect(screen.queryByText(/正在读取媒体元信息/)).toBeNull()
    })
  })

  it("支持目录树筛选子目录，并支持工具栏与目录分组的刷新和更新数据", async () => {
    const user = userEvent.setup()
    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "主媒体",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "p1",
          folderId: "f1",
          kind: "photos",
          name: "root.jpg",
          path: "/tmp/media/root.jpg",
          ext: "jpg",
          size: 100,
          mtimeMs: 2000,
          durationSec: null,
          width: 100,
          height: 100,
        },
        {
          id: "v1",
          folderId: "f1",
          kind: "videos",
          name: "ep01.mp4",
          path: "/tmp/media/anime/s1/ep01.mp4",
          ext: "mp4",
          size: 200,
          mtimeMs: 3000,
          durationSec: 120,
          width: 1920,
          height: 1080,
        },
      ],
    })
    mockClientApi.scanMediaLibraryStream.mockResolvedValue({
      scannedCount: 1,
      folderCount: 1,
      counts: { photos: 0, videos: 1, music: 0 },
      scannedAt: 4000,
    })

    renderWithQuery(
      <MediaLibraryPanel
        visibleKinds={["photos", "videos", "music"]}
        showFileName
      />
    )

    expect(await screen.findByText("root.jpg")).toBeTruthy()
    expect(screen.getByText("ep01.mp4")).toBeTruthy()

    // 打开目录树并选择子目录 anime/s1
    await user.click(screen.getByRole("button", { name: "按目录筛选" }))
    await user.click(
      await screen.findByRole("button", { name: "展开目录 anime" })
    )
    await user.click(screen.getByTitle("/tmp/media/anime/s1"))

    expect(screen.queryByText("root.jpg")).toBeNull()
    expect(screen.getByText("ep01.mp4")).toBeTruthy()

    // 工具栏主按钮「刷新」重新读取索引
    const callsBeforeRefresh =
      mockClientApi.queryMediaItemsBasicStream.mock.calls.length
    await user.click(screen.getByRole("button", { name: "刷新" }))
    await waitFor(() => {
      expect(
        mockClientApi.queryMediaItemsBasicStream.mock.calls.length
      ).toBeGreaterThan(callsBeforeRefresh)
    })

    // 工具栏下拉菜单「更新数据」对当前选中子目录触发 fs-index update + forceProbe
    await user.click(screen.getByRole("button", { name: "更多刷新与更新选项" }))
    await user.click(await screen.findByRole("menuitem", { name: "更新数据" }))
    await waitFor(() => {
      expect(mockClientApi.scanMediaLibraryStream).toHaveBeenCalledWith(
        expect.objectContaining({
          dirPath: "/tmp/media/anime/s1",
          forceProbe: true,
        })
      )
    })

    // 开启按目录分块，验证目录分组菜单中的「更新数据」
    mockClientApi.scanMediaLibraryStream.mockClear()
    await user.click(screen.getByRole("switch", { name: "按目录分组" }))
    await user.click(
      await screen.findByRole("button", { name: "目录 anime/s1 更多操作" })
    )
    expect(await screen.findByRole("menuitem", { name: "刷新" })).toBeTruthy()
    await user.click(screen.getByRole("menuitem", { name: "更新数据" }))
    await waitFor(() => {
      expect(mockClientApi.scanMediaLibraryStream).toHaveBeenCalledWith(
        expect.objectContaining({
          dirPath: "/tmp/media/anime/s1",
          forceProbe: true,
        })
      )
    })
  })

  it("支持从目录分组菜单与顶部当前目录工具栏触发生成视频样图和目录管理", async () => {
    const user = userEvent.setup()
    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "主媒体",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "v1",
          folderId: "f1",
          kind: "videos",
          name: "ep01.mp4",
          path: "/tmp/media/anime/s1/ep01.mp4",
          ext: "mp4",
          size: 200,
          mtimeMs: 3000,
          durationSec: 120,
          width: 1920,
          height: 1080,
        },
      ],
    })
    mockClientApi.generateMediaVideoSamples.mockResolvedValue({
      kind: "completed",
      body: {
        dirPath: "/tmp/media/anime/s1",
        totalVideos: 1,
        okVideos: 1,
        failVideos: 0,
        movedVideos: 0,
        createdImages: 12,
        skippedImages: 0,
        failedImages: 0,
        errors: [],
        message: "处理 1 个视频（成功 1），新生成 12 张样图",
      },
    })

    renderWithQuery(
      <MediaLibraryPanel
        visibleKinds={["photos", "videos", "music"]}
        showFileName
      />
    )

    expect(await screen.findByText("ep01.mp4")).toBeTruthy()

    // 1. 先选择子目录，测试顶部当前目录更多操作菜单
    await user.click(screen.getByRole("button", { name: "按目录筛选" }))
    await user.click(
      await screen.findByRole("button", { name: "展开目录 anime" })
    )
    await user.click(screen.getByTitle("/tmp/media/anime/s1"))

    await user.click(screen.getByRole("button", { name: "当前目录更多操作" }))
    expect(await screen.findByRole("menuitem", { name: "刷新" })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: "更新数据" })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: "回收" })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: "删除" })).toBeTruthy()
    await user.click(screen.getByRole("menuitem", { name: "生成视频样图" }))

    expect(
      await screen.findByRole("heading", { name: "生成视频样图" })
    ).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "开始生成" }))

    await waitFor(() => {
      expect(mockClientApi.generateMediaVideoSamples).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          dirPath: "/tmp/media/anime/s1",
          count: 12,
          maxWidth: null,
          overwrite: false,
        })
      )
    })

    // 2. 开启按目录分组，验证目录分组下拉菜单与右键菜单均包含「生成视频样图」
    mockClientApi.generateMediaVideoSamples.mockClear()
    await user.click(screen.getByRole("switch", { name: "按目录分组" }))
    await user.click(
      await screen.findByRole("button", { name: "目录 anime/s1 更多操作" })
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "生成视频样图" })
    )
    expect(
      await screen.findByRole("heading", { name: "生成视频样图" })
    ).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "取消" }))

    // 右键目录标题同样展示「生成视频样图」
    fireEvent.contextMenu(screen.getByText("anime/s1"))
    expect(
      await screen.findByRole("menuitem", { name: "生成视频样图" })
    ).toBeTruthy()
  })

  it("支持切换到独立媒体回收站视图查看内容并执行永久删除，无权限时给出明确提示", async () => {
    const user = userEvent.setup()
    mockClientApi.fetchMediaTrash.mockResolvedValue({
      trashDir: "/Users/tester/.Trash",
      readable: true,
      error: null,
      lastScannedAt: 5000,
      items: [
        {
          id: "trash-photo-1",
          folderId: "__trash__",
          kind: "photos",
          name: "old-pic.jpg",
          path: "/Users/tester/.Trash/old-pic.jpg",
          dirPath: "/Users/tester/.Trash",
          ext: "jpg",
          size: 512,
          mtimeMs: 4000,
          width: 800,
          height: 600,
          durationSec: null,
          streamPath: "/api/media/stream/trash-photo-1",
          thumbPath: "/api/media/thumb/trash-photo-1",
        },
      ],
    })
    mockClientApi.deleteMediaItems.mockResolvedValue({
      deletedIds: ["trash-photo-1"],
      failed: [],
      message: "已永久删除 1 个文件",
    })

    const onChangeSection = vi.fn()
    renderWithQuery(
      <MediaPageView
        kinds={["photos", "videos", "music"]}
        onChangeKinds={vi.fn()}
        section="trash"
        onChangeSection={onChangeSection}
        showFileName
      />
    )

    expect(await screen.findByText("old-pic.jpg")).toBeTruthy()
    expect(
      screen.getByRole("button", { name: "回收站", pressed: true })
    ).toBeTruthy()

    // 进入多选并选择后，仅显示「永久删除」按钮
    await user.click(screen.getByRole("button", { name: "多选" }))
    await user.click(screen.getByRole("button", { name: /全选/ }))
    await user.click(screen.getByRole("button", { name: "永久删除" }))
    await user.click(await screen.findByRole("menuitem", { name: "删除" }))

    await waitFor(() => {
      expect(mockClientApi.deleteMediaItems).toHaveBeenCalledWith(
        ["trash-photo-1"],
        { permanent: true }
      )
    })

    // 无权限读取回收站时展示明确提示
    mockClientApi.fetchMediaTrash.mockResolvedValue({
      trashDir: "/Users/tester/.Trash",
      readable: false,
      error: "文件索引无权读取系统废纸篓",
      lastScannedAt: 5000,
      items: [],
    })
    await user.click(screen.getByRole("button", { name: "刷新" }))
    expect(await screen.findByText("无法读取系统回收站")).toBeTruthy()
    expect(screen.getByText("文件索引无权读取系统废纸篓")).toBeTruthy()

    // 点击切回媒体库
    await user.click(screen.getByRole("button", { name: "媒体库" }))
    expect(onChangeSection).toHaveBeenCalledWith("library")
  })

  it("初次加载时展示流式进度数据而非共 0 项，加载失败立即提示并支持重试", async () => {
    const user = userEvent.setup()
    const deferred: { reject?: (err: Error) => void } = {}
    mockClientApi.fetchMediaFolders.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          deferred.reject = reject
        })
    )
    mockClientApi.queryMediaItemsBasicStream.mockImplementationOnce(
      (
        _body: unknown,
        options?: {
          onProgress?: (p: {
            total: number | null
            received: number
            bytesReceived: number
            bytesPerSec: number
            elapsedMs: number
            counts: { photos: number; videos: number; music: number }
          }) => void
        }
      ) => {
        options?.onProgress?.({
          total: 59695,
          received: 12000,
          bytesReceived: 12 * 1024 * 1024,
          bytesPerSec: 4 * 1024 * 1024,
          elapsedMs: 3000,
          counts: { photos: 10000, videos: 1800, music: 200 },
        })
        return new Promise(() => {})
      }
    )

    renderWithQuery(<MediaLibraryPanel visibleKinds={["photos"]} />)

    expect(await screen.findByText("正在流式加载媒体库…")).toBeTruthy()
    expect(screen.getByText("59,695 项")).toBeTruthy()
    expect(screen.getByText("12,000 项")).toBeTruthy()
    expect(screen.getByText("20%")).toBeTruthy()
    expect(screen.getByText("3.0 s")).toBeTruthy()
    expect(screen.queryByText(/共 0 项/)).toBeNull()

    deferred.reject?.(new Error("后端返回 500"))
    expect(await screen.findByText("加载媒体库失败：后端返回 500")).toBeTruthy()

    mockMediaLibrary({
      lastScannedAt: 2000,
      folders: [
        {
          id: "f1",
          path: "/tmp/media",
          label: "媒体目录",
          createdAt: 1000,
        },
      ],
      items: [
        {
          id: "p1",
          folderId: "f1",
          kind: "photos",
          name: "recovered.jpg",
          path: "/tmp/media/recovered.jpg",
          ext: "jpg",
          size: 1024,
          mtimeMs: 3000,
        },
      ],
    })

    await user.click(screen.getByRole("button", { name: "重试" }))
    expect(await screen.findByText("共 1 项（图片 1）")).toBeTruthy()
  })
})
