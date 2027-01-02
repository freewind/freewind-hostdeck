import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { FileSyncPreviewResponse } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { Play } from "lucide-react"

type SyncPreviewDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  loading: boolean
  error: string | null
  preview: FileSyncPreviewResponse | null
  targetId?: string
  running: boolean
  onConfirmRun: (spaceId: string, targetId?: string) => void
}

const SAMPLE_BADGE: Record<
  "add" | "update" | "archive",
  { label: string; variant: "default" | "secondary" | "destructive" }
> = {
  add: { label: "新增", variant: "default" },
  update: { label: "更新", variant: "secondary" },
  archive: { label: "回收", variant: "destructive" },
}

export const SyncPreviewDialog = ({
  open,
  onOpenChange,
  loading,
  error,
  preview,
  targetId,
  running,
  onConfirmRun,
}: SyncPreviewDialogProps) => {
  const hasChanges =
    (preview?.totals.added ?? 0) +
      (preview?.totals.updated ?? 0) +
      (preview?.totals.archived ?? 0) >
    0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            差异预览{preview ? ` · ${preview.spaceName}` : ""}
          </DialogTitle>
          <DialogDescription>
            只读检查，不会修改任何文件。确认无误后再开始单向备份。
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Spinner />
            正在扫描并对比源目录与目标目录…
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : preview ? (
          <ScrollArea className="min-h-0 flex-1 pr-2">
            <div className="flex flex-col gap-4 pb-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <div className="rounded-lg border p-2.5">
                  <div className="text-xs text-muted-foreground">待新增</div>
                  <div className="text-lg font-semibold">
                    {preview.totals.added}
                  </div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-xs text-muted-foreground">待更新</div>
                  <div className="text-lg font-semibold">
                    {preview.totals.updated}
                  </div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-xs text-muted-foreground">已一致</div>
                  <div className="text-lg font-semibold">
                    {preview.totals.skipped}
                  </div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-xs text-muted-foreground">待回收</div>
                  <div className="text-lg font-semibold">
                    {preview.totals.archived}
                  </div>
                </div>
                <div className="col-span-2 rounded-lg border p-2.5 sm:col-span-1">
                  <div className="text-xs text-muted-foreground">预计传输</div>
                  <div className="text-lg font-semibold">
                    {formatBytes(preview.totals.bytesPlanned)}
                  </div>
                </div>
              </div>

              {preview.targets.map((target) => (
                <div
                  key={target.targetId}
                  className="flex flex-col gap-2 rounded-lg border p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-sm">
                        <HostDisplay
                          hostId={target.hostId}
                          name={target.hostName}
                        />
                      </div>
                      <div className="truncate font-mono text-xs text-muted-foreground">
                        {target.targetPath}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline">
                        {target.deleteExtra ? "含回收" : "仅增改"}
                      </Badge>
                      <Badge
                        variant={
                          target.status === "ready"
                            ? "default"
                            : target.status === "partial"
                              ? "secondary"
                              : "destructive"
                        }
                      >
                        {target.status === "ready"
                          ? "可同步"
                          : target.status === "partial"
                            ? "部分异常"
                            : "不可用"}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>新增 {target.counts.added}</span>
                    <span>更新 {target.counts.updated}</span>
                    <span>跳过 {target.counts.skipped}</span>
                    {target.deleteExtra ? (
                      <span>回收 {target.counts.archived}</span>
                    ) : null}
                    <span>传输 {formatBytes(target.counts.bytesPlanned)}</span>
                  </div>

                  {target.errors.length > 0 ? (
                    <Alert variant="destructive">
                      <AlertDescription className="text-xs">
                        {target.errors.map((err) => (
                          <div key={err}>{err}</div>
                        ))}
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  {target.samples.length > 0 ? (
                    <div className="flex flex-col gap-1 rounded-md bg-subtle/40 p-2 font-mono text-xs">
                      {target.samples.map((sample) => {
                        const meta = SAMPLE_BADGE[sample.action]
                        return (
                          <div
                            key={`${sample.action}:${sample.sourceName}:${sample.relativePath}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <Badge
                                variant={meta.variant}
                                className="shrink-0"
                              >
                                {meta.label}
                              </Badge>
                              <span className="min-w-0 truncate">
                                {sample.sourceName}/{sample.relativePath}
                              </span>
                            </div>
                            <span className="shrink-0 text-muted-foreground">
                              {formatBytes(sample.size)}
                            </span>
                          </div>
                        )
                      })}
                      {target.counts.added +
                        target.counts.updated +
                        target.counts.archived >
                      target.samples.length ? (
                        <div className="pt-1 text-muted-foreground">
                          仅显示前 {target.samples.length} 条示例
                        </div>
                      ) : null}
                    </div>
                  ) : target.errors.length === 0 ? (
                    <div className="text-xs text-muted-foreground">
                      已全部一致，无需传输文件。
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </ScrollArea>
        ) : null}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
          {preview ? (
            <Button
              type="button"
              disabled={loading || running || !hasChanges}
              onClick={() => {
                onConfirmRun(preview.spaceId, targetId)
                onOpenChange(false)
              }}
            >
              <Play />
              {hasChanges ? "立即按此同步" : "已一致"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
