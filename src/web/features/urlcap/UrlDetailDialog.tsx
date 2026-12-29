import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { describeError } from "@shared/format"
import { Copy, Download, Eye, EyeOff, Terminal } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useUrlcapUrlDetail } from "./queries"

const SENSITIVE_HEADERS = new Set([
  "cookie",
  "set-cookie",
  "authorization",
  "proxy-authorization",
  "x-csrf-token",
  "x-xsrf-token",
  "x-auth-token",
])

const shellQuote = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`

const fmtBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

const maskValue = (val: string): string => {
  if (val.length <= 16) return "••••••••"
  return `${val.slice(0, 8)}••••••${val.slice(-6)} (${val.length} 字符)`
}

const buildCurlCommand = (
  method: string,
  url: string,
  headers: Record<string, string>
): string => {
  const skip = new Set([
    "host",
    "content-length",
    "connection",
    "accept-encoding",
  ])
  const lines = [`curl -X ${method} ${shellQuote(url)}`]
  for (const [k, v] of Object.entries(headers)) {
    if (skip.has(k.toLowerCase()) || k.startsWith(":")) continue
    lines.push(`  -H ${shellQuote(`${k}: ${v}`)}`)
  }
  return lines.join(" \\\n")
}

const metaString = (
  meta: Record<string, unknown> | null,
  key: string
): string => {
  const val = meta?.[key]
  return typeof val === "string" && val.trim() ? val.trim() : ""
}

const parseQueryParams = (rawUrl: string): Array<[string, string]> => {
  try {
    return [...new URL(rawUrl).searchParams.entries()]
  } catch {
    return []
  }
}

type UrlDetailDialogProps = {
  urlId: number | null
  onClose: () => void
  onDownloadRow: (id: number, useAuthHeaders: boolean) => void
  onDownloadDirectUrl: (url: string) => void
  downloading: boolean
}

export const UrlDetailDialog = ({
  urlId,
  onClose,
  onDownloadRow,
  onDownloadDirectUrl,
  downloading,
}: UrlDetailDialogProps) => {
  const [showSecrets, setShowSecrets] = useState(false)
  const detailQuery = useUrlcapUrlDetail(urlId)
  const detail = detailQuery.data

  const copy = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`已复制${label}`)
    } catch {
      toast.error("复制失败，请手动选择")
    }
  }

  const queryParams = detail ? parseQueryParams(detail.url) : []
  const meta = detail?.meta ?? null
  const mediaLinks = detail
    ? (
        [
          ["og:video", metaString(meta, "ogVideo")],
          ["JSON-LD contentUrl", metaString(meta, "ldContentUrl")],
          ["twitter:stream", metaString(meta, "twitterStream")],
          ["og:image", metaString(meta, "ogImage")],
          ["JSON-LD thumbnail", metaString(meta, "ldThumbnailUrl")],
        ] as Array<[string, string]>
      ).filter(([, v]) => v !== "")
    : []

  const totalSize =
    meta && typeof meta.totalSize === "number" ? meta.totalSize : null
  const hlsRes =
    meta && Array.isArray(meta.hlsResolutions)
      ? (meta.hlsResolutions as string[]).join(", ")
      : ""

  const metaFields: Array<[string, string]> = meta
    ? (
        [
          ["网页标题", detail?.title ?? ""],
          ["HTML Title", metaString(meta, "htmlTitle")],
          ["og:title", metaString(meta, "ogTitle")],
          ["站点名称", metaString(meta, "ogSiteName")],
          ["og:type", metaString(meta, "ogType")],
          [
            "描述",
            metaString(meta, "ogDescription") ||
              metaString(meta, "description"),
          ],
          ["作者", metaString(meta, "author")],
          ["Canonical", metaString(meta, "canonical")],
          ["文件名", metaString(meta, "filename")],
          ["Content-Range", metaString(meta, "contentRange")],
          ["总大小", totalSize ? fmtBytes(totalSize) : ""],
          ["时长 (JSON-LD)", metaString(meta, "ldDuration")],
          ["上传日期", metaString(meta, "ldUploadDate")],
          ["HLS 类型", metaString(meta, "hlsType")],
          [
            "HLS 清晰度数",
            typeof meta.hlsVariants === "number"
              ? String(meta.hlsVariants)
              : "",
          ],
          ["HLS 分辨率", hlsRes],
          [
            "HLS 分片数",
            typeof meta.hlsSegments === "number"
              ? String(meta.hlsSegments)
              : "",
          ],
          [
            "HLS 时长 (秒)",
            typeof meta.hlsDurationSec === "number"
              ? String(meta.hlsDurationSec)
              : "",
          ],
          ["ETag", metaString(meta, "etag")],
          ["Last-Modified", metaString(meta, "lastModified")],
          ["来源页标题", detail?.pageTitle ?? ""],
          ["来源页 URL", detail?.pageUrl ?? ""],
        ] as Array<[string, string]>
      ).filter(([, v]) => v !== "")
    : []

  const renderHeaders = (headers: Record<string, string>) => {
    const entries = Object.entries(headers)
    if (entries.length === 0) {
      return <span className="text-xs text-muted-foreground">无</span>
    }
    return (
      <div className="flex flex-col gap-1.5 font-mono text-xs">
        {entries.map(([k, v]) => {
          const sensitive = SENSITIVE_HEADERS.has(k.toLowerCase())
          const shown = sensitive && !showSecrets ? maskValue(v) : v
          return (
            <div
              key={k}
              className="grid grid-cols-1 gap-1 border-b pb-1 last:border-b-0 sm:grid-cols-[180px_1fr]"
            >
              <span className="flex items-center gap-1 font-semibold text-foreground">
                {k}
                {sensitive ? (
                  <Badge variant="outline" className="px-1 text-[10px]">
                    敏感
                  </Badge>
                ) : null}
              </span>
              <span className="break-all text-muted-foreground">{shown}</span>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <Dialog
      open={urlId !== null}
      onOpenChange={(open) => {
        if (!open) {
          setShowSecrets(false)
          onClose()
        }
      }}
    >
      <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words text-base">
            {detail?.title || detail?.pageTitle || "URL 捕获详情"}
          </DialogTitle>
          <DialogDescription className="break-all font-mono text-xs">
            {detail?.url ?? "正在加载..."}
          </DialogDescription>
        </DialogHeader>

        {detailQuery.isLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : detailQuery.isError ? (
          <div className="text-sm text-destructive">
            {describeError(detailQuery.error)}
          </div>
        ) : detail ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{detail.method}</Badge>
              <Badge
                variant={
                  detail.status && detail.status >= 400
                    ? "destructive"
                    : "default"
                }
              >
                {detail.status ?? "-"}
              </Badge>
              {detail.mediaKind ? (
                <Badge variant="secondary">{detail.mediaKind}</Badge>
              ) : null}
              {detail.httpVersion ? (
                <Badge variant="outline">{detail.httpVersion}</Badge>
              ) : null}
              <Badge variant="outline">{fmtBytes(detail.contentLength)}</Badge>
              <Badge variant="outline">{detail.durationMs} ms</Badge>
              <Badge variant="outline">{detail.clientIp}</Badge>
              {detail.hasAuth ? <Badge variant="secondary">Auth</Badge> : null}
              {detail.hasCookie ? (
                <Badge variant="secondary">Cookie</Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy(detail.url, " URL")}
              >
                <Copy /> 复制 URL
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void copy(
                    buildCurlCommand(
                      detail.method,
                      detail.url,
                      detail.reqHeaders
                    ),
                    " cURL（含完整请求头）"
                  )
                }
              >
                <Terminal /> 复制为 cURL
              </Button>
              <Button
                size="sm"
                disabled={downloading}
                onClick={() => onDownloadRow(detail.id, true)}
              >
                <Download /> 下载（附带鉴权头）
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowSecrets((s) => !s)}
              >
                {showSecrets ? <EyeOff /> : <Eye />}
                {showSecrets ? "隐藏 Cookie/Auth" : "显示 Cookie/Auth"}
              </Button>
            </div>

            {metaFields.length > 0 || mediaLinks.length > 0 ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    网页与媒体元数据（Open Graph / JSON-LD / HLS）
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-xs">
                  {metaFields.map(([label, val]) => (
                    <div
                      key={label}
                      className="grid grid-cols-1 gap-1 border-b pb-1 last:border-b-0 sm:grid-cols-[140px_1fr]"
                    >
                      <span className="font-medium text-muted-foreground">
                        {label}
                      </span>
                      <span className="break-all">{val}</span>
                    </div>
                  ))}
                  {mediaLinks.map(([label, link]) => (
                    <div
                      key={label}
                      className="grid grid-cols-1 items-center gap-2 border-b pb-1 last:border-b-0 sm:grid-cols-[140px_1fr_auto]"
                    >
                      <span className="font-medium text-muted-foreground">
                        {label}
                      </span>
                      <span className="break-all font-mono">{link}</span>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`复制 ${label}`}
                          onClick={() => void copy(link, ` ${label}`)}
                        >
                          <Copy />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`下载 ${label}`}
                          disabled={downloading}
                          onClick={() => onDownloadDirectUrl(link)}
                        >
                          <Download />
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            {queryParams.length > 0 ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    Query 参数（{queryParams.length}）
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 font-mono text-xs">
                  {queryParams.map(([k, v]) => (
                    <div
                      key={`${k}=${v}`}
                      className="grid grid-cols-1 gap-1 border-b pb-1 last:border-b-0 sm:grid-cols-[180px_1fr]"
                    >
                      <span className="font-semibold">{k}</span>
                      <span className="break-all text-muted-foreground">
                        {v}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  请求头（{Object.keys(detail.reqHeaders).length}）
                </CardTitle>
              </CardHeader>
              <CardContent>{renderHeaders(detail.reqHeaders)}</CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  响应头（{Object.keys(detail.respHeaders).length}）
                </CardTitle>
              </CardHeader>
              <CardContent>{renderHeaders(detail.respHeaders)}</CardContent>
            </Card>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
