import { CopyButton } from "@freewind-ui/components/copy-button"
import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Textarea } from "@freewind-ui/primitives/textarea"
import { ApiPath } from "@shared/api-path"
import {
  ApiRequestError,
  downloadPasswordVault,
  getActiveHostId,
  subscribeActiveHostId,
} from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { useHostsQuery } from "@web/features/hosts/queries"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileLock2,
  Server,
  Upload,
} from "lucide-react"
import {
  type ChangeEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"
import { toast } from "sonner"
import {
  useHostVaultMetas,
  usePasswordVaultMeta,
  useUploadPasswordVault,
} from "./queries"
import {
  compareVaultEtag,
  extractConflictEtag,
  formatIsoDateTime,
  formatShortEtag,
  type HostVaultComparison,
  validateEncryptedVaultText,
} from "./vault-file"

const COMPARISON_META: Record<
  HostVaultComparison,
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  base: { label: "当前基准", variant: "default" },
  match: { label: "已同步", variant: "default" },
  diff: { label: "版本不同", variant: "destructive" },
  "remote-only": { label: "已有密文", variant: "secondary" },
  missing: { label: "缺失", variant: "secondary" },
  unreachable: { label: "不可达", variant: "outline" },
}

type PendingUpload = {
  content: string
  byteSize: number
  cipher: string | null
  sourceLabel: string
  ifMatch: string
  replacingExisting: boolean
}

type UploadAlert = {
  variant: "destructive" | "default"
  title: string
  message: string
  conflictEtag?: string | null
}

const isLoopbackHostname = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]"

export const PasswordVaultPage = () => {
  const { online } = usePwaStatus()
  const activeHostId = useSyncExternalStore(
    subscribeActiveHostId,
    getActiveHostId,
    getActiveHostId
  )
  const hostsQuery = useHostsQuery()
  const metaQuery = usePasswordVaultMeta()
  const uploadMutation = useUploadPasswordVault(activeHostId)

  const [downloading, setDownloading] = useState(false)
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false)
  const [draftText, setDraftText] = useState("")
  const [sourceLabel, setSourceLabel] = useState("粘贴内容")
  const [draftError, setDraftError] = useState<string | null>(null)
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null)
  const [uploadAlert, setUploadAlert] = useState<UploadAlert | null>(null)

  const hostEntries = useMemo(() => {
    const overview = hostsQuery.data
    if (!overview) {
      return [
        {
          id: LOCAL_HOST_ID,
          name: "本机",
          isLocal: true,
        },
      ]
    }
    return [
      {
        id: LOCAL_HOST_ID,
        name: overview.local.displayName,
        isLocal: true,
      },
      ...overview.hosts
        .filter((host) => host.enabled)
        .map((host) => ({
          id: host.id,
          name: host.name,
          isLocal: false,
        })),
    ]
  }, [hostsQuery.data])

  const hostIds = useMemo(
    () => hostEntries.map((item) => item.id),
    [hostEntries]
  )
  const hostMetaQueries = useHostVaultMetas(hostIds)

  const activeHostName = useMemo(() => {
    if (activeHostId === LOCAL_HOST_ID) {
      return hostsQuery.data?.local.displayName ?? "本机"
    }
    return (
      hostsQuery.data?.hosts.find((item) => item.id === activeHostId)?.name ??
      activeHostId
    )
  }, [activeHostId, hostsQuery.data])

  const syncEndpoints = useMemo(() => {
    let origin = "http://127.0.0.1:51510"
    let lanOrigin: string | null = null

    if (activeHostId !== LOCAL_HOST_ID) {
      const target = hostsQuery.data?.hosts.find(
        (item) => item.id === activeHostId
      )
      if (target) {
        origin = `http://${target.host}:${target.port}`
      }
    } else if (typeof window !== "undefined") {
      origin = window.location.origin
      const local = hostsQuery.data?.local
      if (local?.primaryIp && isLoopbackHostname(window.location.hostname)) {
        lanOrigin = `http://${local.primaryIp}:${local.port}`
      }
    }

    return {
      vaultUrl: `${origin}${ApiPath.passwordVault}`,
      lanVaultUrl: lanOrigin ? `${lanOrigin}${ApiPath.passwordVault}` : null,
      metaPath: ApiPath.passwordVaultMeta,
    }
  }, [activeHostId, hostsQuery.data])

  const data = metaQuery.data
  const refreshing =
    metaQuery.isFetching || hostMetaQueries.some((q) => q.isFetching)

  const handleRefreshAll = () => {
    void metaQuery.refetch()
    void hostsQuery.refetch()
    for (const q of hostMetaQueries) {
      void q.refetch()
    }
  }

  const handleDownload = async () => {
    if (downloading || !data?.exists) return
    setDownloading(true)
    try {
      const result = await downloadPasswordVault()
      const url = URL.createObjectURL(result.blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = result.fileName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      toast.success(`已下载 ${result.fileName}`)
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setDownloading(false)
    }
  }

  const openUploadDialog = () => {
    setDraftError(null)
    setUploadDialogOpen(true)
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    try {
      const text = await file.text()
      setDraftText(text)
      setSourceLabel(file.name)
      setDraftError(null)
    } catch (error) {
      setDraftError(`读取文件失败：${describeError(error)}`)
    }
  }

  const handlePrepareUpload = () => {
    const checked = validateEncryptedVaultText(draftText)
    if (!checked.ok) {
      setDraftError(checked.message)
      return
    }
    setDraftError(null)
    const replacingExisting = Boolean(data?.exists && data.etag)
    setPendingUpload({
      content: checked.normalizedText,
      byteSize: checked.byteSize,
      cipher: checked.cipher,
      sourceLabel,
      ifMatch: replacingExisting && data?.etag ? data.etag : "none",
      replacingExisting,
    })
    setUploadDialogOpen(false)
  }

  const handleConfirmUpload = async () => {
    if (!pendingUpload || uploadMutation.isPending) return
    const payload = pendingUpload
    setPendingUpload(null)
    setUploadAlert(null)

    try {
      const result = await uploadMutation.mutateAsync({
        content: payload.content,
        ifMatch: payload.ifMatch,
      })
      setDraftText("")
      setSourceLabel("粘贴内容")
      toast.success(`已上传 ${result.fileName}（${formatBytes(result.size)}）`)
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.resultUnknown) {
          setUploadAlert({
            variant: "default",
            title: "上传结果未知",
            message: `${error.message}。已重新拉取元信息，请勿盲目重试。`,
          })
          toast.error("上传结果未知，请核实当前 ETag")
          void metaQuery.refetch()
          return
        }
        if (error.status === 409) {
          const conflictEtag = extractConflictEtag(error.responseBody)
          setUploadAlert({
            variant: "destructive",
            title: "检测到版本冲突（HTTP 409）",
            message: conflictEtag
              ? "远程密文文件已被其他设备更新，本次上传已拒绝。已刷新当前元信息，请核对最新 ETag 后再决定是否覆盖。"
              : "远程密文文件状态已变化，本次上传已拒绝。已刷新当前元信息。",
            conflictEtag,
          })
          toast.error("远程密文已更新，上传被乐观锁拒绝")
          void metaQuery.refetch()
          return
        }
        if (error.status === 400) {
          setUploadAlert({
            variant: "destructive",
            title: "密文格式被拒绝（HTTP 400）",
            message: error.message,
          })
          toast.error(error.message)
          return
        }
      }
      const message = describeError(error)
      setUploadAlert({
        variant: "destructive",
        title: "上传失败",
        message,
      })
      toast.error(message)
    }
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <FileLock2 className="size-4 shrink-0" />
        <PageHeader title="密码库密文" loading={metaQuery.isPending} />
        <Badge variant="outline">端到端加密</Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            onRefresh={handleRefreshAll}
            loading={refreshing}
            disabled={refreshing}
          />
        </div>
      </header>
      <Separator />

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <div className="flex flex-col gap-3">
          {!online ? (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>当前处于离线状态</AlertTitle>
              <AlertDescription>
                离线时无法确认远端密文状态，上传覆盖操作已禁用。
              </AlertDescription>
            </Alert>
          ) : null}

          {metaQuery.error ? (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>读取密文元信息失败</AlertTitle>
              <AlertDescription>{metaQuery.error.message}</AlertDescription>
            </Alert>
          ) : null}

          {uploadAlert ? (
            <Alert variant={uploadAlert.variant}>
              <AlertTriangle className="size-4" />
              <AlertTitle>{uploadAlert.title}</AlertTitle>
              <AlertDescription className="space-y-1">
                <p>{uploadAlert.message}</p>
                {uploadAlert.conflictEtag ? (
                  <p className="break-all font-mono text-xs">
                    最新远端 ETag：{uploadAlert.conflictEtag}
                  </p>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          {metaQuery.isPending ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Skeleton className="h-56" />
              <Skeleton className="h-56" />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-base">
                        当前主机密文状态
                      </CardTitle>
                      <CardDescription className="truncate">
                        {activeHostName} · data/
                        {data?.fileName ?? "freewind-password-vault.enc"}
                      </CardDescription>
                    </div>
                    {data?.exists ? (
                      <Badge variant="default" className="gap-1">
                        <CheckCircle2 className="size-3" />
                        已存在
                      </Badge>
                    ) : (
                      <Badge variant="secondary">尚未上传</Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {data ? (
                    <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      <div className="min-w-0 rounded-md border p-2.5">
                        <dt className="text-muted-foreground">文件名</dt>
                        <dd className="mt-0.5 break-all font-mono font-medium">
                          {data.fileName}
                        </dd>
                      </div>
                      <div className="min-w-0 rounded-md border p-2.5">
                        <dt className="text-muted-foreground">文件大小</dt>
                        <dd className="mt-0.5 font-medium">
                          {data.exists
                            ? `${formatBytes(data.size)}（${data.size} B）`
                            : "—"}
                        </dd>
                      </div>
                      <div className="min-w-0 rounded-md border p-2.5 sm:col-span-2">
                        <dt className="text-muted-foreground">最后更新时间</dt>
                        <dd className="mt-0.5 font-mono font-medium">
                          {formatIsoDateTime(data.updatedAt)}
                        </dd>
                      </div>
                      <div className="min-w-0 rounded-md border p-2.5 sm:col-span-2">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">
                            SHA-256 ETag
                          </dt>
                          {data.etag ? (
                            <CopyButton
                              value={data.etag}
                              size="sm"
                              variant="ghost"
                              copyLabel="复制"
                              onCopy={(_val, ok) =>
                                ok
                                  ? toast.success("已复制 SHA-256 ETag")
                                  : toast.error("复制失败")
                              }
                            />
                          ) : null}
                        </div>
                        <dd className="mt-0.5 break-all font-mono font-medium">
                          {data.etag ?? "—"}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      暂无密文元信息，请点击右上角刷新重试。
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!data?.exists || downloading}
                      onClick={() => void handleDownload()}
                    >
                      <Download className="size-4" />
                      {downloading ? "下载中..." : "下载密文备份"}
                    </Button>
                    <Button
                      size="sm"
                      disabled={!online || uploadMutation.isPending}
                      onClick={openUploadDialog}
                    >
                      <Upload className="size-4" />
                      {uploadMutation.isPending
                        ? "上传中..."
                        : data?.exists
                          ? "上传 / 覆盖密文"
                          : "上传密文文件"}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">同步接口地址</CardTitle>
                  <CardDescription>
                    供桌面或手机 App 填写的密文同步端点（本页面不接触明文密钥）
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-xs">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="pwv-sync-url">GET / PUT 端点</Label>
                    <div className="flex min-w-0 items-center gap-2">
                      <Input
                        id="pwv-sync-url"
                        readOnly
                        value={syncEndpoints.vaultUrl}
                        className="min-w-0 flex-1 font-mono text-xs"
                      />
                      <CopyButton
                        value={syncEndpoints.vaultUrl}
                        size="sm"
                        variant="outline"
                        copyLabel="复制地址"
                        onCopy={(_val, ok) =>
                          ok
                            ? toast.success("已复制同步接口地址")
                            : toast.error("复制失败")
                        }
                      />
                    </div>
                  </div>

                  {syncEndpoints.lanVaultUrl ? (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="pwv-lan-sync-url">
                        局域网地址（供手机访问）
                      </Label>
                      <div className="flex min-w-0 items-center gap-2">
                        <Input
                          id="pwv-lan-sync-url"
                          readOnly
                          value={syncEndpoints.lanVaultUrl}
                          className="min-w-0 flex-1 font-mono text-xs"
                        />
                        <CopyButton
                          value={syncEndpoints.lanVaultUrl}
                          size="sm"
                          variant="outline"
                          copyLabel="复制局域网地址"
                          onCopy={(_val, ok) =>
                            ok
                              ? toast.success("已复制局域网同步地址")
                              : toast.error("复制失败")
                          }
                        />
                      </div>
                    </div>
                  ) : null}

                  <div className="rounded-md border p-2.5 text-muted-foreground">
                    <p>
                      日常多端同步请在 Freewind Password 桌面端 / 手机端点击
                      <strong className="text-foreground">「立即同步」</strong>
                      （按条目双向合并）。本页面的「上传 /
                      覆盖密文」仅用于手动备份恢复或替换，直接覆盖不会合并未同步改动。
                    </p>
                    <p className="mt-1">
                      元信息端点：
                      <span className="break-all font-mono text-foreground">
                        GET {syncEndpoints.metaPath}
                      </span>
                    </p>
                    <p className="mt-1">
                      上传强制要求 <span className="font-mono">If-Match</span>{" "}
                      乐观锁（覆盖已有文件未传时返回
                      409）；覆盖前服务端会自动保留旧版本为{" "}
                      <span className="font-mono">.bak</span>。
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                <span className="flex items-center gap-1.5">
                  <Server className="size-4" />
                  跨主机密文对比
                </span>
                <span className="text-xs font-normal text-muted-foreground">
                  仅对比元信息与 SHA-256 ETag（共 {hostEntries.length} 台主机）
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {hostEntries.map((host, index) => {
                  const query = hostMetaQueries[index]
                  const hostMeta = query?.data
                  const isActive = host.id === activeHostId
                  const comparison = compareVaultEtag({
                    isActive,
                    activeEtag: data?.etag ?? null,
                    activeLoaded: Boolean(data),
                    targetLoaded: Boolean(hostMeta),
                    targetExists: Boolean(hostMeta?.exists),
                    targetEtag: hostMeta?.etag ?? null,
                  })
                  const badge = COMPARISON_META[comparison]

                  return (
                    <div
                      key={host.id}
                      className="flex min-w-0 flex-col gap-1.5 rounded-md border p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <HostDisplay
                            hostId={host.id}
                            name={host.name}
                            isLocal={host.isLocal}
                            nameClassName="truncate font-medium"
                          />
                          <Badge variant="outline" className="shrink-0">
                            {host.isLocal ? "本机" : "远程"}
                          </Badge>
                          {isActive ? (
                            <Badge variant="secondary" className="shrink-0">
                              当前
                            </Badge>
                          ) : null}
                        </div>
                        {query?.isPending ? (
                          <Skeleton className="h-5 w-14" />
                        ) : (
                          <Badge variant={badge.variant} className="shrink-0">
                            {badge.label}
                          </Badge>
                        )}
                      </div>

                      {query?.isPending ? (
                        <Skeleton className="h-8 w-full" />
                      ) : hostMeta?.exists ? (
                        <div className="space-y-0.5 text-muted-foreground">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-foreground">
                              {formatShortEtag(hostMeta.etag)}
                            </span>
                            {hostMeta.etag ? (
                              <CopyButton
                                value={hostMeta.etag}
                                size="sm"
                                variant="ghost"
                                copyLabel="复制 ETag"
                                onCopy={(_val, ok) =>
                                  ok
                                    ? toast.success(`已复制 ${host.name} ETag`)
                                    : toast.error("复制失败")
                                }
                              />
                            ) : null}
                          </div>
                          <p>
                            {formatBytes(hostMeta.size)} ·{" "}
                            <span className="font-mono">
                              {formatIsoDateTime(hostMeta.updatedAt)}
                            </span>
                          </p>
                        </div>
                      ) : query?.error ? (
                        <p className="break-all text-muted-foreground">
                          {query.error.message}
                        </p>
                      ) : (
                        <p className="text-muted-foreground">
                          尚未上传密文文件
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {data?.exists ? "上传并覆盖密文文件" : "上传密文文件"}
            </DialogTitle>
            <DialogDescription>
              选择本地 <span className="font-mono">.enc</span> 文件或粘贴加密
              JSON。校验通过后仍需二次确认，才会写入 {activeHostName}。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pwv-file-input">
                选择密文文件（.enc / .json）
              </Label>
              <Input
                id="pwv-file-input"
                type="file"
                accept=".enc,.json,application/json"
                onChange={(event) => void handleFileChange(event)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="pwv-paste-input">或直接粘贴密文 JSON</Label>
                <span className="truncate text-xs text-muted-foreground">
                  来源：{sourceLabel}
                </span>
              </div>
              <Textarea
                id="pwv-paste-input"
                value={draftText}
                onChange={(event) => {
                  setDraftText(event.target.value)
                  setSourceLabel("粘贴内容")
                  setDraftError(null)
                }}
                placeholder='{"format":"freewind-password-encrypted-vault","version":1,"payload":{...}}'
                className="min-h-36 break-all font-mono text-xs"
              />
            </div>

            {draftError ? (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertTitle>校验未通过</AlertTitle>
                <AlertDescription>{draftError}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setUploadDialogOpen(false)}
            >
              取消
            </Button>
            <Button onClick={handlePrepareUpload}>校验并继续</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingUpload !== null}
        onOpenChange={(open) => {
          if (!open) setPendingUpload(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingUpload?.replacingExisting
                ? "确认覆盖远端密文文件？"
                : "确认首次上传密文文件？"}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span className="block">
                目标主机：<strong>{activeHostName}</strong> ·{" "}
                <span className="font-mono">
                  data/{data?.fileName ?? "freewind-password-vault.enc"}
                </span>
              </span>
              {pendingUpload ? (
                <span className="block">
                  新文件来源：{pendingUpload.sourceLabel}（
                  {formatBytes(pendingUpload.byteSize)}
                  {pendingUpload.cipher ? ` · ${pendingUpload.cipher}` : ""}）
                </span>
              ) : null}
              {pendingUpload?.replacingExisting ? (
                <span className="block">
                  当前已存在密文文件，覆盖时服务端会自动保留旧版本为{" "}
                  <span className="font-mono">.bak</span>；本次上传将携带当前
                  ETag（
                  <span className="font-mono">
                    {formatShortEtag(pendingUpload.ifMatch)}
                  </span>
                  ）作为 <span className="font-mono">If-Match</span>{" "}
                  防止误覆盖。
                </span>
              ) : (
                <span className="block">
                  本次上传将携带{" "}
                  <span className="font-mono">If-Match: none</span>
                  ，避免并发覆盖其他设备刚上传的文件。
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant={
                pendingUpload?.replacingExisting ? "destructive" : "default"
              }
              disabled={!online || uploadMutation.isPending}
              onClick={() => void handleConfirmUpload()}
            >
              {pendingUpload?.replacingExisting
                ? "确认覆盖上传"
                : "确认首次上传"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
