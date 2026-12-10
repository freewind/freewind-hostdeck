// @vitest-environment jsdom
import type { CertificatesListResponse } from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CertificatesPage } from "./CertificatesPage"

const mockFetchCertificates =
  vi.fn<(includeSystemRoots: boolean) => Promise<CertificatesListResponse>>()
const mockDeleteCertificate = vi.fn()
const mockVerifyCertificate = vi.fn()
const mockUpdateCertificateTrust = vi.fn()

vi.mock("@shared/client-api", () => ({
  fetchCertificates: (includeSystemRoots: boolean) =>
    mockFetchCertificates(includeSystemRoots),
  verifyCertificate: (input: unknown) => mockVerifyCertificate(input),
  importCertificate: vi.fn(),
  generateCertificate: vi.fn(),
  updateCertificateTrust: (input: unknown) => mockUpdateCertificateTrust(input),
  deleteCertificate: (input: unknown) => mockDeleteCertificate(input),
  buildCertificateDownloadUrl: (keychain: string, sha256: string) =>
    `/api/certificates/download?keychain=${keychain}&sha256=${sha256}`,
}))

vi.mock("@web/hooks/use-pwa-status", () => ({
  usePwaStatus: () => ({ online: true }),
}))

const makeResponse = (
  includeSystemRoots: boolean
): CertificatesListResponse => ({
  supported: true,
  unsupportedReason: null,
  readAt: 1796883000,
  includeSystemRoots,
  keychains: [
    {
      scope: "login",
      label: "登录钥匙串",
      path: "/Users/test/Library/Keychains/login.keychain-db",
      writable: true,
      count: 1,
      loaded: true,
    },
    ...(includeSystemRoots
      ? [
          {
            scope: "system-roots" as const,
            label: "系统自带根证书",
            path: "/System/Library/Keychains/SystemRootCertificates.keychain",
            writable: false,
            count: 1,
            loaded: true,
          },
        ]
      : []),
  ],
  summary: {
    total: includeSystemRoots ? 2 : 1,
    loginCount: 1,
    systemCount: 0,
    systemRootsCount: includeSystemRoots ? 1 : 0,
    expiredCount: 0,
    expiringSoonCount: 0,
    withPrivateKeyCount: 1,
    trustedCount: 1,
  },
  certificates: [
    {
      id: `login:${"A".repeat(64)}`,
      keychain: "login",
      keychainLabel: "登录钥匙串",
      keychainPath: "/Users/test/Library/Keychains/login.keychain-db",
      writable: true,
      label: "FreewindDev Local Dev",
      commonName: "FreewindDev Local Dev",
      subject: "CN=FreewindDev Local Dev",
      issuer: "CN=FreewindDev Local Dev",
      issuerCommonName: "FreewindDev Local Dev",
      serialNumber: "01",
      sha256: "A".repeat(64),
      sha1: "B".repeat(40),
      fingerprint256: "AA:AA",
      subjectAltNames: [],
      validFrom: "2026-10-01T00:00:00.000Z",
      validTo: "2036-10-01T00:00:00.000Z",
      daysRemaining: 3600,
      expiryStatus: "valid",
      isCa: false,
      isSelfSigned: true,
      keyUsage: ["Digital Signature"],
      hasPrivateKey: true,
      identityIssues: ["CSSMERR_TP_NOT_TRUSTED"],
      userTrust: {
        configured: true,
        summary: "custom",
        policies: [
          { policy: "Code Signing", resultType: null, allowedErrors: [] },
        ],
      },
      adminTrust: { configured: false, summary: "none", policies: [] },
      pem: "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n",
    },
    ...(includeSystemRoots
      ? [
          {
            id: `system-roots:${"C".repeat(64)}`,
            keychain: "system-roots" as const,
            keychainLabel: "系统自带根证书",
            keychainPath:
              "/System/Library/Keychains/SystemRootCertificates.keychain",
            writable: false,
            label: "Apple Root CA",
            commonName: "Apple Root CA",
            subject: "CN=Apple Root CA",
            issuer: "CN=Apple Root CA",
            issuerCommonName: "Apple Root CA",
            serialNumber: "02",
            sha256: "C".repeat(64),
            sha1: "D".repeat(40),
            fingerprint256: "CC:CC",
            subjectAltNames: [],
            validFrom: "2006-04-25T00:00:00.000Z",
            validTo: "2035-02-09T00:00:00.000Z",
            daysRemaining: 3000,
            expiryStatus: "valid" as const,
            isCa: true,
            isSelfSigned: true,
            keyUsage: ["Certificate Sign"],
            hasPrivateKey: false,
            identityIssues: [],
            userTrust: {
              configured: false,
              summary: "none" as const,
              policies: [],
            },
            adminTrust: {
              configured: false,
              summary: "none" as const,
              policies: [],
            },
            pem: "-----BEGIN CERTIFICATE-----\nCCCC\n-----END CERTIFICATE-----\n",
          },
        ]
      : []),
  ],
})

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <CertificatesPage />
    </QueryClientProvider>
  )
}

describe("CertificatesPage", () => {
  beforeEach(() => {
    mockFetchCertificates.mockImplementation((includeRoots) =>
      Promise.resolve(makeResponse(includeRoots))
    )
    mockDeleteCertificate.mockReset()
    mockVerifyCertificate.mockReset()
    mockUpdateCertificateTrust.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it("loads keychain certificates and toggles system roots cleanly", async () => {
    renderPage()

    expect(await screen.findByText("FreewindDev Local Dev")).toBeTruthy()
    expect(mockFetchCertificates).toHaveBeenCalledWith(false)
    expect(screen.queryByText("Apple Root CA")).toBeNull()

    const checkbox = screen.getByRole("checkbox", {
      name: "显示系统自带根证书",
    })
    fireEvent.click(checkbox)

    expect(await screen.findByText("Apple Root CA")).toBeTruthy()
    expect(mockFetchCertificates).toHaveBeenCalledWith(true)
  })

  it("opens detail sheet with SIP notice on system roots and delete confirm on writable cert", async () => {
    renderPage()

    expect(await screen.findByText("FreewindDev Local Dev")).toBeTruthy()

    const detailButtons = screen.getAllByRole("button", { name: "详情 / 管理" })
    const firstBtn = detailButtons[0]
    expect(firstBtn).toBeDefined()
    if (firstBtn) fireEvent.click(firstBtn)

    expect(await screen.findByText("信任链验证（verify-cert）")).toBeTruthy()
    const deleteBtn = screen.getByRole("button", { name: "从钥匙串删除" })
    fireEvent.click(deleteBtn)

    expect(await screen.findByText("确认从钥匙串删除证书？")).toBeTruthy()
    expect(screen.getByText(`SHA-256：${"A".repeat(64)}`)).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "取消" }))

    const closeBtn = screen.getByRole("button", { name: "Close" })
    fireEvent.click(closeBtn)

    fireEvent.click(
      screen.getByRole("checkbox", { name: "显示系统自带根证书" })
    )
    expect(await screen.findByText("Apple Root CA")).toBeTruthy()

    await waitFor(() => {
      const btns = screen.getAllByRole("button", { name: "详情 / 管理" })
      expect(btns.length).toBe(2)
    })
    const secondBtn = screen.getAllByRole("button", { name: "详情 / 管理" })[1]
    expect(secondBtn).toBeDefined()
    if (secondBtn) fireEvent.click(secondBtn)
    expect(
      await screen.findByText("系统自带根证书只读（SIP 保护）")
    ).toBeTruthy()
  })
})
