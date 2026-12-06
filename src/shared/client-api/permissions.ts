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
import { apiClient, unwrap } from "./client"
import { resolveTargetApiPath } from "./host-target"

export const fetchPermissionMatrix = async (options?: {
  signal?: AbortSignal
}): Promise<PermissionMatrixResponse> =>
  unwrap<PermissionMatrixResponse>(
    await apiClient.getPermissionMatrix({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const openPermissionPanel = async (
  body: OpenPermissionPanelBody
): Promise<OpenPermissionPanelResponse> =>
  unwrap<OpenPermissionPanelResponse>(
    await apiClient.openPermissionPanel({ body })
  )

export const revealPermissionTarget = async (
  body: RevealPermissionTargetBody
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(await apiClient.revealPermissionTarget({ body }))

export const resetPermission = async (
  body: ResetPermissionBody
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(await apiClient.resetPermission({ body }))

export const resetAllPermissions = async (
  body: ResetAllPermissionsBody
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(await apiClient.resetAllPermissions({ body }))

export const clearOutdatedPermissions = async (
  body: ClearOutdatedPermissionsBody
): Promise<ClearOutdatedPermissionsResponse> =>
  unwrap<ClearOutdatedPermissionsResponse>(
    await apiClient.clearOutdatedPermissions({ body })
  )

/** 经代理/同源路径读取应用图标 PNG，供 <img> 直接展示。 */
export const permissionIconUrl = (appPath: string): string =>
  resolveTargetApiPath(
    `${ApiPath.permissionsIcon}?path=${encodeURIComponent(appPath)}`
  )
