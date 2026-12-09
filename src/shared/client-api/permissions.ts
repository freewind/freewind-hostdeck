import type {
  ActionResponse,
  ClearOutdatedPermissionsBody,
  ClearOutdatedPermissionsResponse,
  OpenPermissionPanelBody,
  OpenPermissionPanelResponse,
  PermissionMatrixResponse,
  ResetAllPermissionsBody,
  ResetPermissionBody,
  RevealPermissionTargetBody,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, unwrapResponse } from "./client"
import { resolveTargetApiPath } from "./host-target"

const permissionsApi = createDomainClient<"permissions">()

export const fetchPermissionMatrix = async (options?: {
  signal?: AbortSignal
}): Promise<PermissionMatrixResponse> =>
  unwrapResponse<PermissionMatrixResponse>(
    await permissionsApi.api.permissions.matrix.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const openPermissionPanel = async (
  body: OpenPermissionPanelBody
): Promise<OpenPermissionPanelResponse> =>
  unwrapResponse<OpenPermissionPanelResponse>(
    await permissionsApi.api.permissions["open-panel"].$post({ json: body })
  )

export const revealPermissionTarget = async (
  body: RevealPermissionTargetBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await permissionsApi.api.permissions.reveal.$post({ json: body })
  )

export const resetPermission = async (
  body: ResetPermissionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await permissionsApi.api.permissions.reset.$post({ json: body })
  )

export const resetAllPermissions = async (
  body: ResetAllPermissionsBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await permissionsApi.api.permissions["reset-all"].$post({ json: body })
  )

export const clearOutdatedPermissions = async (
  body: ClearOutdatedPermissionsBody
): Promise<ClearOutdatedPermissionsResponse> =>
  unwrapResponse<ClearOutdatedPermissionsResponse>(
    await permissionsApi.api.permissions["clear-outdated"].$post({
      json: body,
    })
  )

/** 经代理/同源路径读取应用图标 PNG，供 <img> 直接展示。 */
export const permissionIconUrl = (appPath: string): string =>
  resolveTargetApiPath(
    `${ApiPath.permissionsIcon}?path=${encodeURIComponent(appPath)}`
  )
