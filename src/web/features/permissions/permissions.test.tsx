// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PermissionsPage } from "./PermissionsPage"

const { openPanelMock, sampleMatrix } = vi.hoisted(() => {
  const states: Record<string, string> = {}
  const permIds = [
    "fullDisk",
    "accessibility",
    "screenRecording",
    "microphone",
    "camera",
    "audioCapture",
    "bluetooth",
    "inputMonitoring",
    "automation",
    "desktopFolder",
    "documentsFolder",
    "downloadsFolder",
    "removableVolumes",
    "networkVolumes",
    "photos",
    "calendar",
    "reminders",
    "contacts",
    "location",
    "speechRecognition",
    "devTools",
    "appManagement",
  ]
  for (const id of permIds) states[id] = "none"
  states.fullDisk = "denied"
  states.accessibility = "allowed"

  return {
    sampleMatrix: {
      tccAccess: "denied" as const,
      tccRecordCount: 2,
      outdatedCount: 1,
      helperAvailable: true,
      scannedAt: 1700000000000,
      rows: [
        {
          id: "com.example.demo",
          path: "/Applications/DemoTool.app",
          displayPath: "/Applications/DemoTool.app",
          name: "DemoTool",
          bundleId: "com.example.demo",
          declared: ["microphone" as const],
          states,
          outdated: ["accessibility" as const],
          isExternal: false,
          command: "/Applications/DemoTool.app/Contents/MacOS/DemoTool --serve",
          commandLine:
            "/Applications/DemoTool.app /Applications/DemoTool.app/Contents/MacOS/DemoTool --serve",
        },
      ],
    },
    openPanelMock: vi.fn(async () => ({
      opened: true,
      helperMode: "floating-panel" as const,
      clipboardCopied: true,
      anchor: "Privacy_AllFiles",
      message: "已打开系统设置「完全磁盘访问」，并在旁弹出可拖拽小面板",
    })),
  }
})

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchPermissionMatrix: vi.fn(async () => sampleMatrix),
    openPermissionPanel: openPanelMock,
  }
})

afterEach(() => {
  cleanup()
  openPanelMock.mockClear()
})

describe("PermissionsPage", () => {
  it("展示 TCC 提示、矩阵表格与点击格子触发系统设置及悬浮拖拽助手", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={client}>
        <PermissionsPage />
      </QueryClientProvider>
    )

    expect(
      await screen.findByText("未获得完全磁盘访问，只显示各应用声明的权限")
    ).toBeTruthy()
    expect(screen.getByText("DemoTool")).toBeTruthy()

    const fullDiskCell = screen.getByRole("button", {
      name: "DemoTool - 完全磁盘访问",
    })
    fireEvent.click(fullDiskCell)

    await waitFor(() => {
      expect(openPanelMock).toHaveBeenCalledWith({
        perm: "fullDisk",
        path: "/Applications/DemoTool.app",
        displayPath: "/Applications/DemoTool.app",
        name: "DemoTool",
        launchHelper: true,
      })
    })

    // 点击应用名打开详情弹窗
    fireEvent.click(screen.getByText("DemoTool"))
    expect(await screen.findByText("Bundle ID: com.example.demo")).toBeTruthy()
  })
})
