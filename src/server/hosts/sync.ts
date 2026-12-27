import type { HostSyncSnapshot } from "@shared/api-contract"
import { buildLocalHostInfo } from "./lan-scan"
import { computeHostConfigDigest, type HostStore } from "./store"

export { computeHostConfigDigest }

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
  snapshot: HostSyncSnapshot,
  expectedDigest: string
) => {
  const { primary, localAddresses } = await getLocalAddressInfo(store, port)
  return store.applySyncSnapshot(
    snapshot,
    localAddresses,
    expectedDigest,
    primary
  )
}
