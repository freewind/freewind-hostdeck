// @vitest-environment jsdom
import type {
  ActionResponse,
  AndroidAdbPackageActionBody,
  AndroidAdbPackagesQuery,
  AndroidAdbPackagesResponse,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AdbAppsPanel } from "./AdbAppsPanel"

const mockFetchPackages =
  vi.fn<
    (query: AndroidAdbPackagesQuery) => Promise<AndroidAdbPackagesResponse>
  >()
const mockPackageAction =
  vi.fn<(body: AndroidAdbPackageActionBody) => Promise<ActionResponse>>()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchAndroidAdbPackages: (query: AndroidAdbPackagesQuery) =>
      mockFetchPackages(query),
    actOnAndroidAdbPackage: (body: AndroidAdbPackageActionBody) =>
      mockPackageAction(body),
  }
})

const renderPanel = (serial = "2df5e8b4") => {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={qc}>
      <AdbAppsPanel key={serial} serial={serial} active />
    </QueryClientProvider>
  )
}

describe("AdbAppsPanel", () => {
  beforeEach(() => {
    mockFetchPackages.mockReset()
    mockPackageAction.mockReset()
    mockFetchPackages.mockImplementation(async (query) => ({
      serial: query.serial,
      scope: query.scope,
      total: 3,
      packages: ["com.example.alpha", "com.example.beta", "com.example.gamma"],
    }))
  })

  afterEach(() => {
    cleanup()
  })

  it("逐包卸载并展示聚合失败原因、进度结果，保留失败项勾选", async () => {
    mockPackageAction.mockImplementation(async (body) => {
      if (body.packageName === "com.example.alpha") {
        return { message: "已卸载应用 com.example.alpha" }
      }
      throw new Error("Failure [DELETE_FAILED_INTERNAL_ERROR]")
    })

    renderPanel()
    await screen.findByText("com.example.alpha")

    fireEvent.click(
      screen.getByRole("checkbox", { name: "选择 com.example.alpha" })
    )
    fireEvent.click(
      screen.getByRole("checkbox", { name: "选择 com.example.beta" })
    )
    fireEvent.click(
      screen.getByRole("checkbox", { name: "选择 com.example.gamma" })
    )

    expect(screen.getByText("已选 3 项")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "卸载所选（3）" }))

    expect(screen.getByText("卸载选中的 3 个应用？")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "卸载 3 个应用" }))

    await waitFor(() => {
      expect(mockPackageAction).toHaveBeenCalledTimes(3)
    })

    expect(await screen.findByText("批量卸载完成：3 / 3")).toBeTruthy()
    expect(screen.getByText("成功 1")).toBeTruthy()
    expect(screen.getByText("失败 2")).toBeTruthy()
    expect(screen.getByText("2 个")).toBeTruthy()
    expect(
      screen.getAllByText(/Failure \[DELETE_FAILED_INTERNAL_ERROR\]/).length
    ).toBeGreaterThanOrEqual(2)
    expect(
      screen.getAllByText("com.example.beta").length
    ).toBeGreaterThanOrEqual(2)

    const alphaCheckbox = screen.getByRole("checkbox", {
      name: "选择 com.example.alpha",
    })
    const betaCheckbox = screen.getByRole("checkbox", {
      name: "选择 com.example.beta",
    })
    const gammaCheckbox = screen.getByRole("checkbox", {
      name: "选择 com.example.gamma",
    })
    expect(alphaCheckbox.getAttribute("aria-checked")).toBe("false")
    expect(betaCheckbox.getAttribute("aria-checked")).toBe("true")
    expect(gammaCheckbox.getAttribute("aria-checked")).toBe("true")
  })

  it("支持中途停止后续卸载", async () => {
    const holder: { resolve: ((res: ActionResponse) => void) | null } = {
      resolve: null,
    }
    mockPackageAction.mockImplementation(
      () =>
        new Promise<ActionResponse>((resolve) => {
          holder.resolve = resolve
        })
    )

    renderPanel()
    await screen.findByText("com.example.alpha")

    fireEvent.click(screen.getByRole("checkbox", { name: "全选当前列表（3）" }))
    fireEvent.click(screen.getByRole("button", { name: "卸载所选（3）" }))
    fireEvent.click(screen.getByRole("button", { name: "卸载 3 个应用" }))

    expect(await screen.findByText(/正在卸载（0 \/ 3/)).toBeTruthy()
    expect(screen.getByText(/当前目标：/)).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "停止后续" }))
    holder.resolve?.({ message: "已卸载" })

    expect(await screen.findByText("已停止批量卸载：已完成 1 / 3")).toBeTruthy()
    expect(mockPackageAction).toHaveBeenCalledTimes(1)
    expect(screen.getByText("已选 2 项")).toBeTruthy()
  })

  it("支持全选当前列表并在切换设备后清空勾选", async () => {
    const { rerender } = renderPanel("dev-1")
    await screen.findByText("com.example.alpha")

    fireEvent.click(screen.getByRole("checkbox", { name: "全选当前列表（3）" }))
    expect(screen.getByText("已选 3 项")).toBeTruthy()

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    rerender(
      <QueryClientProvider client={qc}>
        <AdbAppsPanel key="dev-2" serial="dev-2" active />
      </QueryClientProvider>
    )

    await screen.findByText("com.example.alpha")
    expect(screen.queryByText(/已选/)).toBeNull()
    expect(
      screen.getByRole("button", { name: "卸载所选" }).hasAttribute("disabled")
    ).toBe(true)
  })

  it("卸载请求中断时标记为结果未知", async () => {
    mockPackageAction.mockRejectedValue(new Error("network timeout"))

    renderPanel()
    await screen.findByText("com.example.alpha")

    fireEvent.click(
      screen.getByRole("checkbox", { name: "选择 com.example.alpha" })
    )
    fireEvent.click(screen.getByRole("button", { name: "卸载所选（1）" }))
    fireEvent.click(screen.getByRole("button", { name: "卸载 1 个应用" }))

    expect(await screen.findByText("未知 1")).toBeTruthy()
    expect(
      screen.getAllByText(/结果未知，请刷新应用列表核实/).length
    ).toBeGreaterThanOrEqual(1)
  })

  it("有应用显示名时展示中文名作为主标题并保留包名", async () => {
    mockFetchPackages.mockResolvedValue({
      serial: "192.168.1.85:5555",
      scope: "third-party",
      total: 2,
      packages: ["cmb.pb", "com.example.nolabel"],
      labels: {
        "cmb.pb": "招商银行",
      },
    })

    renderPanel("192.168.1.85:5555")
    expect(await screen.findByText("招商银行")).toBeTruthy()
    expect(screen.getByText("cmb.pb")).toBeTruthy()
    expect(screen.getByText("com.example.nolabel")).toBeTruthy()

    fireEvent.click(
      screen.getByRole("checkbox", { name: "选择 招商银行（cmb.pb）" })
    )
    fireEvent.click(screen.getByRole("button", { name: "卸载所选（1）" }))
    expect(screen.getByText("卸载选中的 1 个应用？")).toBeTruthy()
    expect(screen.getByText("（cmb.pb）")).toBeTruthy()
  })
})
