// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { FilesPage } from "@web/features/files/FilesPage"
import { useFilesLocalStore } from "@web/features/files/store"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockClientApi = vi.hoisted(() => ({
  fetchDirectory: vi.fn(),
  fetchFsIndexStatus: vi.fn(),
  rebuildFsIndex: vi.fn(),
  searchFiles: vi.fn(),
  createDirectory: vi.fn(),
  createFile: vi.fn(),
  renameEntry: vi.fn(),
  deleteEntries: vi.fn(),
  copyEntries: vi.fn(),
  moveEntries: vi.fn(),
  fetchFileContent: vi.fn(),
  saveFileContent: vi.fn(),
  downloadFileUrl: (path: string) =>
    `/api/files/download?path=${encodeURIComponent(path)}`,
  uploadFile: vi.fn(),
  newRequestId: () => "req-1",
  getActiveHostId: () => "local",
  subscribeActiveHostId: () => () => {},
}))

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    ...mockClientApi,
  }
})

const renderFilesPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <FilesPage />
    </QueryClientProvider>
  )
}

describe("FilesPage Finder workspace", () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.clearAllMocks()
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    if (!Element.prototype.getAnimations) {
      Element.prototype.getAnimations = () => []
    }
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })

    useFilesLocalStore.setState((state) => ({
      ...state,
      finder: {
        splitMode: "single",
        activePane: "primary",
        panes: {
          primary: {
            id: "primary",
            tabs: [{ id: "tab-1", path: "", title: "根目录" }],
            activeTabId: "tab-1",
            selected: [],
          },
          secondary: {
            id: "secondary",
            tabs: [{ id: "tab-2", path: "", title: "根目录" }],
            activeTabId: "tab-2",
            selected: [],
          },
        },
        favorites: [],
        clipboard: null,
      },
      draggingPaths: [],
    }))

    mockClientApi.fetchFsIndexStatus.mockResolvedValue({
      ready: false,
      dataDir: "/tmp/fs-index",
      indexPath: "/tmp/fs-index/index.fsidx",
      configPath: "/tmp/fs-index/config.toml",
      platform: "macos",
      builtAt: null,
      updatedAt: null,
      roots: [],
      dirCount: 0,
      fileCount: 0,
      foldedCount: 0,
      totalSize: 0,
      totalAllocatedSize: 0,
      indexSizeBytes: 0,
      incrementalCapable: false,
      incrementalReason: "index not built yet",
      skippedCount: 0,
      skippedPaths: [],
    })

    mockClientApi.fetchDirectory.mockImplementation(async (dir: string) => {
      const target = dir || "/root"
      if (target === "/root") {
        return {
          path: "/root",
          entries: [
            {
              name: "docs",
              path: "/root/docs",
              kind: "dir",
              size: 0,
              modified: 1700000000,
            },
            {
              name: "notes.txt",
              path: "/root/notes.txt",
              kind: "file",
              size: 512,
              modified: 1700000000,
            },
          ],
        }
      }
      if (target === "/root/docs") {
        return {
          path: "/root/docs",
          entries: [
            {
              name: "spec.md",
              path: "/root/docs/spec.md",
              kind: "file",
              size: 256,
              modified: 1700000000,
            },
          ],
        }
      }
      return { path: target, entries: [] }
    })

    mockClientApi.moveEntries.mockResolvedValue({
      kind: "completed",
      body: {
        completed: ["/root/notes.txt"],
        failed: [],
        partial: [],
      },
    })
    mockClientApi.copyEntries.mockResolvedValue({
      kind: "completed",
      body: {
        completed: ["/root/notes.txt"],
        failed: [],
        partial: [],
      },
    })
  })

  afterEach(() => {
    cleanup()
  })

  it("支持多标签页、常用目录收藏、左右分屏与跨栏剪切粘贴/拖拽转移", async () => {
    renderFilesPage()

    expect(await screen.findByText("notes.txt")).toBeTruthy()

    // 新建标签页
    fireEvent.click(screen.getByRole("button", { name: "主栏新建标签页" }))
    expect(screen.getAllByRole("tab").length).toBe(2)

    // 进入子目录并收藏当前目录
    fireEvent.click(screen.getByRole("button", { name: "进入 docs" }))
    expect(await screen.findByText("spec.md")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "收藏当前目录" }))
    expect(screen.getByRole("button", { name: "移除收藏 docs" })).toBeTruthy()

    // 切换回第一个标签页（仍在 /root）并开启左右双屏
    const tabs = screen.getAllByRole("tab")
    fireEvent.click(tabs[0])
    fireEvent.click(screen.getByRole("button", { name: "左右双屏" }))

    expect(screen.getByLabelText("主文件栏")).toBeTruthy()
    expect(screen.getByLabelText("副文件栏")).toBeTruthy()

    // 在副栏切到 docs，然后在主栏剪切 notes.txt 粘贴到副栏
    const secondaryPane = screen.getByLabelText("副文件栏")
    fireEvent.mouseDown(secondaryPane)
    const favButton = screen.getAllByText("docs")[0]
    expect(favButton).toBeTruthy()

    // 直接用主栏进入 docs 给副栏，或者用 store/点击进入：点击主栏中的 notes.txt 勾选并剪切
    const primaryPane = screen.getByLabelText("主文件栏")
    fireEvent.mouseDown(primaryPane)
    fireEvent.click(screen.getAllByLabelText("选择 notes.txt")[0])
    fireEvent.click(screen.getByRole("button", { name: "剪切" }))
    expect(screen.getByRole("button", { name: /粘贴/ })).toBeTruthy()

    // 切到副栏并进入 /root/docs 后粘贴
    fireEvent.mouseDown(secondaryPane)
    const enterDocsBtns = screen.getAllByRole("button", { name: "进入 docs" })
    fireEvent.click(enterDocsBtns[1])
    await screen.findByText("spec.md")

    fireEvent.click(screen.getByRole("button", { name: /粘贴/ }))
    await waitFor(() => {
      expect(mockClientApi.moveEntries).toHaveBeenCalledWith(
        expect.any(String),
        ["/root/notes.txt"],
        "/root/docs"
      )
      expect(screen.queryByText(/剪 1/)).toBeNull()
      expect(
        (
          screen.getByRole("button", {
            name: "新建文件夹",
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    })

    // 拖拽主栏中的 notes.txt 到收藏夹 docs（带 altKey 复制）
    const notesRow = screen.getByText("notes.txt").closest("tr")
    expect(notesRow).not.toBeNull()
    const favChip = screen
      .getByRole("button", { name: "移除收藏 docs" })
      .closest("fieldset")
    expect(favChip).not.toBeNull()
    if (notesRow && favChip) {
      fireEvent.dragStart(notesRow)
      await waitFor(() => {
        expect(useFilesLocalStore.getState().draggingPaths).toEqual([
          "/root/notes.txt",
        ])
      })
      const dropEvent = createEvent.drop(favChip)
      Object.defineProperty(dropEvent, "altKey", { value: true })
      fireEvent(favChip, dropEvent)
    }
    await waitFor(() => {
      expect(mockClientApi.copyEntries).toHaveBeenCalledWith(
        expect.any(String),
        ["/root/notes.txt"],
        "/root/docs"
      )
    })
  })
})
