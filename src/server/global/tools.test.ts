import type { HostStore } from "@server/hosts/store"
import type { ToolsOverview } from "@shared/api-contract"
import { afterEach, describe, expect, it, vi } from "vitest"
import { collectGlobalTools } from "./tools"

const makeOverview = (platform: string, osLabel: string): ToolsOverview => ({
  platform,
  osLabel,
  sampledAt: 1_700_000_000_000,
  packageManager: platform === "darwin" ? "brew" : "apt",
  hasSudo: platform === "linux",
  summary: {
    total: 2,
    installed: 1,
    missing: 1,
    notApplicable: 0,
    projectTotal: 1,
    projectInstalled: 1,
    projectMissing: 0,
  },
  tools: [
    {
      id: "rg",
      name: "ripgrep (rg)",
      bin: "rg",
      category: "search",
      description: "rg",
      usedByProject: false,
      usedBy: [],
      platforms: null,
      applicable: true,
      installed: platform === "darwin",
      path: platform === "darwin" ? "/usr/local/bin/rg" : null,
      version: platform === "darwin" ? "14.1.1" : null,
      installable: platform !== "darwin",
      installManager: platform === "darwin" ? "brew" : "apt",
      installCommand:
        platform === "darwin"
          ? "brew install ripgrep"
          : "sudo apt-get install -y ripgrep",
      installNote: null,
    },
  ],
})

const createHostStore = (): HostStore =>
  ({
    getLocalSettings: () => ({
      displayName: "local-mac",
      expiresAt: null,
      icon: null,
      iconColor: null,
    }),
    listRemoteHosts: () => [
      {
        id: "h-linux",
        name: "linux-box",
        host: "10.0.0.2",
        port: 51510,
        enabled: true,
      },
      {
        id: "h-old",
        name: "old-box",
        host: "10.0.0.3",
        port: 51510,
        enabled: true,
      },
      {
        id: "h-down",
        name: "down-box",
        host: "10.0.0.4",
        port: 51510,
        enabled: true,
      },
    ],
    sortWithLocal: <T>(items: T[]) => items,
  }) as unknown as HostStore

describe("collectGlobalTools", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("聚合本机与远端工具状态，区分旧版 404 与离线主机", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.includes("/api/hosts/relay")) {
          const err = new Error("relay unavailable")
          err.name = "TypeError"
          throw err
        }
        if (url.includes("10.0.0.4")) {
          const err = new Error("connect refused")
          err.name = "TypeError"
          throw err
        }
        if (url.includes("10.0.0.3")) {
          return new Response("not found", { status: 404 })
        }
        return new Response(
          JSON.stringify(makeOverview("linux", "Debian 13")),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          }
        )
      })
    )

    const result = await collectGlobalTools(createHostStore(), async () =>
      makeOverview("darwin", "macOS")
    )
    expect(result.hosts).toHaveLength(4)

    const [local, linux, oldHost, down] = result.hosts
    expect(local?.reachable).toBe(true)
    expect(local?.overview?.osLabel).toBe("macOS")

    expect(linux?.reachable).toBe(true)
    expect(linux?.error).toBeNull()
    expect(linux?.overview?.osLabel).toBe("Debian 13")

    expect(oldHost?.reachable).toBe(true)
    expect(oldHost?.error).toBe("常用工具接口不存在（可能版本较旧）")
    expect(oldHost?.overview).toBeNull()

    expect(down?.reachable).toBe(false)
    expect(down?.error).toBe("connect refused")
    expect(down?.overview).toBeNull()
  })
})
