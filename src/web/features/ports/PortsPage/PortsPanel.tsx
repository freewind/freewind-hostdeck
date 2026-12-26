import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Button, ButtonGroup } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { describeError, formatTimestamp } from "@shared/format"
import { PORT_VIEWS, REFRESH_INTERVAL_SECONDS } from "@web/features/ports/store"
import { usePorts } from "@web/features/ports/usePorts"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { Pause, Play, Search } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { PortFilterBar } from "./PortFilterBar"
import { PortQuickViews, PortViewSelect } from "./PortQuickViews"
import { PortTable } from "./PortTable"

type PendingConfirm = {
  title: string
  description: string
  confirmText: string
  onConfirm: () => Promise<boolean>
}

export const PortsPanel = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const model = usePorts()
  const isDesktop = useIsDesktop()
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  )
  const viewLabel =
    PORT_VIEWS.find((item) => item.key === model.view)?.label ?? model.view

  const submission = useDialogSubmit(
    () => setPendingConfirm(null),
    model.killBusy
  )
  useHistoryOverlay(pendingConfirm !== null, () => setPendingConfirm(null))

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      model.notify("已复制到剪贴板")
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {isDesktop ? null : <PortViewSelect model={model} />}
          <Input
            startAddon={<Search aria-hidden="true" />}
            className="h-7 w-full md:w-64"
            size="sm"
            autoFocus={autoFocusSearch}
            aria-label="搜索端口"
            value={model.search}
            onChange={(event) => model.setSearch(event.target.value)}
            placeholder="搜索端口 / 进程 / 命令 / 项目"
          />
          <ButtonGroup>
            <RefreshButton
              onRefresh={model.refresh}
              loading={model.isFetching && !model.isLoading}
            />
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={model.autoRefresh ? "暂停自动刷新" : "继续自动刷新"}
              title={model.autoRefresh ? "暂停自动刷新" : "继续自动刷新"}
              aria-pressed={!model.autoRefresh}
              onClick={() => model.setAutoRefresh(!model.autoRefresh)}
            >
              {model.autoRefresh ? (
                <Pause aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
            </Button>
          </ButtonGroup>
        </div>

        {/* 一行紧凑摘要：四个关键数字，详细说明不再常驻顶部。 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
          <StatItem label="监听端口" value={model.totals.listening} />
          <StatItem label="已建立连接" value={model.totals.connected} />
          <StatItem label="对外暴露" value={model.totals.exposed} />
          <StatItem label="涉及进程" value={model.totals.processCount} />
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
        {isDesktop ? <PortQuickViews model={model} /> : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <PortFilterBar model={model} />
          {model.isLoading ? (
            <div className="flex flex-col gap-2 p-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : model.error ? (
            <p className="p-4 text-sm text-destructive">
              读取端口失败：{describeError(model.error)}
            </p>
          ) : (
            <PortTable
              model={model}
              onCopy={copyText}
              onRequestKill={(port, pids, names) =>
                setPendingConfirm({
                  title: `结束端口 ${port} 上的 ${pids.length} 个进程？`,
                  description: `进程：${names.join(", ")}；PID：${pids.join(", ")}。进程被结束后不可恢复。`,
                  confirmText: "结束进程",
                  onConfirm: () => model.terminate(port, pids),
                })
              }
            />
          )}
        </div>
      </div>

      {/* 一行状态：当前视图、筛选结果数量与更新时间合并在这里。 */}
      <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-1.5 text-[0.6875rem] text-muted-foreground">
        <span>
          {viewLabel} · {model.groups.length} 个端口 / {model.totals.bindings}{" "}
          个套接字
        </span>
        <span className="ml-auto">
          {model.autoRefresh
            ? `自动刷新（每 ${REFRESH_INTERVAL_SECONDS} 秒）`
            : "自动刷新已关闭"}
          {" · 上次更新 "}
          {model.updatedAt
            ? formatTimestamp(Math.floor(model.updatedAt / 1000))
            : "—"}
        </span>
      </footer>

      <ConfirmMenu
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null)
        }}
        actionLabel={pendingConfirm?.confirmText ?? "结束进程"}
        variant="destructive"
        busy={submission.busy}
        onConfirm={() => {
          if (pendingConfirm) return submission.submit(pendingConfirm.onConfirm)
        }}
      />
    </div>
  )
}

type StatItemProps = {
  label: string
  value: number
}

/** 顶部摘要里的一项统计：只报数字，说明文字不占高度。 */
const StatItem = (props: StatItemProps) => (
  <span className="flex items-center gap-1">
    {props.label}
    <span className="font-medium text-foreground tabular-nums">
      {props.value}
    </span>
  </span>
)
