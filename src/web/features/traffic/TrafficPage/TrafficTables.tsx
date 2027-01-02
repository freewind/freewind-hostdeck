import { ConfirmSubmenu } from "@freewind-ui/components/pop-confirm"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Progress } from "@freewind-ui/primitives/progress"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { TrafficApp, TrafficTarget } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import type { TrafficSortKey } from "@web/features/traffic/useTraffic"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  Globe,
  MoreHorizontal,
  Network,
  Trash2,
} from "lucide-react"
import { Fragment } from "react"

export const formatRate = (bytesPerSecond: number): string =>
  `${formatBytes(bytesPerSecond)}/s`

const sharePercent = (
  rate: number,
  totalRate: number,
  bytes: number,
  totalBytes: number
): number => {
  if (totalRate > 0) {
    return Math.max(0, Math.min(100, (rate / totalRate) * 100))
  }
  if (totalBytes > 0) {
    return Math.max(0, Math.min(100, (bytes / totalBytes) * 100))
  }
  return 0
}

type SortButtonProps = {
  label: React.ReactNode
  active: boolean
  descending: boolean
  align?: "left" | "right"
  onClick: () => void
}

const SortButton = (props: SortButtonProps) => {
  const button = (
    <Button
      size="sm"
      variant={props.active ? "secondary" : "ghost"}
      className={props.align === "right" ? "-mr-2" : "-ml-2"}
      onClick={props.onClick}
    >
      {props.label}
      {props.active ? (
        props.descending ? (
          <ArrowDown className="size-3" aria-hidden="true" />
        ) : (
          <ArrowUp className="size-3" aria-hidden="true" />
        )
      ) : null}
    </Button>
  )
  return props.align === "right" ? (
    <div className="flex justify-end">{button}</div>
  ) : (
    button
  )
}

const SourceTag = (props: { source: "proxy" | "socket" }) => (
  <Badge variant={props.source === "proxy" ? "secondary" : "outline"}>
    {props.source === "proxy" ? (
      <Globe className="size-3" aria-hidden="true" />
    ) : (
      <Network className="size-3" aria-hidden="true" />
    )}
    {props.source === "proxy" ? "域名" : "连接"}
  </Badge>
)

const buildAppCopyText = (app: TrafficApp, rateReady: boolean): string =>
  [
    `应用: ${app.name}`,
    app.pids.length > 0 ? `PID: ${app.pids.join(", ")}` : null,
    `当前速度: ${rateReady ? `下载 ${formatRate(app.downloadRate)} / 上传 ${formatRate(app.uploadRate)}` : "计算中"}`,
    `活跃累计: 下载 ${formatBytes(app.downloadBytes)} / 上传 ${formatBytes(app.uploadBytes)}`,
    `连接数: ${app.connections}`,
    ...app.targets
      .slice(0, 10)
      .map(
        (item) =>
          `  - ${item.target} (${rateReady ? `↓${formatRate(item.downloadRate)} ↑${formatRate(item.uploadRate)}` : "计算中"} · ↓${formatBytes(item.downloadBytes)} ↑${formatBytes(item.uploadBytes)})`
      ),
  ]
    .filter((line): line is string => line !== null)
    .join("\n")

const buildTargetCopyText = (
  target: TrafficTarget,
  rateReady: boolean
): string =>
  [
    `目标: ${target.target} (${target.source === "proxy" ? "域名" : "连接地址"})`,
    `应用: ${target.apps.join(", ")}`,
    `当前速度: ${rateReady ? `下载 ${formatRate(target.downloadRate)} / 上传 ${formatRate(target.uploadRate)}` : "计算中"}`,
    `活跃累计: 下载 ${formatBytes(target.downloadBytes)} / 上传 ${formatBytes(target.uploadBytes)}`,
    `连接数: ${target.connections}`,
  ].join("\n")

type AppRowActionsProps = {
  app: TrafficApp
  busy: boolean
  onCopy: () => void
  onKill: () => void
}

const AppRowActions = (props: AppRowActionsProps) => {
  const canKill = props.app.pids.length > 0
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="icon-sm" variant="ghost" aria-label="操作">
            <MoreHorizontal className="size-4" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={props.onCopy}>
          <Copy aria-hidden="true" />
          复制信息
        </DropdownMenuItem>
        {canKill ? (
          <>
            <DropdownMenuSeparator />
            <ConfirmSubmenu
              actionLabel="结束进程"
              variant="destructive"
              disabled={props.busy}
              onConfirm={props.onKill}
            >
              <Trash2 aria-hidden="true" />
              结束进程
            </ConfirmSubmenu>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type EmptyStateProps = {
  title: string
  description: string
}

const TrafficEmpty = (props: EmptyStateProps) => (
  <Empty>
    <EmptyHeader>
      <EmptyTitle>{props.title}</EmptyTitle>
      <EmptyDescription>{props.description}</EmptyDescription>
    </EmptyHeader>
  </Empty>
)

type AppsViewProps = {
  apps: TrafficApp[]
  rateReady: boolean
  totalRate: number
  totalBytes: number
  sortKey: TrafficSortKey
  descending: boolean
  onSort: (key: TrafficSortKey) => void
  isExpanded: (name: string) => boolean
  onToggleExpand: (name: string) => void
  isDesktop: boolean
  killBusy: boolean
  onCopy: (text: string) => void
  onKill: (label: string, pids: number[]) => void
}

export const AppsView = (props: AppsViewProps) => {
  if (props.apps.length === 0) {
    return (
      <TrafficEmpty
        title="没有匹配的应用流量"
        description="可以清空搜索词、关闭「只看有速度」，或等待有网络活动。"
      />
    )
  }

  if (!props.isDesktop) {
    return (
      <div className="flex flex-col gap-2 p-3">
        {props.apps.map((app) => {
          const expanded = props.isExpanded(app.name)
          const percent = sharePercent(
            app.downloadRate + app.uploadRate,
            props.totalRate,
            app.downloadBytes + app.uploadBytes,
            props.totalBytes
          )
          return (
            <div
              key={app.name}
              className="flex flex-col gap-2 rounded-lg border bg-surface p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  onClick={() => props.onToggleExpand(app.name)}
                >
                  {expanded ? (
                    <ArrowDown className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate font-medium">{app.name}</span>
                  <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                    {app.targets.length} 目标
                  </span>
                </button>
                <AppRowActions
                  app={app}
                  busy={props.killBusy}
                  onCopy={() =>
                    props.onCopy(buildAppCopyText(app, props.rateReady))
                  }
                  onKill={() => props.onKill(app.name, app.pids)}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                <div className="flex items-center gap-1">
                  <ArrowDown className="size-3 text-emerald-600" />
                  <span className="font-medium">
                    {props.rateReady ? formatRate(app.downloadRate) : "—"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <ArrowUp className="size-3 text-sky-600" />
                  <span className="font-medium">
                    {props.rateReady ? formatRate(app.uploadRate) : "—"}
                  </span>
                </div>
                <div className="text-[0.6875rem] text-muted-foreground">
                  下载 {formatBytes(app.downloadBytes)}
                </div>
                <div className="text-[0.6875rem] text-muted-foreground">
                  上传 {formatBytes(app.uploadBytes)}
                </div>
              </div>

              <Progress value={percent} />

              {!expanded && app.targets.length > 0 ? (
                <div className="truncate text-[0.6875rem] text-muted-foreground">
                  {app.targets
                    .slice(0, 3)
                    .map((item) => item.target)
                    .join(" · ")}
                </div>
              ) : null}

              {expanded ? (
                <div className="border-t pt-2">
                  <div className="ml-1.5 flex flex-col gap-1.5 border-l-2 border-border pl-2.5">
                    {app.targets.map((item) => (
                      <div
                        key={`${item.source}:${item.target}`}
                        className="flex flex-col gap-0.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <SourceTag source={item.source} />
                          <span className="truncate font-mono text-[0.6875rem]">
                            {item.target}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 text-[0.6875rem] text-muted-foreground tabular-nums">
                          <span>
                            ↓{" "}
                            {props.rateReady
                              ? formatRate(item.downloadRate)
                              : "—"}
                          </span>
                          <span>
                            ↑{" "}
                            {props.rateReady
                              ? formatRate(item.uploadRate)
                              : "—"}
                          </span>
                          <span>下载 {formatBytes(item.downloadBytes)}</span>
                          <span>上传 {formatBytes(item.uploadBytes)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[34%]">
            <SortButton
              label="应用"
              active={props.sortKey === "name"}
              descending={props.descending}
              onClick={() => props.onSort("name")}
            />
          </TableHead>
          <TableHead className="w-[10%] whitespace-nowrap">占比</TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="下载速度"
              align="right"
              active={props.sortKey === "downloadRate"}
              descending={props.descending}
              onClick={() => props.onSort("downloadRate")}
            />
          </TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="上传速度"
              align="right"
              active={props.sortKey === "uploadRate"}
              descending={props.descending}
              onClick={() => props.onSort("uploadRate")}
            />
          </TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="下载"
              align="right"
              active={props.sortKey === "downloadBytes"}
              descending={props.descending}
              onClick={() => props.onSort("downloadBytes")}
            />
          </TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="上传"
              align="right"
              active={props.sortKey === "uploadBytes"}
              descending={props.descending}
              onClick={() => props.onSort("uploadBytes")}
            />
          </TableHead>
          <TableHead className="whitespace-nowrap">
            <div className="flex justify-end">连接</div>
          </TableHead>
          <TableHead className="w-[1%] whitespace-nowrap" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {props.apps.map((app) => {
          const expanded = props.isExpanded(app.name)
          const percent = sharePercent(
            app.downloadRate + app.uploadRate,
            props.totalRate,
            app.downloadBytes + app.uploadBytes,
            props.totalBytes
          )
          return (
            <Fragment key={app.name}>
              <TableRow className={expanded ? "bg-subtle/40" : undefined}>
                <TableCell className="max-w-0">
                  <button
                    type="button"
                    className="flex w-full min-w-0 items-center gap-1.5 text-left"
                    onClick={() => props.onToggleExpand(app.name)}
                  >
                    {expanded ? (
                      <ArrowDown className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate font-medium">{app.name}</span>
                        <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                          {app.targets.length} 个目标
                        </span>
                      </div>
                      {!expanded && app.targets.length > 0 ? (
                        <div className="truncate text-[0.6875rem] text-muted-foreground">
                          {app.targets
                            .slice(0, 3)
                            .map((item) => item.target)
                            .join(" · ")}
                        </div>
                      ) : null}
                    </div>
                  </button>
                </TableCell>
                <TableCell>
                  <Progress value={percent} />
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums whitespace-nowrap">
                  {props.rateReady ? formatRate(app.downloadRate) : "—"}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums whitespace-nowrap">
                  {props.rateReady ? formatRate(app.uploadRate) : "—"}
                </TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                  {formatBytes(app.downloadBytes)}
                </TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                  {formatBytes(app.uploadBytes)}
                </TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                  {app.connections}
                </TableCell>
                <TableCell>
                  <AppRowActions
                    app={app}
                    busy={props.killBusy}
                    onCopy={() =>
                      props.onCopy(buildAppCopyText(app, props.rateReady))
                    }
                    onKill={() => props.onKill(app.name, app.pids)}
                  />
                </TableCell>
              </TableRow>

              {expanded
                ? app.targets.map((item, index) => {
                    const isLast = index === app.targets.length - 1
                    const itemPercent = sharePercent(
                      item.downloadRate + item.uploadRate,
                      app.downloadRate + app.uploadRate,
                      item.downloadBytes + item.uploadBytes,
                      app.downloadBytes + app.uploadBytes
                    )
                    return (
                      <TableRow
                        key={`${app.name}:${item.source}:${item.target}`}
                        className={
                          isLast ? "bg-subtle/20" : "border-b-0 bg-subtle/20"
                        }
                      >
                        <TableCell className="max-w-0">
                          <div className="ml-1.5 flex min-w-0 items-center gap-1.5 border-l-2 border-border pl-3.5">
                            <SourceTag source={item.source} />
                            <span className="truncate font-mono text-xs">
                              {item.target}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Progress value={itemPercent} />
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums whitespace-nowrap">
                          {props.rateReady
                            ? formatRate(item.downloadRate)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums whitespace-nowrap">
                          {props.rateReady ? formatRate(item.uploadRate) : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {formatBytes(item.downloadBytes)}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {formatBytes(item.uploadBytes)}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {item.connections}
                        </TableCell>
                        <TableCell>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="复制目标"
                            onClick={() => props.onCopy(item.target)}
                          >
                            <Copy className="size-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                : null}
            </Fragment>
          )
        })}
      </TableBody>
    </Table>
  )
}

type TargetsViewProps = {
  targets: TrafficTarget[]
  rateReady: boolean
  totalRate: number
  totalBytes: number
  sortKey: TrafficSortKey
  descending: boolean
  onSort: (key: TrafficSortKey) => void
  isDesktop: boolean
  onCopy: (text: string) => void
}

export const TargetsView = (props: TargetsViewProps) => {
  if (props.targets.length === 0) {
    return (
      <TrafficEmpty
        title="没有匹配的网址或连接"
        description="可以清空搜索词、关闭「只看有速度」，或等待有网络活动。"
      />
    )
  }

  if (!props.isDesktop) {
    return (
      <div className="flex flex-col gap-2 p-3">
        {props.targets.map((item) => {
          const percent = sharePercent(
            item.downloadRate + item.uploadRate,
            props.totalRate,
            item.downloadBytes + item.uploadBytes,
            props.totalBytes
          )
          return (
            <div
              key={`${item.source}:${item.target}`}
              className="flex flex-col gap-2 rounded-lg border bg-surface p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <SourceTag source={item.source} />
                  <span className="truncate font-mono text-xs font-medium">
                    {item.target}
                  </span>
                </div>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="复制信息"
                  onClick={() =>
                    props.onCopy(buildTargetCopyText(item, props.rateReady))
                  }
                >
                  <Copy className="size-3.5" />
                </Button>
              </div>
              <div className="truncate text-[0.6875rem] text-muted-foreground">
                {item.apps.join("、")}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                <div className="flex items-center gap-1">
                  <ArrowDown className="size-3 text-emerald-600" />
                  <span className="font-medium">
                    {props.rateReady ? formatRate(item.downloadRate) : "—"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <ArrowUp className="size-3 text-sky-600" />
                  <span className="font-medium">
                    {props.rateReady ? formatRate(item.uploadRate) : "—"}
                  </span>
                </div>
                <div className="text-[0.6875rem] text-muted-foreground">
                  下载 {formatBytes(item.downloadBytes)}
                </div>
                <div className="text-[0.6875rem] text-muted-foreground">
                  上传 {formatBytes(item.uploadBytes)}
                </div>
              </div>
              <Progress value={percent} />
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[32%]">
            <SortButton
              label="网址 / 目标"
              active={props.sortKey === "name"}
              descending={props.descending}
              onClick={() => props.onSort("name")}
            />
          </TableHead>
          <TableHead className="w-[18%]">应用</TableHead>
          <TableHead className="w-[8%] whitespace-nowrap">占比</TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="下载速度"
              align="right"
              active={props.sortKey === "downloadRate"}
              descending={props.descending}
              onClick={() => props.onSort("downloadRate")}
            />
          </TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="上传速度"
              align="right"
              active={props.sortKey === "uploadRate"}
              descending={props.descending}
              onClick={() => props.onSort("uploadRate")}
            />
          </TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="下载"
              align="right"
              active={props.sortKey === "downloadBytes"}
              descending={props.descending}
              onClick={() => props.onSort("downloadBytes")}
            />
          </TableHead>
          <TableHead className="text-right whitespace-nowrap">
            <SortButton
              label="上传"
              align="right"
              active={props.sortKey === "uploadBytes"}
              descending={props.descending}
              onClick={() => props.onSort("uploadBytes")}
            />
          </TableHead>
          <TableHead className="whitespace-nowrap">
            <div className="flex justify-end">连接</div>
          </TableHead>
          <TableHead className="w-[1%] whitespace-nowrap" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {props.targets.map((item) => {
          const percent = sharePercent(
            item.downloadRate + item.uploadRate,
            props.totalRate,
            item.downloadBytes + item.uploadBytes,
            props.totalBytes
          )
          return (
            <TableRow key={`${item.source}:${item.target}`}>
              <TableCell className="max-w-0">
                <div className="flex min-w-0 items-center gap-1.5">
                  <SourceTag source={item.source} />
                  <span className="truncate font-mono text-xs">
                    {item.target}
                  </span>
                </div>
              </TableCell>
              <TableCell className="max-w-0">
                <span className="block truncate text-xs text-muted-foreground">
                  {item.apps.join("、")}
                </span>
              </TableCell>
              <TableCell>
                <Progress value={percent} />
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums whitespace-nowrap">
                {props.rateReady ? formatRate(item.downloadRate) : "—"}
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums whitespace-nowrap">
                {props.rateReady ? formatRate(item.uploadRate) : "—"}
              </TableCell>
              <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                {formatBytes(item.downloadBytes)}
              </TableCell>
              <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                {formatBytes(item.uploadBytes)}
              </TableCell>
              <TableCell className="text-right text-muted-foreground tabular-nums whitespace-nowrap">
                {item.connections}
              </TableCell>
              <TableCell>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="复制信息"
                  onClick={() =>
                    props.onCopy(buildTargetCopyText(item, props.rateReady))
                  }
                >
                  <Copy className="size-3.5" />
                </Button>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
