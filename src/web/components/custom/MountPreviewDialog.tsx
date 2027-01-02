import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { previewFsIndexMount } from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import { AlertTriangle, ChevronRight, File, Folder } from "lucide-react"
import { useState } from "react"

const PREVIEW_LIMIT = 100

export type MountPreviewTarget = {
  /** 指定目标主机 ID；省略时走当前激活主机。 */
  hostId?: string
  /** 可选的主机显示名，用于在全局视图弹窗标题里区分来源主机。 */
  hostName?: string
  mountPath: string
}

const buildPreviewCrumbs = (
  mountPath: string,
  currentPath: string
): { label: string; path: string }[] => {
  const base = mountPath.replace(/\/+$/, "") || "/"
  const cur = currentPath.replace(/\/+$/, "") || "/"
  const crumbs: { label: string; path: string }[] = [
    { label: base, path: base },
  ]
  if (cur === base || !cur.startsWith(base)) return crumbs
  const rest = cur.slice(base.length).split("/").filter(Boolean)
  let acc = base
  for (const part of rest) {
    acc = `${acc === "/" ? "" : acc}/${part}`
    crumbs.push({ label: part, path: acc })
  }
  return crumbs
}

const MountPreviewDialogBody = ({ target }: { target: MountPreviewTarget }) => {
  const [currentPath, setCurrentPath] = useState(target.mountPath)

  const previewQuery = useQuery({
    queryKey: [
      "fs-index",
      "mount-preview",
      target.hostId ?? "active",
      currentPath,
      PREVIEW_LIMIT,
    ] as const,
    queryFn: () =>
      previewFsIndexMount(
        { path: currentPath, limit: PREVIEW_LIMIT },
        target.hostId
      ),
    staleTime: 10_000,
    retry: false,
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-base">
          {target.hostName
            ? `预览挂载目录 · ${target.hostName}`
            : "预览挂载目录"}
        </DialogTitle>
        <DialogDescription className="text-xs">
          仅单层实时列目录（最多 {PREVIEW_LIMIT} 项，3
          秒超时保护，不会写入索引）。
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-1 text-xs">
        {buildPreviewCrumbs(target.mountPath, currentPath).map((crumb, idx) => (
          <span key={crumb.path} className="flex items-center gap-1">
            {idx > 0 ? (
              <ChevronRight className="size-3 text-muted-foreground" />
            ) : null}
            <button
              type="button"
              className="rounded px-1.5 py-0.5 font-mono hover:bg-subtle"
              onClick={() => setCurrentPath(crumb.path)}
            >
              {crumb.label}
            </button>
          </span>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-md border">
        {previewQuery.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-3/4" />
          </div>
        ) : previewQuery.error ? (
          <div className="p-4">
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>预览失败</AlertTitle>
              <AlertDescription className="text-xs">
                {describeError(previewQuery.error)}
              </AlertDescription>
            </Alert>
          </div>
        ) : previewQuery.data ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>名称</TableHead>
                <TableHead className="w-24 text-right">大小</TableHead>
                <TableHead className="hidden w-40 text-right sm:table-cell">
                  修改时间
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {previewQuery.data.items.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={3}
                    className="py-8 text-center text-xs text-muted-foreground"
                  >
                    空目录
                  </TableCell>
                </TableRow>
              ) : (
                previewQuery.data.items.map((item) => (
                  <TableRow key={item.path}>
                    <TableCell className="max-w-xs">
                      <div className="flex items-center gap-2">
                        {item.kind === "dir" ? (
                          <Folder className="size-4 shrink-0 text-amber-500" />
                        ) : (
                          <File className="size-4 shrink-0 text-muted-foreground" />
                        )}
                        {item.kind === "dir" ? (
                          <button
                            type="button"
                            className="truncate text-left font-medium hover:underline"
                            onClick={() => setCurrentPath(item.path)}
                          >
                            {item.name}
                          </button>
                        ) : (
                          <span className="truncate">{item.name}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {item.kind === "dir" ? "-" : formatBytes(item.size)}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono text-xs text-muted-foreground sm:table-cell">
                      {item.mtime > 0 ? formatTimestamp(item.mtime) : "-"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : null}
      </div>

      {previewQuery.data ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            共 {previewQuery.data.totalCount} 项
            {previewQuery.data.truncated
              ? `（仅显示前 ${previewQuery.data.items.length} 项）`
              : ""}
          </span>
          <span>耗时 {previewQuery.data.elapsedMs} ms</span>
        </div>
      ) : null}
    </>
  )
}

export const MountPreviewDialog = ({
  target,
  onClose,
}: {
  target: MountPreviewTarget | null
  onClose: () => void
}) => (
  <Dialog
    open={target !== null}
    onOpenChange={(open) => {
      if (!open) onClose()
    }}
  >
    <DialogContent
      size="md"
      className="flex max-h-[88svh] w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] flex-col gap-3 overflow-hidden sm:max-w-3xl"
    >
      {target ? (
        <MountPreviewDialogBody
          key={`${target.hostId ?? "active"}:${target.mountPath}`}
          target={target}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
