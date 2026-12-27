import type { HostStore } from "@server/hosts/store"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { collectGlobalStore } from "./store"

vi.mock("@server/store/installer", () => ({
  fetchStoreCatalogData: vi.fn(async () => ({
    sourceMode: "remote" as const,
    sourceUrl: "http://192.168.1.2:51510",
    config: {
      isSource: false,
      storageDir: "",
      keepVersions: 3,
      sourceUrl: "http://192.168.1.2:51510",
    },
    storageStatus: null,
    apps: [],
    fetchedAt: 1000,
  })),
  collectLocalStoreStatus: vi.fn(async () => ({
    platform: "darwin" as const,
    arch: "arm64" as const,
    hostPlatform: "darwin/arm64",
    checkedAt: 1000,
    items: [],
  })),
}))

const mockRelay = vi.fn()
vi.mock("@server/hosts/relay", () => ({
  fetchRemoteJsonWithRelay: (...args: unknown[]) => mockRelay(...args),
}))

const createFakeHostStore = (): HostStore =>
  ({
    getLocalSettings: () => ({
      displayName: "本机 Mac",
      expiresAt: null,
      icon: null,
      iconColor: null,
    }),
    listRemoteHosts: () => [
      {
        id: "router",
        name: "router",
        host: "192.168.1.2",
        port: 51510,
        enabled: true,
        order: 1,
        expiresAt: null,
        icon: null,
        iconColor: null,
        source: "manual",
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: "mi6",
        name: "Mi 6",
        host: "192.168.1.83",
        port: 51510,
        enabled: true,
        order: 2,
        expiresAt: null,
        icon: null,
        iconColor: null,
        source: "manual",
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    sortWithLocal: <T extends { id: string }>(items: T[]) => items,
  }) as unknown as HostStore

describe("collectGlobalStore", () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it("优先采用源站主机的应用目录与存储状态并聚合多机状态", async () => {
    const sampleApp = {
      id: "freewind-send-paste",
      name: "Send Paste",
      kind: "android-apk" as const,
      description: "",
      bundleId: null,
      packageName: "com.freewind.sendpaste",
      cliName: null,
      webUrl: null,
      appName: null,
      updatedAt: 2000,
      releases: [
        {
          id: "rel-1",
          appId: "freewind-send-paste",
          platform: "android" as const,
          arch: "arm64" as const,
          version: "2.0.0",
          buildCode: 2,
          filename: "send-paste.apk",
          sizeBytes: 1024,
          sha256: "abc",
          notes: "",
          createdAt: 2000,
        },
      ],
    }

    mockRelay.mockImplementation(async (_store: unknown, url: string) => {
      if (url.includes("192.168.1.2") && url.includes("/catalog")) {
        return {
          status: 200,
          latencyMs: 5,
          data: {
            sourceMode: "local",
            sourceUrl: "",
            config: {
              isSource: true,
              storageDir: "/mnt/1T-soft/freewind-appstore",
              keepVersions: 3,
              sourceUrl: "",
            },
            storageStatus: {
              storageDir: "/mnt/1T-soft/freewind-appstore",
              exists: true,
              writable: true,
              mounted: true,
              freeBytes: 800_000_000_000,
              totalBytes: 900_000_000_000,
              message: null,
            },
            apps: [sampleApp],
            fetchedAt: 2000,
          },
        }
      }
      if (url.includes("192.168.1.2") && url.includes("/local-status")) {
        return {
          status: 200,
          latencyMs: 5,
          data: {
            platform: "linux",
            arch: "x64",
            hostPlatform: "linux/x64",
            checkedAt: 2000,
            items: [],
          },
        }
      }
      if (url.includes("192.168.1.83") && url.includes("/catalog")) {
        return {
          status: 200,
          latencyMs: 8,
          data: {
            sourceMode: "remote",
            sourceUrl: "http://192.168.1.2:51510",
            config: {
              isSource: false,
              storageDir: "",
              keepVersions: 3,
              sourceUrl: "http://192.168.1.2:51510",
            },
            storageStatus: null,
            apps: [sampleApp],
            fetchedAt: 2000,
          },
        }
      }
      if (url.includes("192.168.1.83") && url.includes("/local-status")) {
        return {
          status: 200,
          latencyMs: 8,
          data: {
            platform: "android",
            arch: "arm64",
            hostPlatform: "android/arm64",
            checkedAt: 2000,
            items: [
              {
                appId: "freewind-send-paste",
                installed: true,
                installedVersion: "1.9.0",
                installedBuildCode: 1,
                installedPath: "/data/app/sendpaste",
                latestRelease: sampleApp.releases[0],
                hasUpdate: true,
              },
            ],
          },
        }
      }
      throw new Error(`unexpected url: ${url}`)
    })

    const fakeRepo = {
      getConfig: () => ({
        isSource: false,
        storageDir: "",
        keepVersions: 3,
        sourceUrl: "http://192.168.1.2:51510",
      }),
    }

    const result = await collectGlobalStore(
      createFakeHostStore(),
      fakeRepo as never
    )

    expect(result.sourceHostId).toBe("router")
    expect(result.sourceUrl).toBe("http://192.168.1.2:51510")
    expect(result.storageStatus?.freeBytes).toBe(800_000_000_000)
    expect(result.apps).toHaveLength(1)
    expect(result.hosts.map((h) => h.id)).toEqual([
      LOCAL_HOST_ID,
      "router",
      "mi6",
    ])
    const mi6 = result.hosts.find((h) => h.id === "mi6")
    expect(mi6?.localStatus?.items[0]?.hasUpdate).toBe(true)
  })
})
