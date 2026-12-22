import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import type { PermissionAppRow } from "@shared/api-contract"
import { permissionIconUrl } from "@shared/client-api"
import {
  hasTccRecord,
  PERM_DEFINITIONS,
  type PermId,
  type PermissionAuthState,
} from "@shared/permissions"
import {
  AppWindow,
  Copy,
  ExternalLink,
  FolderOpen,
  RotateCcw,
  Terminal,
} from "lucide-react"
import { useState } from "react"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { PermissionCellIcon, permissionStateLabel } from "./PermissionCellIcon"

export const AppIconThumb = ({
  appPath,
  isExternal,
}: {
  appPath: string
  isExternal: boolean
}) => {
  const [failed, setFailed] = useState(false)
  if (!appPath?.endsWith(".app") || failed) {
    return isExternal ? (
      <Terminal
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    ) : (
      <AppWindow
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    )
  }
  return (
    <img
      src={permissionIconUrl(appPath)}
      alt=""
      className="size-4 shrink-0 rounded-xs object-contain"
      onError={() => setFailed(true)}
    />
  )
}

type AppDetailDialogProps = {
  row: PermissionAppRow | null
  pendingOverrides: Record<string, PermissionAuthState>
  onOpenChange: (open: boolean) => void
  onOpenPanel: (row: PermissionAppRow, perm: PermId) => void
  onResetCell: (row: PermissionAppRow, perm: PermId) => void
  onResetAll: (row: PermissionAppRow) => void
  onCopyPath: (row: PermissionAppRow) => void
  onCopyCommand: (row: PermissionAppRow) => void
  onReveal: (row: PermissionAppRow) => void
}

export const AppDetailDialog = ({
  row,
  pendingOverrides,
  onOpenChange,
  onOpenPanel,
  onResetCell,
  onResetAll,
  onCopyPath,
  onCopyCommand,
  onReveal,
}: AppDetailDialogProps) => {
  if (!row) return null

  return (
    <Dialog open={row !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AppIconThumb appPath={row.path} isExternal={row.isExternal} />
            <span className="truncate">{row.name}</span>
          </DialogTitle>
          <DialogDescription>
            {row.bundleId
              ? `Bundle ID: ${row.bundleId}`
              : "无 Bundle ID（CLI 或路径记录）"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2 rounded-md border bg-muted/20 p-3 text-xs">
            <div>
              <div className="mb-1 text-muted-foreground">路径</div>
              <p className="font-mono break-all select-all">
                {row.displayPath}
              </p>
            </div>
            {row.command ? (
              <div>
                <div className="mb-1 text-muted-foreground">运行命令行</div>
                <p className="font-mono break-all text-muted-foreground select-all">
                  {row.command}
                </p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onCopyPath(row)}
              >
                <Copy aria-hidden="true" />
                复制路径
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onCopyCommand(row)}
              >
                <Copy aria-hidden="true" />
                复制路径与参数
              </Button>
              {row.path ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onReveal(row)}
                >
                  <FolderOpen aria-hidden="true" />在 Finder 中显示
                </Button>
              ) : null}
              {row.bundleId ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => onResetAll(row)}
                >
                  <RotateCcw aria-hidden="true" />
                  重置全部权限
                </Button>
              ) : null}
            </div>
          </div>

          <div className="divide-y rounded-md border">
            {PERM_DEFINITIONS.map((perm) => {
              const override = pendingOverrides[`${row.id}|${perm.id}`]
              const state =
                override ??
                (row.states[perm.id] as PermissionAuthState | undefined) ??
                "none"
              const isOutdated = row.outdated.includes(perm.id)
              const canReset =
                row.bundleId !== null &&
                perm.canSelfRequest &&
                hasTccRecord(state)

              return (
                <div
                  key={perm.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <PermissionCellIcon state={state} outdated={isOutdated} />
                    <span className="font-medium">{perm.fullTitle}</span>
                    <span className="text-muted-foreground">
                      {perm.englishTitle}
                    </span>
                    <Badge variant="outline">
                      {permissionStateLabel(state)}
                    </Badge>
                    {isOutdated ? (
                      <Badge variant="destructive">已失效</Badge>
                    ) : null}
                    {override !== undefined ? (
                      <Badge variant="secondary">待刷新确认</Badge>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canReset ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onResetCell(row, perm.id)}
                      >
                        清除
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenPanel(row, perm.id)}
                    >
                      <ExternalLink aria-hidden="true" />
                      打开面板
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
