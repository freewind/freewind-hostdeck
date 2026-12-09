import { createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { resetControllerTarget } from "@server/flclash/discovery"
import { serverConfigRoutes } from "@shared/api-contract/routes/server-config"
import { buildServerConfigResponse } from "./service"
import { getServerConfigStore, type ServerConfigStore } from "./store"

export const createServerConfigApp = (
  store: ServerConfigStore = getServerConfigStore()
) =>
  createDomainApp()
    .openapi(serverConfigRoutes.getServerConfig, (c) => {
      try {
        return c.json(buildServerConfigResponse(store), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(serverConfigRoutes.updateServerConfig, (c) => {
      const body = c.req.valid("json")
      try {
        store.updateConfig(body)
        // 配置变更后清掉 FlClash/Mihomo 目标探测缓存，使新地址与密钥立即生效。
        resetControllerTarget()
        return c.json(buildServerConfigResponse(store), 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        return c.json(mapped.body, mapped.status === 400 ? 400 : 500)
      }
    })
