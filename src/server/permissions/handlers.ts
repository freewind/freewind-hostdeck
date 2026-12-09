import { createReadStream, statSync } from "node:fs"
import {
  type AppHono,
  createDomainApp,
  respondCommonError,
  streamToWebResponse,
} from "@server/common/hono"
import { permissionsRoutes } from "@shared/api-contract/routes/permissions"
import { ApiPath } from "@shared/api-path"
import {
  clearOutdatedBatchAction,
  openPermissionPanelAction,
  resetAllPermissionsAction,
  resetSinglePermissionAction,
  resolveAppIconPngPath,
  revealPermissionTargetAction,
} from "./actions"
import { scanPermissionMatrix } from "./scanner"

export type PermissionsService = {
  getMatrix: typeof scanPermissionMatrix
  openPanel: typeof openPermissionPanelAction
  revealTarget: typeof revealPermissionTargetAction
  resetSingle: typeof resetSinglePermissionAction
  resetAll: typeof resetAllPermissionsAction
  clearOutdated: typeof clearOutdatedBatchAction
  resolveIconPng: typeof resolveAppIconPngPath
}

const defaultService: PermissionsService = {
  getMatrix: scanPermissionMatrix,
  openPanel: openPermissionPanelAction,
  revealTarget: revealPermissionTargetAction,
  resetSingle: resetSinglePermissionAction,
  resetAll: resetAllPermissionsAction,
  clearOutdated: clearOutdatedBatchAction,
  resolveIconPng: resolveAppIconPngPath,
}

export const createPermissionsApp = (
  service: PermissionsService = defaultService
) =>
  createDomainApp()
    .openapi(permissionsRoutes.getPermissionMatrix, async (c) => {
      try {
        return c.json(await service.getMatrix(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(permissionsRoutes.openPermissionPanel, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.openPanel(body), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(permissionsRoutes.revealPermissionTarget, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.revealTarget(body.path), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(permissionsRoutes.resetPermission, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.resetSingle(body.perm, body.bundleId), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(permissionsRoutes.resetAllPermissions, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.resetAll(body.bundleId), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(permissionsRoutes.clearOutdatedPermissions, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.clearOutdated(body.targets), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })

export const registerPermissionIconEndpoint = (
  app: AppHono,
  service: PermissionsService = defaultService
): void => {
  app.get(ApiPath.permissionsIcon, async (c) => {
    const rawPath = c.req.query("path") ?? ""
    if (!rawPath) {
      return c.json({ message: "缺少 path 参数" }, 400)
    }
    const pngPath = await service.resolveIconPng(rawPath)
    if (!pngPath) {
      return c.json({ message: "未找到应用图标" }, 404)
    }
    const stat = statSync(pngPath)
    return streamToWebResponse(createReadStream(pngPath), 200, {
      "Content-Type": "image/png",
      "Content-Length": String(stat.size),
      "Cache-Control": "private, max-age=3600",
    })
  })
}
