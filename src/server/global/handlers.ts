import type { AccountsStore } from "@server/accounts/store"
import { createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import type { DownloadsService } from "@server/downloads/service"
import { getLanScanner, type LanScanController } from "@server/hosts/lan-scan"
import type { HostStore } from "@server/hosts/store"
import type { StoreRepository } from "@server/store/store"
import { globalRoutes } from "@shared/api-contract/routes/global"
import { describeError } from "@shared/format"
import { collectGlobalDataSync, executeGlobalDataSync } from "./data-sync"
import { collectGlobalFeatures } from "./features"
import { collectGlobalFsIndex } from "./fs-index"
import { collectGlobalHardware } from "./hardware"
import {
  type GlobalMenuLayoutStore,
  getGlobalMenuLayoutStore,
  syncMenuLayoutToRemotes,
} from "./menu-layout"
import { collectGlobalNetwork } from "./network"
import { collectGlobalPorts } from "./ports"
import {
  buildLocalSelfDeployBundle,
  collectGlobalSelfDeploy,
  getLatestSelfDeployJob,
  getSelfDeployJob,
  readSelfDeployNodeInfo,
  startSelfDeploySyncJob,
} from "./self-deploy"
import { collectGlobalOverview } from "./service"
import { collectGlobalServices } from "./services"
import { executeGlobalSpeedtest } from "./speedtest"
import { collectGlobalStore } from "./store"
import { collectGlobalTools } from "./tools"

export const createGlobalApp = (
  hostStore: HostStore,
  options?: {
    passwordVaultFileOverride?: string
    lanScanner?: LanScanController
    menuLayoutStore?: GlobalMenuLayoutStore
    downloadsService?: DownloadsService
    accountsStore?: AccountsStore
    storeRepo?: StoreRepository
  }
) => {
  const scanner = options?.lanScanner ?? getLanScanner()
  const menuLayoutStore = options?.menuLayoutStore ?? getGlobalMenuLayoutStore()
  return createDomainApp()
    .openapi(globalRoutes.overview, async (c) => {
      try {
        const result = await collectGlobalOverview(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.hardware, async (c) => {
      try {
        const result = await collectGlobalHardware(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.ports, async (c) => {
      try {
        const result = await collectGlobalPorts(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.services, async (c) => {
      try {
        const result = await collectGlobalServices(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.network, async (c) => {
      try {
        const result = await collectGlobalNetwork(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.features, async (c) => {
      try {
        const result = await collectGlobalFeatures(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.fsIndex, async (c) => {
      try {
        const result = await collectGlobalFsIndex(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.tools, async (c) => {
      try {
        const result = await collectGlobalTools(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.store, async (c) => {
      try {
        const result = await collectGlobalStore(hostStore, options?.storeRepo)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.speedtest, async (c) => {
      try {
        const body = c.req.valid("json")
        const outcome = await executeGlobalSpeedtest(
          hostStore,
          body,
          c.req.raw.signal
        )
        if (outcome.status === 200) {
          return c.json(outcome.data, 200)
        }
        return c.json({ message: outcome.message }, outcome.status)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.selfDeployInfo, async (c) => {
      try {
        const info = await readSelfDeployNodeInfo()
        return c.json(info, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.selfDeployBuild, async (c) => {
      try {
        let target: "single" | "android" | "all" = "single"
        try {
          const body = c.req.valid("json")
          if (body?.target) target = body.target
        } catch {
          // 兼容无 body 的旧调用方，默认构建 single
        }
        const info = await buildLocalSelfDeployBundle(target)
        return c.json(info, 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 409) return c.json(mapped.body, 409)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(globalRoutes.selfDeploy, async (c) => {
      try {
        const result = await collectGlobalSelfDeploy(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.selfDeploySync, async (c) => {
      try {
        const body = c.req.valid("json")
        const job = startSelfDeploySyncJob(hostStore, body)
        return c.json(job, 202)
      } catch (error) {
        const mapped = publicSystemError(error)
        switch (mapped.status) {
          case 400:
            return c.json(mapped.body, 400)
          case 404:
            return c.json(mapped.body, 404)
          case 409:
            return c.json(mapped.body, 409)
          default:
            return c.json(mapped.body, 500)
        }
      }
    })
    .openapi(globalRoutes.selfDeployLatestJob, (c) => {
      return c.json({ job: getLatestSelfDeployJob() }, 200)
    })
    .openapi(globalRoutes.selfDeployJob, (c) => {
      const { jobId } = c.req.valid("param")
      const job = getSelfDeployJob(jobId)
      if (!job) {
        return c.json({ message: "未找到对应的同步任务" }, 404)
      }
      return c.json(job, 200)
    })
    .openapi(globalRoutes.dataSync, async (c) => {
      try {
        const result = await collectGlobalDataSync(hostStore, {
          port: scanner.getPort(),
          passwordVaultFileOverride: options?.passwordVaultFileOverride,
          downloadsService: options?.downloadsService,
          accountsStore: options?.accountsStore,
        })
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.dataSyncExecute, async (c) => {
      try {
        const body = c.req.valid("json")
        const outcome = await executeGlobalDataSync(hostStore, body, {
          port: scanner.getPort(),
          passwordVaultFileOverride: options?.passwordVaultFileOverride,
          downloadsService: options?.downloadsService,
          accountsStore: options?.accountsStore,
        })
        if (outcome.status === 200) {
          return c.json(outcome.data, 200)
        }
        return c.json({ message: outcome.message }, outcome.status)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.menuLayoutGet, (c) => {
      try {
        return c.json({ layout: menuLayoutStore.getLayout() }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.menuLayoutUpdate, async (c) => {
      const body = c.req.valid("json")
      try {
        const layout = menuLayoutStore.saveLayout({
          pinned: body.pinned,
          other: body.other,
        })
        if (body.fromSync) {
          return c.json({ layout, syncedHosts: [], failedHosts: [] }, 200)
        }
        const { syncedHosts, failedHosts } = await syncMenuLayoutToRemotes(
          hostStore,
          layout
        )
        return c.json({ layout, syncedHosts, failedHosts }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
}
