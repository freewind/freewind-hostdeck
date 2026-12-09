import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { contract } from "@shared/api-contract"
import {
  HOST_BEACON_APP,
  HOST_LIMITS,
  validateHostAddress,
} from "@shared/hosts"
import { initServer } from "@ts-rest/express"
import {
  buildLocalHostInfo,
  getLanScanner,
  type LanScanController,
} from "./lan-scan"
import { type HostProbeFn, probeRemoteHost } from "./probe"
import { type HostStore, toRemoteHostSummary } from "./store"

const s = initServer()

export const hostsContract = {
  listHosts: contract.listHosts,
  updateLocalHost: contract.updateLocalHost,
  discoverHosts: contract.discoverHosts,
  getHostBeacon: contract.getHostBeacon,
  getHostSelf: contract.getHostSelf,
  createHost: contract.createHost,
  updateHost: contract.updateHost,
  deleteHost: contract.deleteHost,
  testHostConnection: contract.testHostConnection,
}

export const createHostsRouter = (options: {
  store: HostStore
  lanScanner?: LanScanController
  probe?: HostProbeFn
}) => {
  const { store } = options
  const lanScanner = options.lanScanner ?? getLanScanner()
  const probe = options.probe ?? probeRemoteHost

  return s.router(hostsContract, {
    listHosts: async () => {
      try {
        const local = await buildLocalHostInfo(store, lanScanner.getPort())
        const overview = lanScanner.getOverviewDiscovery(store)
        return {
          status: 200 as const,
          body: {
            local,
            hosts: store.listRemoteHosts().map(toRemoteHostSummary),
            discovered: overview.discovered,
            scannedSubnets: overview.scannedSubnets,
            lastScannedAt: overview.lastScannedAt,
          },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    updateLocalHost: async ({ body }) => {
      try {
        store.updateLocalSettings({
          displayName: body.displayName,
        })
        return {
          status: 200 as const,
          body: await buildLocalHostInfo(store, lanScanner.getPort()),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    discoverHosts: async () => {
      try {
        const result = await lanScanner.scanLan(store)
        return {
          status: 200 as const,
          body: result,
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    getHostBeacon: async () => {
      try {
        const local = store.getLocalSettings()
        return {
          status: 200 as const,
          body: {
            app: HOST_BEACON_APP,
            instanceId: local.instanceId,
            displayName: local.displayName,
            platform: process.platform,
            runtimeToken: lanScanner.getRuntimeToken(),
          },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    getHostSelf: async () => {
      try {
        const local = await buildLocalHostInfo(store, lanScanner.getPort())
        return {
          status: 200 as const,
          body: {
            instanceId: local.instanceId,
            displayName: local.displayName,
            platform: process.platform,
            port: local.port,
            lanIp: local.primaryIp,
          },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    createHost: async ({ body }) => {
      try {
        const addressCheck = validateHostAddress(body.host)
        if (!addressCheck.ok) {
          throw new PublicOperationError(400, addressCheck.message)
        }
        const duplicate = store.findDuplicateRemoteHost(
          addressCheck.value,
          body.port
        )
        if (duplicate) {
          throw new PublicOperationError(
            409,
            `主机 ${addressCheck.value}:${body.port} 已存在（${duplicate.name}）`
          )
        }
        if (store.countRemoteHosts() >= HOST_LIMITS.maxRemoteHosts) {
          throw new PublicOperationError(
            400,
            `最多只能配置 ${HOST_LIMITS.maxRemoteHosts} 台远程主机`
          )
        }
        const created = store.createRemoteHost({
          name: body.name,
          host: addressCheck.value,
          port: body.port,
          password: body.password ?? "",
          source: body.source ?? "manual",
          instanceId: body.instanceId ?? null,
          enabled: body.enabled ?? true,
        })
        return {
          status: 201 as const,
          body: toRemoteHostSummary(created),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    updateHost: async ({ params, body }) => {
      try {
        const current = store.getRemoteHostById(params.hostId)
        if (!current) {
          throw new PublicOperationError(404, "目标主机不存在")
        }
        let nextHost = current.host
        if (body.host !== undefined) {
          const check = validateHostAddress(body.host)
          if (!check.ok) {
            throw new PublicOperationError(400, check.message)
          }
          nextHost = check.value
        }
        const nextPort = body.port ?? current.port
        const duplicate = store.findDuplicateRemoteHost(
          nextHost,
          nextPort,
          current.id
        )
        if (duplicate) {
          throw new PublicOperationError(
            409,
            `主机 ${nextHost}:${nextPort} 已被「${duplicate.name}」占用`
          )
        }
        const updated = store.updateRemoteHost(params.hostId, {
          name: body.name,
          host: nextHost,
          port: nextPort,
          password: body.password,
          enabled: body.enabled,
          position: body.position,
        })
        if (!updated) {
          throw new PublicOperationError(404, "目标主机不存在")
        }
        return {
          status: 200 as const,
          body: toRemoteHostSummary(updated),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    deleteHost: async ({ params }) => {
      try {
        const removed = store.deleteRemoteHost(params.hostId)
        if (!removed) {
          throw new PublicOperationError(404, "目标主机不存在")
        }
        return {
          status: 200 as const,
          body: { message: "已删除远程主机" },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    testHostConnection: async ({ body }) => {
      try {
        if ("hostId" in body) {
          const existing = store.getRemoteHostById(body.hostId)
          if (!existing) {
            throw new PublicOperationError(404, "目标主机不存在")
          }
          const result = await probe({
            host: existing.host,
            port: existing.port,
            password: existing.password,
          })
          return { status: 200 as const, body: result }
        }

        const addressCheck = validateHostAddress(body.host)
        if (!addressCheck.ok) {
          throw new PublicOperationError(400, addressCheck.message)
        }
        let password = body.password ?? ""
        if (!password && body.existingHostId) {
          const existing = store.getRemoteHostById(body.existingHostId)
          if (existing) password = existing.password
        }
        const result = await probe({
          host: addressCheck.value,
          port: body.port,
          password,
        })
        return { status: 200 as const, body: result }
      } catch (error) {
        return publicSystemError(error)
      }
    },
  })
}
