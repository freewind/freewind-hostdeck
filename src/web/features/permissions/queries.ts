import type {
  ClearOutdatedPermissionsBody,
  OpenPermissionPanelBody,
  ResetAllPermissionsBody,
  ResetPermissionBody,
  RevealPermissionTargetBody,
} from "@shared/api-contract"
import {
  clearOutdatedPermissions,
  fetchPermissionMatrix,
  openPermissionPanel,
  resetAllPermissions,
  resetPermission,
  revealPermissionTarget,
} from "@shared/client-api"
import { useMutation, useQuery } from "@tanstack/react-query"

export const permissionsKeys = {
  matrix: ["permissions", "matrix"] as const,
}

export const usePermissionMatrixQuery = () =>
  useQuery({
    queryKey: permissionsKeys.matrix,
    queryFn: ({ signal }) => fetchPermissionMatrix({ signal }),
    staleTime: 30_000,
    retry: false,
  })

export const useOpenPermissionPanel = () =>
  useMutation({
    mutationFn: (body: OpenPermissionPanelBody) => openPermissionPanel(body),
  })

export const useRevealPermissionTarget = () =>
  useMutation({
    mutationFn: (body: RevealPermissionTargetBody) =>
      revealPermissionTarget(body),
  })

export const useResetPermission = () =>
  useMutation({
    mutationFn: (body: ResetPermissionBody) => resetPermission(body),
  })

export const useResetAllPermissions = () =>
  useMutation({
    mutationFn: (body: ResetAllPermissionsBody) => resetAllPermissions(body),
  })

export const useClearOutdatedPermissions = () =>
  useMutation({
    mutationFn: (body: ClearOutdatedPermissionsBody) =>
      clearOutdatedPermissions(body),
  })
