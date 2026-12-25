import type { HostSyncSnapshot } from "@shared/api-contract"
import { HostSyncSnapshotSchema } from "@shared/api-contract/schemas/hosts"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl } from "@shared/hosts"
import { buildLocalHostInfo } from "./lan-scan"
import { fetchHostWithRelay } from "./relay"
import type { HostStore } from "./store"

const SYNC_TIMEOUT_MS = 4_000

const getLocalAddressInfo = async (store: HostStore, port: number) => {
  const local = await buildLocalHostInfo(store, port)
  const localAddresses = new Set(
    local.interfaces.map((item) => `${item.address}:${port}`)
  )
  const primary = local.primaryIp ? { host: local.primaryIp, port } : null
  return { primary, localAddresses }
}

export const buildLocalSyncSnapshot = async (
  store: HostStore,
  port: number
): Promise<HostSyncSnapshot> => {
  const { primary } = await getLocalAddressInfo(store, port)
  return store.buildSyncSnapshot(primary)
}

export const applyIncomingSyncSnapshot = async (
  store: HostStore,
  port: number,
  snapshot: HostSyncSnapshot
): Promise<{ applied: boolean; version: number }> => {
  const { localAddresses } = await getLocalAddressInfo(store, port)
  return store.applySyncSnapshot(snapshot, localAddresses)
}

/** 将本机最新整份配置推送给所有启用的远程主机；单台失败不阻塞本地操作。 */
export const pushSyncSnapshot = async (
  store: HostStore,
  port: number,
  targets?: readonly { name: string; host: string; port: number }[]
): Promise<void> => {
  try {
    const snapshot = await buildLocalSyncSnapshot(store, port)
    const remotes =
      targets ?? store.listRemoteHosts().filter((item) => item.enabled)
    if (remotes.length === 0) return

    const body = JSON.stringify(snapshot)
    const settled = await Promise.allSettled(
      remotes.map(async (remote) => {
        const url = buildProxyTargetUrl(
          remote.host,
          remote.port,
          ApiPath.hostsSync
        )
        const { response } = await fetchHostWithRelay(store, url, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          timeoutMs: SYNC_TIMEOUT_MS,
        })
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }
        return remote.name
      })
    )

    const failed = settled
      .map((result, idx) =>
        result.status === "rejected" ? (remotes[idx]?.name ?? "unknown") : null
      )
      .filter((name): name is string => name !== null)
    if (failed.length > 0) {
      console.warn(
        `[hostdeck] 主机配置同步（v${snapshot.version}）未送达：${failed.join("、")}`
      )
    }
  } catch (error) {
    console.warn(
      "[hostdeck] 主机配置推送失败：",
      error instanceof Error ? error.message : String(error)
    )
  }
}

/**
 * 启动后向各启用主机拉取配置快照：
 * - 若发现版本号更高的快照，整份覆盖本地；
 * - 若本地版本高于某些在线节点，顺手推给这些落后节点。
 */
export const reconcileSyncWithPeers = async (
  store: HostStore,
  port: number
): Promise<void> => {
  try {
    const remotes = store.listRemoteHosts().filter((item) => item.enabled)
    if (remotes.length === 0) return

    const settled = await Promise.allSettled(
      remotes.map(async (remote) => {
        const url = buildProxyTargetUrl(
          remote.host,
          remote.port,
          ApiPath.hostsSync
        )
        const { response } = await fetchHostWithRelay(store, url, {
          method: "GET",
          timeoutMs: SYNC_TIMEOUT_MS,
        })
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }
        const parsed = HostSyncSnapshotSchema.safeParse(await response.json())
        if (!parsed.success) {
          throw new Error("无效的同步快照格式")
        }
        return { remote, snapshot: parsed.data }
      })
    )

    const reachable = settled
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value)
    if (reachable.length === 0) return

    let best: HostSyncSnapshot | null = null
    for (const item of reachable) {
      if (!best || item.snapshot.version > best.version) {
        best = item.snapshot
      }
    }

    let currentVersion = store.getSyncVersion()
    if (best && best.version > currentVersion) {
      const applied = await applyIncomingSyncSnapshot(store, port, best)
      currentVersion = applied.version
      if (applied.applied) {
        console.log(`[hostdeck] 启动同步已应用远端配置（v${applied.version}）`)
      }
    }

    const lagging = reachable
      .filter((item) => item.snapshot.version < currentVersion)
      .map((item) => item.remote)
    if (lagging.length > 0) {
      await pushSyncSnapshot(store, port, lagging)
    }
  } catch (error) {
    console.warn(
      "[hostdeck] 启动主机配置追齐失败：",
      error instanceof Error ? error.message : String(error)
    )
  }
}
