import { createDomainApp, type respondPublicError } from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { hostsRoutes } from "@shared/api-contract/routes/hosts"
import {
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
import { type HostStore, toRemoteHostSummary } from "./store"
import { applyIncomingSyncSnapshot, buildLocalSyncSnapshot } from "./sync"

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

const HOSTS_STATUS_CACHE_TTL_MS = 10_000
const HOSTS_STATUS_PROBE_TIMEOUT_MS = 2_000

export const createHostsApp = (options: {
  store: HostStore
  lanScanner?: LanScanController
  probe?: HostProbeFn
}) => {
  const { store } = options
  const lanScanner = options.lanScanner ?? getLanScanner()
  const probe = options.probe ?? probeRemoteHost
  let statusCache: {
    key: string
    at: number
    payload: {
      checkedAt: number
      localPlatform: string
      hosts: Array<{
        id: string
        reachable: boolean
        latencyMs: number | null
        platform: string | null
      }>
    }
  } | null = null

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
    .openapi(hostsRoutes.getHostsStatus, async (c) => {
      try {
        const enabledRemotes = store
          .listRemoteHosts()
          .filter((item) => item.enabled)
        const cacheKey = enabledRemotes
          .map((item) => `${item.id}:${item.host}:${item.port}`)
          .join("|")
        if (
          statusCache &&
          statusCache.key === cacheKey &&
          Date.now() - statusCache.at < HOSTS_STATUS_CACHE_TTL_MS
        ) {
          return c.json(statusCache.payload, 200)
        }
        const statuses = await Promise.all(
          enabledRemotes.map(async (remote) => {
            const result = await probe(
              {
                host: remote.host,
                port: remote.port,
                timeoutMs: HOSTS_STATUS_PROBE_TIMEOUT_MS,
              },
              store
            )
            return {
              id: remote.id,
              reachable: result.reachable,
              latencyMs: result.latencyMs,
              platform: result.platform,
            }
          })
        )
        const payload = {
          checkedAt: Date.now(),
          localPlatform: process.platform,
          hosts: statuses,
        }
        statusCache = { key: cacheKey, at: Date.now(), payload }
        return c.json(payload, 200)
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
        if (!body.fromSync) {
          store.bumpSyncVersion()
        }
        return c.json({ order, syncedHosts: [], failedHosts: [] }, 200)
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
          body.snapshot,
          body.expectedDigest
        )
        if (!result.ok) {
          return c.json(
            { message: result.message, digest: result.digest },
            result.status
          )
        }
        return c.json(
          {
            applied: result.applied,
            version: result.version,
            digest: result.digest,
            previousDigest: result.previousDigest,
          },
          200
        )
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
