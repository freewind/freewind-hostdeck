import { createDomainApp, type respondPublicError } from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { hostsRoutes } from "@shared/api-contract/routes/hosts"
import { ApiPath } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  HOST_BEACON_APP,
  HOST_LIMITS,
  validateHostAddress,
} from "@shared/hosts"
import {
  buildLocalHostInfo,
  getLanScanner,
  type LanScanController,
} from "./lan-scan"
import { type HostProbeFn, probeRemoteHost } from "./probe"
import { fetchHostWithRelay } from "./relay"
import { type HostStore, toRemoteHostSummary } from "./store"
import {
  applyIncomingSyncSnapshot,
  buildLocalSyncSnapshot,
  pushSyncSnapshot,
} from "./sync"

const respondHostError = (
  c: Parameters<typeof respondPublicError>[0],
  error: unknown
) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
      return c.json(mapped.body, 409)
    case 403:
    case 500:
      return c.json(mapped.body, 500)
  }
}

export const createHostsApp = (options: {
  store: HostStore
  lanScanner?: LanScanController
  probe?: HostProbeFn
}) => {
  const { store } = options
  const lanScanner = options.lanScanner ?? getLanScanner()
  const probe = options.probe ?? probeRemoteHost

  return createDomainApp()
    .openapi(hostsRoutes.listHosts, async (c) => {
      try {
        const local = await buildLocalHostInfo(store, lanScanner.getPort())
        const overview = lanScanner.getOverviewDiscovery(store)
        return c.json(
          {
            local,
            hosts: store.listRemoteHosts().map(toRemoteHostSummary),
            hostOrder: store.getHostOrder(),
            discovered: overview.discovered,
            scannedSubnets: overview.scannedSubnets,
            lastScannedAt: overview.lastScannedAt,
          },
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(hostsRoutes.updateLocalHost, async (c) => {
      const body = c.req.valid("json")
      try {
        store.updateLocalSettings({
          displayName: body.displayName,
          expiresAt: body.expiresAt,
          icon: body.icon,
          iconColor: body.iconColor,
          networkKind: body.networkKind,
        })
        store.bumpSyncVersion()
        void pushSyncSnapshot(store, lanScanner.getPort())
        return c.json(
          await buildLocalHostInfo(store, lanScanner.getPort()),
          200
        )
      } catch (error) {
        return respondHostError(c, error)
      }
    })
    .openapi(hostsRoutes.updateHostOrder, async (c) => {
      const body = c.req.valid("json")
      try {
        const order = store.applyHostOrder(body.order)
        const syncedHosts: string[] = []
        const failedHosts: { name: string; reason: string }[] = []

        if (!body.fromSync) {
          store.bumpSyncVersion()
          void pushSyncSnapshot(store, lanScanner.getPort())
          const remotes = store.listRemoteHosts().filter((item) => item.enabled)
          const settled = await Promise.allSettled(
            remotes.map(async (remote) => {
              const url = buildProxyTargetUrl(
                remote.host,
                remote.port,
                ApiPath.hostsOrder
              )
              const { response: res } = await fetchHostWithRelay(store, url, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ order, fromSync: true }),
                timeoutMs: 4_000,
              })
              if (!res.ok) {
                throw new Error(
                  res.status === 404
                    ? "版本较旧，不支持排序同步"
                    : `HTTP ${res.status}`
                )
              }
              return remote.name
            })
          )
          for (const [index, result] of settled.entries()) {
            const remote = remotes[index]
            if (!remote) continue
            if (result.status === "fulfilled") {
              syncedHosts.push(remote.name)
            } else {
              const reason =
                result.reason instanceof Error
                  ? result.reason.name === "TimeoutError" ||
                    result.reason.name === "AbortError"
                    ? "连接超时"
                    : result.reason.message
                  : "同步失败"
              failedHosts.push({ name: remote.name, reason })
            }
          }
        }

        return c.json({ order, syncedHosts, failedHosts }, 200)
      } catch (error) {
        return respondHostError(c, error)
      }
    })
    .openapi(hostsRoutes.getHostSync, async (c) => {
      try {
        return c.json(
          await buildLocalSyncSnapshot(store, lanScanner.getPort()),
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(hostsRoutes.putHostSync, async (c) => {
      const body = c.req.valid("json")
      try {
        const result = await applyIncomingSyncSnapshot(
          store,
          lanScanner.getPort(),
          body
        )
        return c.json(result, 200)
      } catch (error) {
        return respondHostError(c, error)
      }
    })
    .openapi(hostsRoutes.discoverHosts, async (c) => {
      try {
        const result = await lanScanner.scanLan(store)
        return c.json(result, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(hostsRoutes.getHostBeacon, (c) => {
      try {
        const local = store.getLocalSettings()
        return c.json(
          {
            app: HOST_BEACON_APP,
            instanceId: local.instanceId,
            displayName: local.displayName,
            platform: process.platform,
            runtimeToken: lanScanner.getRuntimeToken(),
          },
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(hostsRoutes.getHostSelf, async (c) => {
      try {
        const local = await buildLocalHostInfo(store, lanScanner.getPort())
        return c.json(
          {
            instanceId: local.instanceId,
            displayName: local.displayName,
            platform: process.platform,
            port: local.port,
            lanIp: local.primaryIp,
          },
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(hostsRoutes.createHost, (c) => {
      const body = c.req.valid("json")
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
          source: body.source ?? "manual",
          instanceId: body.instanceId ?? null,
          enabled: body.enabled ?? true,
          expiresAt: body.expiresAt ?? null,
          icon: body.icon ?? null,
          iconColor: body.iconColor ?? null,
          networkKind: body.networkKind ?? null,
        })
        store.bumpSyncVersion()
        void pushSyncSnapshot(store, lanScanner.getPort())
        return c.json(toRemoteHostSummary(created), 201)
      } catch (error) {
        return respondHostError(c, error)
      }
    })
    .openapi(hostsRoutes.updateHost, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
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
          enabled: body.enabled,
          position: body.position,
          expiresAt: body.expiresAt,
          icon: body.icon,
          iconColor: body.iconColor,
          networkKind: body.networkKind,
        })
        if (!updated) {
          throw new PublicOperationError(404, "目标主机不存在")
        }
        store.bumpSyncVersion()
        void pushSyncSnapshot(store, lanScanner.getPort())
        return c.json(toRemoteHostSummary(updated), 200)
      } catch (error) {
        return respondHostError(c, error)
      }
    })
    .openapi(hostsRoutes.deleteHost, (c) => {
      const params = c.req.valid("param")
      try {
        const removed = store.deleteRemoteHost(params.hostId)
        if (!removed) {
          throw new PublicOperationError(404, "目标主机不存在")
        }
        store.bumpSyncVersion()
        void pushSyncSnapshot(store, lanScanner.getPort())
        return c.json({ message: "已删除远程主机" }, 200)
      } catch (error) {
        return respondHostError(c, error)
      }
    })
    .openapi(hostsRoutes.testHostConnection, async (c) => {
      const body = c.req.valid("json")
      try {
        if ("hostId" in body) {
          const existing = store.getRemoteHostById(body.hostId)
          if (!existing) {
            throw new PublicOperationError(404, "目标主机不存在")
          }
          const result = await probe(
            {
              host: existing.host,
              port: existing.port,
            },
            store
          )
          return c.json(result, 200)
        }

        const addressCheck = validateHostAddress(body.host)
        if (!addressCheck.ok) {
          throw new PublicOperationError(400, addressCheck.message)
        }
        const result = await probe(
          {
            host: addressCheck.value,
            port: body.port,
          },
          store
        )
        return c.json(result, 200)
      } catch (error) {
        return respondHostError(c, error)
      }
    })
}
