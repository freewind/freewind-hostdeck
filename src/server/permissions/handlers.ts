import { publicSystemError } from "@server/common/public-error"
import { contract } from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { initServer } from "@ts-rest/express"
import type express from "express"
import {
  clearOutdatedBatchAction,
  openPermissionPanelAction,
  resetAllPermissionsAction,
  resetSinglePermissionAction,
  resolveAppIconPngPath,
  revealPermissionTargetAction,
} from "./actions"
import { scanPermissionMatrix } from "./scanner"

const s = initServer()

export const permissionsContract = {
  getPermissionMatrix: contract.getPermissionMatrix,
  openPermissionPanel: contract.openPermissionPanel,
  revealPermissionTarget: contract.revealPermissionTarget,
  resetPermission: contract.resetPermission,
  resetAllPermissions: contract.resetAllPermissions,
  clearOutdatedPermissions: contract.clearOutdatedPermissions,
}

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

export const createPermissionsRouter = (
  service: PermissionsService = defaultService
) =>
  s.router(permissionsContract, {
    getPermissionMatrix: async () => {
      try {
        return { status: 200 as const, body: await service.getMatrix() }
      } catch (error) {
        return publicSystemError(error)
      }
    },
    openPermissionPanel: async ({ body }) => {
      try {
        return { status: 200 as const, body: await service.openPanel(body) }
      } catch (error) {
        return publicSystemError(error)
      }
    },
    revealPermissionTarget: async ({ body }) => {
      try {
        return {
          status: 200 as const,
          body: await service.revealTarget(body.path),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },
    resetPermission: async ({ body }) => {
      try {
        return {
          status: 200 as const,
          body: await service.resetSingle(body.perm, body.bundleId),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },
    resetAllPermissions: async ({ body }) => {
      try {
        return {
          status: 200 as const,
          body: await service.resetAll(body.bundleId),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },
    clearOutdatedPermissions: async ({ body }) => {
      try {
        return {
          status: 200 as const,
          body: await service.clearOutdated(body.targets),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },
  })

export const registerPermissionIconEndpoint = (
  app: express.Express,
  service: PermissionsService = defaultService
): void => {
  app.get(ApiPath.permissionsIcon, async (request, response) => {
    const rawPath =
      typeof request.query.path === "string" ? request.query.path : ""
    if (!rawPath) {
      response.status(400).json({ message: "缺少 path 参数" })
      return
    }
    const pngPath = await service.resolveIconPng(rawPath)
    if (!pngPath) {
      response.status(404).json({ message: "未找到应用图标" })
      return
    }
    response.setHeader("Cache-Control", "private, max-age=3600")
    response.sendFile(pngPath)
  })
}
