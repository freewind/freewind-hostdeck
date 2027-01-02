import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type {
  RouteTraceQuality,
  RouteTraceResult,
  RouteTraceSegmentKind,
} from "@shared/api-contract"
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  XCircle,
} from "lucide-react"

const SEGMENT_STYLE: Record<RouteTraceSegmentKind, string> = {
  lan: "border-slate-400/50 bg-slate-500/10 text-slate-700 dark:text-slate-300",
  tunnel:
    "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  domestic: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  exit: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  international:
    "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  target:
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  unknown:
    "border-dashed border-muted-foreground/40 bg-subtle/50 text-muted-foreground",
}

const TAG_CLASS: Record<RouteTraceQuality, string> = {
  premium:
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300",
  optimized:
    "border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300",
  standard:
    "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300",
  neutral: "border-border bg-subtle/70 text-foreground hover:bg-subtle",
}

const SCOPE_LABELS = {
  internal: "内网路径",
  domestic: "国内路径",
  international: "国际路径",
  unknown: "路径类型未知",
} as const

type RouteTraceResultCardProps = {
  result: RouteTraceResult
  /** 卡片标题前缀，如「去程」「回程」或主机名。 */
  directionLabel?: string
  onOpenGlossary: (glossaryId: string) => void
}

export const RouteTraceResultCard = ({
  result,
  directionLabel,
  onOpenGlossary,
}: RouteTraceResultCardProps) => {
  const { summary, hops } = result
  const maxAvgMs = Math.max(1, ...hops.map((h) => h.avgMs ?? 0))

  return (
    <Card className="min-w-0">
      <CardHeader className="gap-2 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {summary.reachedTarget ? (
                <CheckCircle2
                  className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <XCircle
                  className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
              )}
              {directionLabel ? (
                <Badge variant="secondary">{directionLabel}</Badge>
              ) : null}
              <span className="break-all font-mono text-sm">
                {result.sourceHostname} → {result.target}
              </span>
              {result.resolvedIp && result.resolvedIp !== result.target ? (
                <span className="font-mono text-xs text-muted-foreground">
                  ({result.resolvedIp})
                </span>
              ) : null}
            </CardTitle>
            <CardDescription className="text-sm text-foreground">
              {summary.headline}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{SCOPE_LABELS[summary.scope]}</Badge>
            <Badge variant="outline" className="font-mono">
              {result.engine} · {result.mode.toUpperCase()} ·{" "}
              {result.protocol.toUpperCase()}
            </Badge>
            <Badge variant="outline" className="font-mono">
              耗时 {(result.durationMs / 1000).toFixed(1)}s
            </Badge>
            {result.mapUrl ? (
              <Button
                variant="outline"
                size="sm"
                render={
                  <a
                    href={result.mapUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                  />
                }
              >
                <ExternalLink aria-hidden="true" />
                轨迹地图
              </Button>
            ) : null}
          </div>
        </div>

        {/* 关键线路标签（点击弹词条） */}
        {summary.lineLabels.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs text-muted-foreground">经过线路：</span>
            {summary.lineLabels.map((tag) => (
              <button
                key={`${tag.label}-${tag.glossaryId}`}
                type="button"
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${TAG_CLASS[tag.quality]}`}
                onClick={() => onOpenGlossary(tag.glossaryId)}
              >
                {tag.label}
              </button>
            ))}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-4">
        {result.warning ? (
          <Alert>
            <Info aria-hidden="true" />
            <AlertDescription>{result.warning}</AlertDescription>
          </Alert>
        ) : null}

        {summary.suspectedDetour && summary.detourReason ? (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center gap-2">
              <span>{summary.detourReason}</span>
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => onOpenGlossary("detour")}
              >
                什么是绕路？
              </button>
            </AlertDescription>
          </Alert>
        ) : null}

        {summary.rateLimitedHopCount > 0 ? (
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              检测到 {summary.rateLimitedHopCount}{" "}
              个中间跳超时/高丢包，但终点已正常到达（通常是路由器限速，不是真故障）。
            </span>
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              onClick={() => onOpenGlossary("icmp-ratelimit")}
            >
              查看解释
            </button>
          </p>
        ) : null}

        {/* 横向分段路径条 */}
        {summary.segments.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">
              路径分段概览（从本机到终点）
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="flex min-w-max items-center gap-1.5">
                {summary.segments.map((seg, idx) => (
                  <div
                    key={`${seg.kind}-${seg.startHop}-${seg.endHop}`}
                    className="flex items-center gap-1.5"
                  >
                    <button
                      type="button"
                      className={`rounded-md border px-2.5 py-1.5 text-left transition-opacity hover:opacity-85 ${SEGMENT_STYLE[seg.kind]}`}
                      onClick={() => {
                        if (seg.glossaryId) onOpenGlossary(seg.glossaryId)
                      }}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
                        <span>{seg.label}</span>
                        <span className="font-mono text-[11px] opacity-80">
                          {seg.startHop === seg.endHop
                            ? `#${seg.startHop}`
                            : `#${seg.startHop}-${seg.endHop}`}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] whitespace-nowrap opacity-85">
                        <span className="max-w-[140px] truncate">
                          {seg.detail}
                        </span>
                        {seg.avgMs !== null ? (
                          <span className="font-mono tabular-nums">
                            {seg.avgMs} ms
                          </span>
                        ) : null}
                      </div>
                    </button>
                    {idx < summary.segments.length - 1 ? (
                      <ArrowRight
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* 逐跳详情表 */}
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">跳</TableHead>
                <TableHead>节点 IP / 主机</TableHead>
                <TableHead>归属地</TableHead>
                <TableHead>线路 / AS（点标签看解释）</TableHead>
                <TableHead className="min-w-[140px]">平均延迟</TableHead>
                <TableHead className="whitespace-nowrap">丢包</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hops.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-6 text-center text-xs text-muted-foreground"
                  >
                    没有解析到任何跳数信息
                  </TableCell>
                </TableRow>
              ) : (
                hops.map((hop) => {
                  const pct =
                    hop.avgMs !== null
                      ? Math.max(3, Math.min(100, (hop.avgMs / maxAvgMs) * 100))
                      : 0
                  return (
                    <TableRow
                      key={hop.hop}
                      className={hop.likelyRateLimited ? "opacity-75" : ""}
                    >
                      <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                        {hop.hop}
                      </TableCell>
                      <TableCell className="align-top">
                        {hop.timeout ? (
                          <span className="font-mono text-xs text-muted-foreground">
                            * * *（未响应）
                          </span>
                        ) : (
                          <div className="space-y-1">
                            {hop.branches.map((branch) => (
                              <div key={branch.ip} className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-xs">
                                    {branch.ip}
                                  </span>
                                  {branch.hostLabel ? (
                                    <Badge
                                      variant="secondary"
                                      className="text-[11px]"
                                    >
                                      {branch.hostLabel}
                                    </Badge>
                                  ) : null}
                                </div>
                                {branch.hostname &&
                                branch.hostname !== branch.ip ? (
                                  <div className="break-all font-mono text-[11px] text-muted-foreground">
                                    {branch.hostname}
                                  </div>
                                ) : null}
                              </div>
                            ))}
                            {hop.branches.length > 1 ? (
                              <button
                                type="button"
                                className="inline-flex items-center rounded border border-border bg-subtle px-1.5 py-0 text-[11px] text-muted-foreground hover:text-foreground"
                                onClick={() => onOpenGlossary("ecmp")}
                              >
                                多路径 (ECMP)
                              </button>
                            ) : null}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="align-top text-xs whitespace-nowrap">
                        {hop.timeout ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {hop.branches.map((branch) => {
                              const loc = [
                                branch.countryCode ?? branch.country,
                                branch.city,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                              return <div key={branch.ip}>{loc || "—"}</div>
                            })}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        {hop.timeout ? (
                          hop.likelyRateLimited ? (
                            <button
                              type="button"
                              className="inline-flex items-center rounded border border-border bg-subtle px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                              onClick={() => onOpenGlossary("icmp-ratelimit")}
                            >
                              疑似限速（假丢包）
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )
                        ) : (
                          <div className="space-y-1">
                            {hop.branches.map((branch) => (
                              <div
                                key={branch.ip}
                                className="flex flex-wrap items-center gap-1"
                              >
                                {branch.tag ? (
                                  <button
                                    type="button"
                                    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors ${TAG_CLASS[branch.tag.quality]}`}
                                    onClick={() => {
                                      if (branch.tag) {
                                        onOpenGlossary(branch.tag.glossaryId)
                                      }
                                    }}
                                  >
                                    {branch.tag.label}
                                  </button>
                                ) : null}
                                {branch.asn ? (
                                  <span className="font-mono text-[11px] text-muted-foreground">
                                    {branch.asn}
                                  </span>
                                ) : null}
                                {branch.org ? (
                                  <span className="max-w-[160px] truncate text-[11px] text-muted-foreground">
                                    {branch.org}
                                  </span>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        {hop.avgMs !== null ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-subtle">
                                <div
                                  className={`h-full rounded-full ${
                                    hop.avgMs < 50
                                      ? "bg-emerald-500"
                                      : hop.avgMs < 150
                                        ? "bg-sky-500"
                                        : "bg-amber-500"
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="font-mono text-xs tabular-nums whitespace-nowrap">
                                {hop.avgMs} ms
                              </span>
                            </div>
                            {hop.minMs !== null && hop.maxMs !== null ? (
                              <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {hop.minMs}–{hop.maxMs}
                                {hop.jitterMs !== null
                                  ? ` · 抖动 ${hop.jitterMs}`
                                  : ""}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="align-top font-mono text-xs tabular-nums whitespace-nowrap">
                        {hop.lossPct === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : hop.lossPct === 0 ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            0%
                          </span>
                        ) : hop.likelyRateLimited ? (
                          <span
                            className="text-muted-foreground"
                            title="中间跳限速，终点正常到达"
                          >
                            {hop.lossPct}%*
                          </span>
                        ) : (
                          <span className="text-destructive">
                            {hop.lossPct}%
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
