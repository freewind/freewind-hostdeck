// @vitest-environment jsdom
import type {
  HostsOverviewResponse,
  PasswordVaultMeta,
  PasswordVaultPutResponse,
} from "@shared/api-contract"
import { ApiRequestError } from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PasswordVaultPage } from "./PasswordVaultPage"

const mockFetchMeta =
  vi.fn<
    (options?: {
      signal?: AbortSignal
      hostId?: string
    }) => Promise<PasswordVaultMeta>
  >()
const mockUpload =
  vi.fn<
    (
      fileOrText: Blob | string,
      ifMatch?: string | null
    ) => Promise<PasswordVaultPutResponse>
  >()
const mockFetchHosts = vi.fn<() => Promise<HostsOverviewResponse>>()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchPasswordVaultMeta: (options?: {
      signal?: AbortSignal
      hostId?: string
    }) => mockFetchMeta(options),
    uploadPasswordVault: (fileOrText: Blob | string, ifMatch?: string | null) =>
      mockUpload(fileOrText, ifMatch),
    fetchHosts: () => mockFetchHosts(),
    getActiveHostId: () => "local",
    subscribeActiveHostId: () => () => {},
  }
})

vi.mock("@web/hooks/use-pwa-status", () => ({
  usePwaStatus: () => ({ online: true }),
}))

const sampleEncrypted = JSON.stringify({
  format: "freewind-password-encrypted-vault",
  version: 1,
  cipher: "xchacha20-poly1305",
  payload: { nonce: "n1", ciphertext: "c1" },
})

const makeHosts = (): HostsOverviewResponse => ({
  local: {
    id: "local",
    instanceId: "local-1",
    displayName: "本机 Mac",
    listenHost: "0.0.0.0",
    port: 51510,
    primaryIp: "192.168.1.10",
    interfaces: [],
    expiresAt: null,
    icon: null,
    iconColor: null,
    networkKind: null,
  },
  hosts: [
    {
      id: "host-2",
      name: "NAS",
      host: "192.168.1.20",
      port: 51510,
      source: "manual",
      instanceId: "nas-1",
      enabled: true,
      position: 0,
      createdAt: 0,
      updatedAt: 0,
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
    },
  ],
  hostOrder: [],
  discovered: [],
  scannedSubnets: [],
  lastScannedAt: null,
})

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={client}>
      <PasswordVaultPage />
    </QueryClientProvider>
  )
}

describe("PasswordVaultPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchHosts.mockResolvedValue(makeHosts())
  })

  afterEach(() => {
    cleanup()
  })

  it("renders status, endpoint URL, and cross-host comparison", async () => {
    mockFetchMeta.mockImplementation(async (options) => {
      if (options?.hostId === "host-2") {
        return {
          exists: true,
          fileName: "freewind-password-vault.enc",
          etag: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          size: 512,
          updatedAt: "2026-12-27T06:00:00.000Z",
        }
      }
      return {
        exists: true,
        fileName: "freewind-password-vault.enc",
        etag: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        size: 1024,
        updatedAt: "2026-12-27T06:30:00.000Z",
      }
    })

    renderPage()

    expect(
      await screen.findByText("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    ).toBeTruthy()
    expect(screen.getByText("已存在")).toBeTruthy()
    expect(await screen.findByText("版本不同")).toBeTruthy()
    expect(screen.getByText("当前基准")).toBeTruthy()
  })

  it("rejects plaintext paste, confirms overwrite with ETag, and shows 409 conflict alert", async () => {
    mockFetchMeta.mockResolvedValue({
      exists: true,
      fileName: "freewind-password-vault.enc",
      etag: "etag-v1-1234567890abcdef",
      size: 1024,
      updatedAt: "2026-12-27T06:30:00.000Z",
    })
    mockUpload.mockRejectedValueOnce(
      new ApiRequestError("请求失败（HTTP 409）：远程密码库已更新", 409, {
        message: "远程密码库已更新",
        etag: "etag-v2-server",
      })
    )

    renderPage()
    await screen.findByText("etag-v1-1234567890abcdef")

    fireEvent.click(screen.getByRole("button", { name: "上传 / 覆盖密文" }))
    const textarea = await screen.findByLabelText("或直接粘贴密文 JSON")
    fireEvent.change(textarea, { target: { value: '{"entries":[]}' } })
    fireEvent.click(screen.getByRole("button", { name: "校验并继续" }))

    expect(await screen.findByText("校验未通过")).toBeTruthy()
    expect(mockUpload).not.toHaveBeenCalled()

    fireEvent.change(textarea, { target: { value: sampleEncrypted } })
    fireEvent.click(screen.getByRole("button", { name: "校验并继续" }))

    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("确认覆盖远端密文文件？")).toBeTruthy()
    expect(within(dialog).getByText(/\.bak/)).toBeTruthy()
    fireEvent.click(
      within(dialog).getByRole("button", { name: "确认覆盖上传" })
    )

    await waitFor(() => {
      expect(mockUpload).toHaveBeenCalledWith(
        sampleEncrypted,
        "etag-v1-1234567890abcdef"
      )
    })

    expect(await screen.findByText("检测到版本冲突（HTTP 409）")).toBeTruthy()
    expect(screen.getByText(/etag-v2-server/)).toBeTruthy()
  })
})
