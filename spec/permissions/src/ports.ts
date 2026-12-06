/**
 * Permissions 模块外部系统能力抽象 Ports（SSOT）。
 */

import type { OpenPanelResponse, PermissionMatrixResponse } from "./protocol"
import type { CollectedAppInput, PermId, TccAccessRowInput } from "./storage"

export type AppScannerPort = {
  readonly collectApps: () => Promise<readonly CollectedAppInput[]>
}

export type TccReaderPort = {
  readonly loadTcc: () => Promise<{
    readonly rows: readonly TccAccessRowInput[]
    readonly readable: boolean
  }>
}

export type CommandProbePort = {
  readonly runningCommandsByPath: () => Promise<
    Readonly<Record<string, readonly string[]>>
  >
}

export type TccResetterPort = {
  readonly resetPermission: (perm: PermId, bundleId: string) => Promise<boolean>
  readonly resetAllPermissions: (bundleId: string) => Promise<boolean>
}

export type PanelDragHelperPort = {
  readonly openPanelWithHelper: (input: {
    readonly perm: PermId
    readonly path?: string
    readonly displayPath?: string
    readonly name?: string
  }) => Promise<OpenPanelResponse>
  readonly revealInFinder: (targetPath: string) => Promise<boolean>
  readonly isHelperAvailable: () => Promise<boolean>
}

export type PermissionsServicePort = {
  readonly getMatrix: () => Promise<PermissionMatrixResponse>
}
