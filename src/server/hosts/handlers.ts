import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { contract } from "@shared/api-contract"
import {
  HOST_LIMITS,
  isConnectableLanIpv4,
  normalizeIpAddress,
  validateHostAddress,
} from "@shared/hosts"
import { initServer } from "@ts-rest/express"
import {
  buildLocalHostInfo,
  collectNetworkInterfaceCandidates,
  getMdnsManager,
  type MdnsPortController,
} from "./mdns"
import { type HostProbeFn, probeRemoteHost } from "./probe"
import { type HostStore, toRemoteHostSummary } from "./store"

const s = initServer()

export const hostsContract = {
  listHosts: contract.listHosts,
  updateLocalHost: contract.updateLocalHost,
  discoverHosts: contract.discoverHosts,
  getHostSelf: contract.getHostSelf,
  createHost: contract.createHost,
  updateHost: contract.updateHost,
  deleteHost: contract.deleteHost,
  testHostConnection: contract.testHostConnection,
}

export const createHostsRouter = (options: {
  store: HostStore
  mdns?: MdnsPortController
  probe?: HostProbeFn
}) => {
  const { store } = options
  const mdns = options.mdns ?? getMdnsManager()
  const probe = options.probe ?? probeRemoteHost

  return s.router(hostsContract, {
    listHosts: async () => {
      try {
        return {
          status: 200 as const,
          body: {
            local: buildLocalHostInfo(store, mdns.getPort()),
            hosts: store.listRemoteHosts().map(toRemoteHostSummary),
            discovered: mdns.listDiscovered(store),
          },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    updateLocalHost: async ({ body }) => {
      try {
        let preferredIp = body.mdnsPreferredIp
        if (preferredIp !== undefined && preferredIp !== null) {
          const normalized = normalizeIpAddress(preferredIp)
          if (!normalized) {
            preferredIp = null
          } else {
            if (!isConnectableLanIpv4(normalized)) {
              throw new PublicOperationError(
                400,
                "指定的广播 IP 不是可连接的局域网 IPv4 地址"
              )
            }
            const available = collectNetworkInterfaceCandidates().some(
              (item) =>
                !item.internal &&
                item.family === "IPv4" &&
                normalizeIpAddress(item.address) === normalized
            )
            if (!available) {
              throw new PublicOperationError(
                400,
                `本机当前不存在网卡地址 ${normalized}`
              )
            }
            preferredIp = normalized
          }
        }
        store.updateLocalSettings({
          displayName: body.displayName,
          mdnsEnabled: body.mdnsEnabled,
          mdnsPreferredIp: preferredIp,
        })
        mdns.syncPublish(store)
        return {
          status: 200 as const,
          body: buildLocalHostInfo(store, mdns.getPort()),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    discoverHosts: async () => {
      try {
        const discovered = await mdns.refreshDiscovery(store)
        return {
          status: 200 as const,
          body: { discovered },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    getHostSelf: async () => {
      try {
        const local = buildLocalHostInfo(store, mdns.getPort())
        return {
          status: 200 as const,
          body: {
            instanceId: local.instanceId,
            displayName: local.displayName,
            platform: process.platform,
            port: local.port,
            registeredIp: local.registeredIp,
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
          mdnsId: body.mdnsId ?? null,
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
