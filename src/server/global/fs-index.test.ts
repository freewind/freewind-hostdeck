import type {
  CliConfig,
  CliMountsResponse,
  CliStatusResponse,
  FreewindFsIndexClient,
} from "@server/fs-index/client"
import type { HostStore } from "@server/hosts/store"
import { afterEach, describe, expect, it, vi } from "vitest"
import { collectGlobalFsIndex } from "./fs-index"

const mockStatus: CliStatusResponse = {
  ready: true,
  data_dir: "/tmp/fs-index",
  index_path: "/tmp/fs-index/index.db",
  config_path: "/tmp/fs-index/config.toml",
  platform: "darwin",
  built_at_ms: 1_700_000_000_000,
  updated_at_ms: 1_700_000_010_000,
  roots: ["/Users/demo"],
  dir_count: 10,
  file_count: 100,
  total_size: 4096,
  total_allocated_size: 8192,
  index_size_bytes: 2048,
  incremental_capable: true,
  incremental_reason: null,
  skipped_count: 0,
  skipped_paths: [],
  freshness: "fresh",
  stale: false,
  stale_reason: null,
  updating: false,
  age_ms: 1000,
  config_roots: ["/Users/demo"],
  config_roots_changed: false,
  config_exclude_changed: false,
  pending_mounts_count: 1,
  blocked_mounts_count: 1,
}

const mockConfig: CliConfig = {
  roots: ["/Users/demo"],
  exclude: "node_modules\n.cache\n",
  respect_gitignore: true,
  workers: 0,
  default_search_limit: 50,
  allow_mounts: ["/Volumes/Work"],
  deny_mounts: [],
}

const mockMounts: CliMountsResponse = {
  mounts: [
    {
      id: "uuid:1234",
      path: "/Volumes/Work",
      source: "/dev/disk4s1",
      fstype: "apfs",
      is_local: true,
      uuid: "1234",
      dev: 1,
      category: "external",
      decision: "allow",
      mounted: true,
      indexed: true,
      reason: "allowed",
    },
    {
      id: "path:/Volumes/Cloud",
      path: "/Volumes/Cloud",
      source: "rclone",
      fstype: "macfuse",
      is_local: false,
      uuid: null,
      dev: 2,
      category: "fuse",
      decision: "pending",
      mounted: true,
      indexed: false,
      reason: "default_deny",
    },
  ],
  pending_count: 1,
  allowed_count: 1,
  denied_count: 0,
}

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
        id: "h-down",
        name: "down-box",
        host: "10.0.0.3",
        port: 51510,
        enabled: true,
      },
    ],
    sortWithLocal: <T>(items: T[]) => items,
  }) as unknown as HostStore

describe("collectGlobalFsIndex", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("聚合本机与远端索引状态、exclude 规则和挂载点，并隔离单接口失败", async () => {
    const localClient = {
      status: vi.fn().mockResolvedValue(mockStatus),
      getConfig: vi.fn().mockResolvedValue(mockConfig),
      listMounts: vi.fn().mockResolvedValue(mockMounts),
    } as unknown as FreewindFsIndexClient

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.includes("10.0.0.3")) {
          const err = new Error("connect refused")
          err.name = "TypeError"
          throw err
        }
        if (url.endsWith("/api/fs-index/status")) {
          return new Response(
            JSON.stringify({
              ready: true,
              dataDir: "/var/lib/fs-index",
              indexPath: "/var/lib/fs-index/index.db",
              configPath: "/etc/fs-index/config.toml",
              platform: "linux",
              builtAt: 1_700_000_000,
              updatedAt: 1_700_000_020,
              roots: ["/home/demo"],
              dirCount: 5,
              fileCount: 42,
              totalSize: 1024,
              totalAllocatedSize: 2048,
              indexSizeBytes: 512,
              incrementalCapable: false,
              incrementalReason: null,
              skippedCount: 0,
              skippedPaths: [],
              freshness: "fresh",
              stale: false,
              staleReason: null,
              updating: false,
              ageMs: 500,
              configRoots: ["/home/demo"],
              configRootsChanged: false,
              cursorEventId: null,
              currentEventId: null,
              eventLag: null,
              watchInstalled: false,
              watchRunning: false,
              watchPid: null,
              syncProgress: null,
              configExcludeChanged: false,
              pendingMountsCount: 0,
              blockedMountsCount: 0,
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        }
        if (url.endsWith("/api/fs-index/settings")) {
          return new Response(
            JSON.stringify({
              roots: ["/home/demo"],
              exclude: "node_modules\ntarget\n",
              respectGitignore: false,
              workers: 4,
              defaultSearchLimit: 100,
              allowMounts: [],
              denyMounts: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        }
        return new Response("not found", { status: 404 })
      })
    )

    const result = await collectGlobalFsIndex(createHostStore(), localClient)
    expect(result.hosts).toHaveLength(3)

    const [local, linux, down] = result.hosts
    expect(local?.reachable).toBe(true)
    expect(local?.settings?.exclude).toBe("node_modules\n.cache\n")
    expect(local?.mounts?.pendingCount).toBe(1)
    expect(local?.mounts?.mounts).toHaveLength(2)

    expect(linux?.reachable).toBe(true)
    expect(linux?.error).toBeNull()
    expect(linux?.status?.platform).toBe("linux")
    expect(linux?.mounts).toBeNull()
    expect(linux?.warnings).toEqual(["挂载点接口不存在（可能版本较旧）"])

    expect(down?.reachable).toBe(false)
    expect(down?.error).toBe("connect refused")
    expect(down?.warnings).toEqual([])
  })
})
