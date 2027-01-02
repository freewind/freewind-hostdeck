import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { SplitButton } from "@freewind-ui/components/split-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  UrlcapAutoDownloadRule,
  UrlcapConfig,
  UrlcapExportFormat,
  UrlcapUrlsQuery,
} from "@shared/api-contract"
import {
  getUrlcapCertDownloadUrl,
  getUrlcapExportUrl,
  getUrlcapFileDownloadUrl,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import {
  Copy,
  Download,
  Eye,
  FileDown,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useUrlcapConfig,
  useUrlcapDownloads,
  useUrlcapMutations,
  useUrlcapStats,
  useUrlcapStatus,
  useUrlcapUrls,
} from "./queries"
import { UrlDetailDialog } from "./UrlDetailDialog"

const METHOD_LABELS: Record<string, string> = {
  all: "全部方法",
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  DELETE: "DELETE",
  HEAD: "HEAD",
}

const STATUS_LABELS: Record<string, string> = {
  all: "全部状态",
  "2xx": "2xx",
  "3xx": "3xx",
  "4xx": "4xx",
  "5xx": "5xx",
}

const MEDIA_KIND_LABELS: Record<string, string> = {
  all: "全部分类",
  media: "仅媒体",
  video: "视频",
  hls: "HLS/m3u8",
  audio: "音频",
  image: "图片",
  html: "网页 HTML",
  json: "JSON 接口",
  document: "文档/包",
}

const HOURS_LABELS: Record<string, string> = {
  "1": "最近 1 小时",
  "6": "最近 6 小时",
  "24": "最近 24 小时",
  "168": "最近 7 天",
  "0": "全部时间",
}

const PAGE_SIZE = 100

const fmtBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

const fmtTime = (unixSec: number): string =>
  new Date(unixSec * 1000).toLocaleString("zh-CN", { hour12: false })

const statusBadgeVariant = (
  status: number | null
): "default" | "secondary" | "destructive" | "outline" => {
  if (!status) return "outline"
  if (status >= 400) return "destructive"
  if (status >= 300) return "secondary"
  return "default"
}

type DraftConfig = {
  clients: string[]
  portsText: string
  blockQuic: boolean
  retentionDays: string
  maxDownloadMb: string
  excludeExtText: string
  ignoreHostsText: string
  autoDownloadRules: UrlcapAutoDownloadRule[]
}

const toDraft = (cfg: UrlcapConfig): DraftConfig => ({
  clients: [...cfg.clients],
  portsText: cfg.ports.join(", "),
  blockQuic: cfg.blockQuic,
  retentionDays: String(cfg.retentionDays),
  maxDownloadMb: String(cfg.maxDownloadMb),
  excludeExtText: cfg.excludeExtensions.join(", "),
  ignoreHostsText: cfg.ignoreHosts.join("\n"),
  autoDownloadRules: cfg.autoDownloadRules.map((r) => ({ ...r })),
})

export const UrlcapPage = () => {
  const [tab, setTab] = useState("urls")
  const [q, setQ] = useState("")
  const [host, setHost] = useState("")
  const [clientIp, setClientIp] = useState("")
  const [method, setMethod] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [contentType, setContentType] = useState("")
  const [mediaKind, setMediaKind] = useState("all")
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dedupe, setDedupe] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [offset, setOffset] = useState(0)
  const [hours, setHours] = useState("24")
  const [manualUrl, setManualUrl] = useState("")
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [pendingDeleteFile, setPendingDeleteFile] = useState<string | null>(
    null
  )
  const [draftState, setDraftState] = useState<DraftConfig | null>(null)
  const setDraft = (next: DraftConfig) => setDraftState(next)

  const urlsQueryParams: UrlcapUrlsQuery = {
    q: q.trim() || undefined,
    host: host.trim() || undefined,
    clientIp: clientIp.trim() || undefined,
    method: method === "all" ? undefined : method,
    status: statusFilter === "all" ? undefined : statusFilter,
    contentType: contentType.trim() || undefined,
    mediaKind: mediaKind === "all" ? undefined : mediaKind,
    dedupe: dedupe ? "1" : "0",
    limit: String(PAGE_SIZE),
    offset: String(offset),
  }

  const statusQuery = useUrlcapStatus(true)
  const configQuery = useUrlcapConfig(tab === "config" || tab === "cert")
  const urlsQuery = useUrlcapUrls(
    urlsQueryParams,
    tab === "urls" && autoRefresh && offset === 0
  )
  const statsQuery = useUrlcapStats({ hours }, tab === "stats")
  const downloadsQuery = useUrlcapDownloads(tab === "downloads")
  const {
    updateConfigMutation,
    downloadUrlMutation,
    clearUrlsMutation,
    deleteDownloadMutation,
    invalidateAll,
  } = useUrlcapMutations()

  const isMitmActive = statusQuery.data?.mitmService === "active"
  const draft =
    draftState ?? (configQuery.data ? toDraft(configQuery.data) : null)

  const copyUrl = async (url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success("已复制 URL")
    } catch {
      toast.error("复制失败，请手动选择")
    }
  }

  const handleExport = (format: UrlcapExportFormat): void => {
    const href = getUrlcapExportUrl(format, {
      q: q.trim() || undefined,
      host: host.trim() || undefined,
      clientIp: clientIp.trim() || undefined,
      method: method === "all" ? undefined : method,
      status: statusFilter === "all" ? undefined : statusFilter,
      contentType: contentType.trim() || undefined,
      mediaKind: mediaKind === "all" ? undefined : mediaKind,
      dedupe: dedupe ? "1" : "0",
    })
    window.open(href, "_blank", "noopener")
  }

  const handleToggleDeviceImmediate = (ip: string, enabled: boolean): void => {
    const baseClients = draft?.clients ?? configQuery.data?.clients ?? []
    const nextClients = enabled
      ? [...new Set([...baseClients, ip])]
      : baseClients.filter((x) => x !== ip)
    if (draft) {
      setDraft({ ...draft, clients: nextClients })
    }
    updateConfigMutation.mutate(
      { clients: nextClients },
      {
        onSuccess: (res) => {
          setDraft(toDraft(res.config))
        },
      }
    )
  }

  const handleSaveConfig = (): void => {
    if (!draft) return
    const ports = draft.portsText
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535)
    updateConfigMutation.mutate(
      {
        clients: draft.clients,
        ports,
        blockQuic: draft.blockQuic,
        retentionDays: Math.min(
          365,
          Math.max(1, Number(draft.retentionDays) || 14)
        ),
        maxDownloadMb: Math.min(
          2048,
          Math.max(1, Number(draft.maxDownloadMb) || 200)
        ),
        excludeExtensions: draft.excludeExtText
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        ignoreHosts: draft.ignoreHostsText
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean),
        autoDownloadRules: draft.autoDownloadRules,
      },
      {
        onSuccess: (res) => {
          setDraft(toDraft(res.config))
        },
      }
    )
  }

  const totalUrls = urlsQuery.data?.total ?? 0
  const page = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(totalUrls / PAGE_SIZE))
  const activeDevices = (statusQuery.data?.neighbors ?? []).filter(
    (d) => d.enabled
  )

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-x-hidden p-4">
      <PageHeader
        title="URL 捕获"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              基于本机透明 mitmdump 与 nftables 捕获指定设备的完整 HTTP/HTTPS
              URL，支持统计与下载。
            </span>
            {statusQuery.data ? (
              <>
                <Badge variant={isMitmActive ? "default" : "destructive"}>
                  mitm: {statusQuery.data.mitmService}
                </Badge>
                <Badge variant="outline">
                  DB {fmtBytes(statusQuery.data.dbSize)}
                </Badge>
                <Badge variant="outline">
                  文件 {statusQuery.data.downloadCount}（
                  {fmtBytes(statusQuery.data.downloadSize)}）
                </Badge>
              </>
            ) : null}
          </span>
        }
        actions={
          <RefreshButton
            onRefresh={invalidateAll}
            loading={
              statusQuery.isFetching ||
              urlsQuery.isFetching ||
              statsQuery.isFetching
            }
          />
        }
      />

      {statusQuery.data ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-surface px-3 py-2">
          <span className="text-xs font-medium text-muted-foreground">
            当前捕获：
          </span>
          {activeDevices.length === 0 ? (
            <Badge variant="outline" className="text-xs">
              未启用任何主机（不会抓包）
            </Badge>
          ) : (
            activeDevices.map((d) => {
              const label = d.name ? `${d.name} (${d.ip})` : d.ip
              const isFiltered = clientIp === d.ip
              return (
                <Badge
                  key={d.ip}
                  variant={isFiltered ? "default" : "secondary"}
                  className="gap-1 font-mono text-xs"
                >
                  <button
                    type="button"
                    className="cursor-pointer"
                    onClick={() => {
                      setClientIp(isFiltered ? "" : d.ip)
                      setTab("urls")
                      setOffset(0)
                    }}
                    title="点击按此主机筛选 URL 记录"
                  >
                    {label}
                  </button>
                  <button
                    type="button"
                    aria-label={`移除 ${label}`}
                    className="ml-0.5 inline-flex cursor-pointer items-center opacity-70 hover:opacity-100"
                    disabled={updateConfigMutation.isPending}
                    onClick={() => handleToggleDeviceImmediate(d.ip, false)}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )
            })
          )}
          <Select
            value=""
            onValueChange={(ip) => {
              if (ip) handleToggleDeviceImmediate(ip, true)
            }}
          >
            <SelectTrigger
              className="ml-auto w-56"
              aria-label="选择要捕获的主机"
            >
              <SelectValue>
                {updateConfigMutation.isPending
                  ? "应用中..."
                  : "+ 选择捕获主机..."}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(statusQuery.data.neighbors ?? [])
                .filter((n) => !n.enabled)
                .map((n) => (
                  <SelectItem
                    key={n.ip}
                    value={n.ip}
                    disabled={!n.routingViaRouter}
                  >
                    {n.name ? `${n.name} (${n.ip})` : n.ip}
                    {!n.routingViaRouter ? " · 未走路由器" : ""}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {statusQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取 URL 捕获状态失败</AlertTitle>
          <AlertDescription>
            {describeError(statusQuery.error)}
          </AlertDescription>
        </Alert>
      ) : null}

      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-4">
        <TabsList className="w-fit max-w-full overflow-x-auto">
          <TabsTrigger value="urls">URL 记录</TabsTrigger>
          <TabsTrigger value="stats">统计概览</TabsTrigger>
          <TabsTrigger value="downloads">已下载文件</TabsTrigger>
          <TabsTrigger value="config">设备与规则</TabsTrigger>
          <TabsTrigger value="cert">证书安装</TabsTrigger>
        </TabsList>

        <TabsContent value="urls" className="flex flex-col gap-3">
          <Card>
            <CardContent className="flex flex-col gap-3 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  className="min-w-48 flex-1"
                  aria-label="搜索 URL"
                  placeholder="搜索 URL / 标题 / 域名 / 元数据"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value)
                    setOffset(0)
                  }}
                />
                <Input
                  className="w-36"
                  aria-label="过滤域名"
                  placeholder="域名"
                  value={host}
                  onChange={(e) => {
                    setHost(e.target.value)
                    setOffset(0)
                  }}
                />
                <Input
                  className="w-36 font-mono"
                  aria-label="过滤设备 IP"
                  placeholder="设备 IP"
                  value={clientIp}
                  onChange={(e) => {
                    setClientIp(e.target.value)
                    setOffset(0)
                  }}
                />
                <Select
                  value={method}
                  onValueChange={(v) => {
                    setMethod(v ?? "all")
                    setOffset(0)
                  }}
                >
                  <SelectTrigger className="w-28" aria-label="HTTP 方法">
                    <SelectValue>{METHOD_LABELS[method] ?? method}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部方法</SelectItem>
                    <SelectItem value="GET">GET</SelectItem>
                    <SelectItem value="POST">POST</SelectItem>
                    <SelectItem value="PUT">PUT</SelectItem>
                    <SelectItem value="DELETE">DELETE</SelectItem>
                    <SelectItem value="HEAD">HEAD</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={statusFilter}
                  onValueChange={(v) => {
                    setStatusFilter(v ?? "all")
                    setOffset(0)
                  }}
                >
                  <SelectTrigger className="w-28" aria-label="HTTP 状态码">
                    <SelectValue>
                      {STATUS_LABELS[statusFilter] ?? statusFilter}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    <SelectItem value="2xx">2xx</SelectItem>
                    <SelectItem value="3xx">3xx</SelectItem>
                    <SelectItem value="4xx">4xx</SelectItem>
                    <SelectItem value="5xx">5xx</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={mediaKind}
                  onValueChange={(v) => {
                    setMediaKind(v ?? "all")
                    setOffset(0)
                  }}
                >
                  <SelectTrigger className="w-32" aria-label="资源分类">
                    <SelectValue>
                      {MEDIA_KIND_LABELS[mediaKind] ?? mediaKind}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部分类</SelectItem>
                    <SelectItem value="media">仅媒体</SelectItem>
                    <SelectItem value="video">视频</SelectItem>
                    <SelectItem value="hls">HLS/m3u8</SelectItem>
                    <SelectItem value="audio">音频</SelectItem>
                    <SelectItem value="image">图片</SelectItem>
                    <SelectItem value="html">网页 HTML</SelectItem>
                    <SelectItem value="json">JSON 接口</SelectItem>
                    <SelectItem value="document">文档/包</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  className="w-40"
                  aria-label="过滤类型"
                  placeholder="类型如 image/video"
                  value={contentType}
                  onChange={(e) => {
                    setContentType(e.target.value)
                    setOffset(0)
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={dedupe}
                    onCheckedChange={(v) => {
                      setDedupe(v === true)
                      setOffset(0)
                    }}
                  />
                  按 URL 去重
                </Label>
                <Label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={autoRefresh}
                    onCheckedChange={setAutoRefresh}
                  />
                  自动刷新
                </Label>
                <span className="text-xs text-muted-foreground">
                  共 {totalUrls} 条
                </span>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <SplitButton
                    variant="outline"
                    size="sm"
                    menuClassName="w-max min-w-28"
                    menuAriaLabel="选择其他导出格式"
                    onClick={() => handleExport("txt")}
                    menu={
                      <>
                        <DropdownMenuItem onClick={() => handleExport("csv")}>
                          <FileDown />
                          导出 CSV
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleExport("json")}>
                          <FileDown />
                          导出 JSON
                        </DropdownMenuItem>
                      </>
                    }
                  >
                    <FileDown />
                    导出 TXT
                  </SplitButton>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setConfirmClearOpen(true)}
                    disabled={clearUrlsMutation.isPending || totalUrls === 0}
                  >
                    <Trash2 /> 清空
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            {urlsQuery.isLoading ? (
              <div className="flex flex-col gap-2 p-4">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : urlsQuery.isError ? (
              <div className="p-4 text-sm text-destructive">
                {describeError(urlsQuery.error)}
              </div>
            ) : (urlsQuery.data?.items.length ?? 0) === 0 ? (
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyTitle>暂无捕获记录</EmptyTitle>
                  <EmptyDescription>
                    请先在「设备与规则」中添加设备 IP
                    并保存，同时在「证书安装」下载并信任 CA 根证书。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>时间</TableHead>
                      <TableHead>设备</TableHead>
                      <TableHead>方法</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead>类型</TableHead>
                      <TableHead>大小</TableHead>
                      <TableHead>URL</TableHead>
                      <TableHead className="text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {urlsQuery.data?.items.map((item) => (
                      <TableRow key={`${item.id}-${item.url}`}>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {fmtTime(item.ts).slice(5)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {item.clientIp}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{item.method}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadgeVariant(item.status)}>
                            {item.status ?? "-"}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {item.contentType.split("/")[1] ||
                            item.contentType ||
                            "-"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {fmtBytes(item.contentLength)}
                        </TableCell>
                        <TableCell className="max-w-[460px] break-all text-xs">
                          {item.title || item.pageTitle ? (
                            <button
                              type="button"
                              className="mb-0.5 block cursor-pointer text-left font-medium text-foreground hover:underline"
                              onClick={() => setSelectedId(item.id)}
                            >
                              {item.title || item.pageTitle}
                            </button>
                          ) : null}
                          <div className="break-all font-mono text-muted-foreground">
                            {item.url}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.mediaKind && item.mediaKind !== "other" ? (
                              <Badge variant="outline" className="text-[10px]">
                                {item.mediaKind}
                              </Badge>
                            ) : null}
                            {item.hasAuth ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                Auth
                              </Badge>
                            ) : null}
                            {item.hasCookie ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                Cookie
                              </Badge>
                            ) : null}
                            {item.hits > 1 ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                ×{item.hits}
                              </Badge>
                            ) : null}
                            {item.downloadedFile ? (
                              <a
                                href={getUrlcapFileDownloadUrl(
                                  item.downloadedFile
                                )}
                              >
                                <Badge
                                  variant="default"
                                  className="text-[10px]"
                                >
                                  已存
                                </Badge>
                              </a>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="查看详情"
                              title="查看元数据与请求头"
                              onClick={() => setSelectedId(item.id)}
                            >
                              <Eye />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="复制 URL"
                              title="复制 URL"
                              onClick={() => void copyUrl(item.url)}
                            >
                              <Copy />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="下载到路由器"
                              title="下载到路由器（附带鉴权头）"
                              disabled={downloadUrlMutation.isPending}
                              onClick={() =>
                                downloadUrlMutation.mutate({
                                  id: item.id,
                                  useAuthHeaders: true,
                                })
                              }
                            >
                              <Download />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          <div className="flex items-center justify-center gap-3">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              上一页
            </Button>
            <span className="text-xs text-muted-foreground">
              第 {page} / {totalPages} 页
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= totalUrls}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              下一页
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="stats" className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Select value={hours} onValueChange={(v) => setHours(v ?? "24")}>
              <SelectTrigger className="w-36" aria-label="统计时间范围">
                <SelectValue>{HOURS_LABELS[hours] ?? hours}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">最近 1 小时</SelectItem>
                <SelectItem value="6">最近 6 小时</SelectItem>
                <SelectItem value="24">最近 24 小时</SelectItem>
                <SelectItem value="168">最近 7 天</SelectItem>
                <SelectItem value="0">全部时间</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {statsQuery.isLoading ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
          ) : statsQuery.data ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>总请求数</CardDescription>
                    <CardTitle className="text-2xl">
                      {statsQuery.data.summary.total}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>独立 URL 数</CardDescription>
                    <CardTitle className="text-2xl">
                      {statsQuery.data.summary.uniqueUrls}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>独立域名数</CardDescription>
                    <CardTitle className="text-2xl">
                      {statsQuery.data.summary.uniqueHosts}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>累计响应体积</CardDescription>
                    <CardTitle className="text-2xl">
                      {fmtBytes(statsQuery.data.summary.totalBytes)}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">小时请求趋势</CardTitle>
                </CardHeader>
                <CardContent>
                  {statsQuery.data.hourly.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      暂无数据
                    </span>
                  ) : (
                    <div className="flex h-28 items-end gap-1">
                      {(() => {
                        const max = Math.max(
                          1,
                          ...statsQuery.data.hourly.map((x) => x.cnt)
                        )
                        return statsQuery.data.hourly.map((item) => (
                          <div
                            key={item.hour}
                            className="flex-1 rounded-t bg-primary/80"
                            style={{
                              height: `${Math.max(4, (item.cnt / max) * 100)}%`,
                            }}
                            title={`${item.hour}: ${item.cnt}`}
                          />
                        ))
                      })()}
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Top 域名</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {statsQuery.data.topHosts.length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        暂无数据
                      </span>
                    ) : (
                      (() => {
                        const max = Math.max(
                          1,
                          ...statsQuery.data.topHosts.map((x) => x.cnt)
                        )
                        return statsQuery.data.topHosts.map((item) => (
                          <div
                            key={item.host}
                            className="flex items-center gap-2 text-xs"
                          >
                            <span
                              className="w-40 truncate font-mono"
                              title={item.host}
                            >
                              {item.host}
                            </span>
                            <div className="h-2.5 flex-1 overflow-hidden rounded bg-subtle">
                              <div
                                className="h-full rounded bg-primary"
                                style={{ width: `${(item.cnt / max) * 100}%` }}
                              />
                            </div>
                            <span className="w-12 text-right font-mono text-muted-foreground">
                              {item.cnt}
                            </span>
                          </div>
                        ))
                      })()
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Content-Type 分布
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {statsQuery.data.topTypes.length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        暂无数据
                      </span>
                    ) : (
                      (() => {
                        const max = Math.max(
                          1,
                          ...statsQuery.data.topTypes.map((x) => x.cnt)
                        )
                        return statsQuery.data.topTypes.map((item) => (
                          <div
                            key={item.contentType}
                            className="flex items-center gap-2 text-xs"
                          >
                            <span
                              className="w-40 truncate font-mono"
                              title={item.contentType}
                            >
                              {item.contentType}
                            </span>
                            <div className="h-2.5 flex-1 overflow-hidden rounded bg-subtle">
                              <div
                                className="h-full rounded bg-primary"
                                style={{ width: `${(item.cnt / max) * 100}%` }}
                              />
                            </div>
                            <span className="w-12 text-right font-mono text-muted-foreground">
                              {item.cnt}
                            </span>
                          </div>
                        ))
                      })()
                    )}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">来源设备统计</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {statsQuery.data.clients.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      暂无数据
                    </span>
                  ) : (
                    statsQuery.data.clients.map((c) => (
                      <Badge key={c.clientIp} variant="outline">
                        {c.clientIp} · {c.cnt} 次 · 最近{" "}
                        {fmtTime(c.lastTs).slice(11)}
                      </Badge>
                    ))
                  )}
                </CardContent>
              </Card>
            </>
          ) : null}
        </TabsContent>

        <TabsContent value="downloads" className="flex flex-col gap-3">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-2 pt-4">
              <Input
                className="min-w-60 flex-1"
                aria-label="输入 URL 手动下载"
                placeholder="输入 http(s):// URL 通过 mihomo 下载到路由器"
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
              />
              <Button
                disabled={!manualUrl.trim() || downloadUrlMutation.isPending}
                onClick={() => {
                  downloadUrlMutation.mutate(
                    { url: manualUrl.trim() },
                    { onSuccess: () => setManualUrl("") }
                  )
                }}
              >
                <Download /> 下载到路由器
              </Button>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            {downloadsQuery.isLoading ? (
              <div className="p-4">
                <Skeleton className="h-20 w-full" />
              </div>
            ) : (downloadsQuery.data?.items.length ?? 0) === 0 ? (
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyTitle>暂无下载文件</EmptyTitle>
                  <EmptyDescription>
                    在 URL
                    记录点击下载图标，或配置自动下载规则后这里会显示已保存文件。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>文件</TableHead>
                      <TableHead>大小</TableHead>
                      <TableHead>修改时间</TableHead>
                      <TableHead className="text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {downloadsQuery.data?.items.map((f) => (
                      <TableRow key={f.path}>
                        <TableCell className="break-all font-mono text-xs">
                          {f.path}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {fmtBytes(f.size)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {fmtTime(f.mtime)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              render={
                                <a href={getUrlcapFileDownloadUrl(f.path)} />
                              }
                            >
                              下载到本机
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setPendingDeleteFile(f.path)}
                            >
                              删除
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="config" className="flex flex-col gap-4">
          {!draft ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">拦截与存储设置</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="urlcap-ports">拦截端口（逗号分隔）</Label>
                      <Input
                        id="urlcap-ports"
                        className="font-mono"
                        value={draft.portsText}
                        onChange={(e) =>
                          setDraft({ ...draft, portsText: e.target.value })
                        }
                      />
                    </div>
                    <Label className="flex items-center gap-2 text-sm">
                      <Switch
                        checked={draft.blockQuic}
                        onCheckedChange={(v) =>
                          setDraft({ ...draft, blockQuic: v })
                        }
                      />
                      拦截 UDP 443（迫使 QUIC/HTTP3 降级为 TCP HTTPS）
                    </Label>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="urlcap-retention">日志保留天数</Label>
                        <Input
                          id="urlcap-retention"
                          type="number"
                          min={1}
                          max={365}
                          value={draft.retentionDays}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              retentionDays: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="urlcap-maxmb">单文件上限 (MB)</Label>
                        <Input
                          id="urlcap-maxmb"
                          type="number"
                          min={1}
                          max={2048}
                          value={draft.maxDownloadMb}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              maxDownloadMb: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="urlcap-excl">
                        忽略记录的静态后缀（逗号分隔，如 woff2, ico）
                      </Label>
                      <Input
                        id="urlcap-excl"
                        className="font-mono"
                        value={draft.excludeExtText}
                        onChange={(e) =>
                          setDraft({ ...draft, excludeExtText: e.target.value })
                        }
                      />
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      TLS 透传白名单（ignore_hosts 正则）
                    </CardTitle>
                    <CardDescription>
                      每行一条，匹配域名跳过 TLS
                      解密直接透传，保存后立即热生效。
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Textarea
                      aria-label="ignore_hosts 正则列表"
                      className="min-h-48 font-mono text-xs"
                      value={draft.ignoreHostsText}
                      onChange={(e) =>
                        setDraft({ ...draft, ignoreHostsText: e.target.value })
                      }
                    />
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">自动下载规则</CardTitle>
                  <CardDescription>
                    命中 200 响应时直接保存响应体（≤
                    50MB），无需二次请求，适合带签名的临时 URL。
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {draft.autoDownloadRules.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      暂无自动下载规则
                    </span>
                  ) : (
                    draft.autoDownloadRules.map((rule, idx) => (
                      <div
                        key={rule.id}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <Checkbox
                          checked={rule.enabled}
                          onCheckedChange={(v) => {
                            const next = [...draft.autoDownloadRules]
                            next[idx] = { ...rule, enabled: v === true }
                            setDraft({ ...draft, autoDownloadRules: next })
                          }}
                        />
                        <Input
                          className="w-32"
                          placeholder="规则名称"
                          value={rule.name}
                          onChange={(e) => {
                            const next = [...draft.autoDownloadRules]
                            next[idx] = { ...rule, name: e.target.value }
                            setDraft({ ...draft, autoDownloadRules: next })
                          }}
                        />
                        <Input
                          className="min-w-44 flex-1 font-mono text-xs"
                          placeholder="URL 正则"
                          value={rule.urlRegex}
                          onChange={(e) => {
                            const next = [...draft.autoDownloadRules]
                            next[idx] = { ...rule, urlRegex: e.target.value }
                            setDraft({ ...draft, autoDownloadRules: next })
                          }}
                        />
                        <Input
                          className="w-44 font-mono text-xs"
                          placeholder="Content-Type 正则"
                          value={rule.contentTypeRegex}
                          onChange={(e) => {
                            const next = [...draft.autoDownloadRules]
                            next[idx] = {
                              ...rule,
                              contentTypeRegex: e.target.value,
                            }
                            setDraft({ ...draft, autoDownloadRules: next })
                          }}
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="删除规则"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              autoDownloadRules: draft.autoDownloadRules.filter(
                                (_, i) => i !== idx
                              ),
                            })
                          }
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          autoDownloadRules: [
                            ...draft.autoDownloadRules,
                            {
                              id: `rule-${Date.now()}`,
                              name: "",
                              enabled: true,
                              urlRegex: "",
                              contentTypeRegex: "",
                            },
                          ],
                        })
                      }
                    >
                      <Plus /> 添加规则
                    </Button>
                    <div className="ml-auto">
                      <Button
                        disabled={updateConfigMutation.isPending}
                        onClick={handleSaveConfig}
                      >
                        {updateConfigMutation.isPending
                          ? "保存中..."
                          : "保存并应用规则"}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    当前 nftables（inet urlcap）
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <pre className="overflow-x-auto rounded-md border bg-subtle/40 p-3 font-mono text-xs">
                    {statusQuery.data?.nftTable || "(未加载)"}
                  </pre>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="cert" className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4" /> 下载 CA 根证书
              </CardTitle>
              <CardDescription>
                下载后按对应系统步骤安装并完全信任，即可解密该设备的 HTTPS
                流量。
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <Button render={<a href={getUrlcapCertDownloadUrl("cer")} />}>
                  下载 .cer（iOS / Android / Windows）
                </Button>
                <Button
                  variant="outline"
                  render={<a href={getUrlcapCertDownloadUrl("pem")} />}
                >
                  下载 .pem（macOS / Linux / CLI）
                </Button>
                <Button
                  variant="outline"
                  render={<a href={getUrlcapCertDownloadUrl("p12")} />}
                >
                  下载 .p12
                </Button>
              </div>
              <pre className="overflow-x-auto rounded-md border bg-subtle/40 p-3 font-mono text-xs">
                {statusQuery.data?.certExists
                  ? (statusQuery.data.certDetails ?? "已生成")
                  : "尚未生成证书，请确认 urlcap-mitm 服务已启动"}
              </pre>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">macOS</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                <ol className="list-decimal space-y-1 pl-5">
                  <li>下载 .pem 证书。</li>
                  <li>
                    执行{" "}
                    <code className="font-mono text-xs">
                      sudo security add-trusted-cert -d -r trustRoot -k
                      /Library/Keychains/System.keychain mitmproxy-ca-cert.pem
                    </code>
                  </li>
                  <li>
                    命令行如需信任，设置 SSL_CERT_FILE 或 NODE_EXTRA_CA_CERTS。
                  </li>
                </ol>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">iOS / iPadOS</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                <ol className="list-decimal space-y-1 pl-5">
                  <li>用 Safari 下载 .cer 描述文件。</li>
                  <li>「设置 → 已下载描述文件」完成安装。</li>
                  <li>
                    「设置 → 通用 → 关于本机 → 证书信任设置」开启完全信任。
                  </li>
                </ol>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Android</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                <ol className="list-decimal space-y-1 pl-5">
                  <li>
                    下载 .cer，在「设置 → 安全 → 加密与凭据 → 安装证书 → CA
                    证书」安装。
                  </li>
                  <li>
                    Android 7+ 默认仅浏览器信任用户 CA，多数 App 需 root
                    装入系统证书目录或存在 SSL Pinning。
                  </li>
                </ol>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Windows</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                <ol className="list-decimal space-y-1 pl-5">
                  <li>双击下载的 .cer →「安装证书」。</li>
                  <li>选择「本地计算机」→「受信任的根证书颁发机构」。</li>
                </ol>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      <UrlDetailDialog
        urlId={selectedId}
        onClose={() => setSelectedId(null)}
        onDownloadRow={(id, useAuthHeaders) =>
          downloadUrlMutation.mutate({ id, useAuthHeaders })
        }
        onDownloadDirectUrl={(url) => downloadUrlMutation.mutate({ url })}
        downloading={downloadUrlMutation.isPending}
      />

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清空全部 URL 记录？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除数据库中当前的 {totalUrls} 条 URL
              记录，不影响已下载到磁盘的文件。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                clearUrlsMutation.mutate({})
                setConfirmClearOpen(false)
              }}
            >
              清空记录
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDeleteFile !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteFile(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除已下载文件？</AlertDialogTitle>
            <AlertDialogDescription className="break-all font-mono text-xs">
              {pendingDeleteFile}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingDeleteFile) {
                  deleteDownloadMutation.mutate(pendingDeleteFile)
                }
                setPendingDeleteFile(null)
              }}
            >
              删除文件
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
