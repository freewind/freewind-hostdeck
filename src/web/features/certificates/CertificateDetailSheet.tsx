import type {
  MachineCertificate,
  VerifyCertificateResponse,
} from "@shared/api-contract"
import type {
  CertificateTrustAction,
  CertificateVerifyPolicy,
} from "@shared/certificates"
import { buildCertificateDownloadUrl } from "@shared/client-api"
import { describeError } from "@shared/format"
import { ActionButton } from "@web/components/custom/ActionButton"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Badge } from "@web/components/ui/badge"
import { Button, buttonVariants } from "@web/components/ui/button"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@web/components/ui/sheet"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  Check,
  Copy,
  Download,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  describeTrustDomain,
  formatCertDate,
  formatExpiryText,
  VERIFY_POLICY_LABELS,
} from "./format"
import {
  useDeleteCertificate,
  useUpdateCertificateTrust,
  useVerifyCertificate,
} from "./queries"

type CertificateDetailSheetProps = {
  certificate: MachineCertificate | null
  onClose: () => void
}

const TRUST_DOMAIN_LABELS = {
  user: "当前用户信任域（login）",
  admin: "系统全局信任域（需本机密码/Touch ID）",
} as const

export const CertificateDetailSheet = (props: CertificateDetailSheetProps) => {
  const cert = props.certificate
  if (!cert) return null
  return (
    <CertificateDetailBody key={cert.id} cert={cert} onClose={props.onClose} />
  )
}

const CertificateDetailBody = ({
  cert,
  onClose,
}: {
  cert: MachineCertificate
  onClose: () => void
}) => {
  useHistoryOverlay(true, onClose)

  const { online } = usePwaStatus()
  const offline = !online
  const verifyMutation = useVerifyCertificate()
  const trustMutation = useUpdateCertificateTrust()
  const deleteMutation = useDeleteCertificate()

  const [verifyPolicy, setVerifyPolicy] =
    useState<CertificateVerifyPolicy>("basic")
  const [verifyHostName, setVerifyHostName] = useState("")
  const [verifyResult, setVerifyResult] =
    useState<VerifyCertificateResponse | null>(null)
  const [trustDomain, setTrustDomain] = useState<"user" | "admin">(
    cert.keychain === "system" ? "admin" : "user"
  )
  const [actionError, setActionError] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  useHistoryOverlay(deleteOpen, () => setDeleteOpen(false))

  const copyText = async (label: string, text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(label)
      toast.success(`已复制${label}`)
      setTimeout(() => setCopiedKey(null), 1500)
    } catch {
      toast.error("复制失败，请手动选中复制")
    }
  }

  const handleVerify = async (): Promise<void> => {
    setActionError(null)
    try {
      const res = await verifyMutation.mutateAsync({
        keychain: cert.keychain,
        sha256: cert.sha256,
        policy: verifyPolicy,
        hostName: verifyHostName.trim() || undefined,
      })
      setVerifyResult(res)
    } catch (error) {
      setActionError(describeError(error))
    }
  }

  const handleTrust = async (action: CertificateTrustAction): Promise<void> => {
    if (offline) {
      toast.error("当前处于离线状态，无法修改本机钥匙串")
      return
    }
    setActionError(null)
    try {
      const res = await trustMutation.mutateAsync({
        keychain: cert.keychain,
        sha256: cert.sha256,
        domain: trustDomain,
        action,
      })
      toast.success(res.message)
    } catch (error) {
      const message = describeError(error)
      setActionError(message)
      toast.error("信任设置未完成")
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (offline) {
      toast.error("当前处于离线状态，无法删除证书")
      return
    }
    setActionError(null)
    try {
      const res = await deleteMutation.mutateAsync({
        keychain: cert.keychain,
        sha256: cert.sha256,
        alsoRemoveTrust: true,
      })
      toast.success(res.message)
      setDeleteOpen(false)
      onClose()
    } catch (error) {
      const message = describeError(error)
      setActionError(message)
      setDeleteOpen(false)
    }
  }

  const busy = trustMutation.isPending || deleteMutation.isPending

  return (
    <>
      <Sheet open={true} onOpenChange={(next) => !next && onClose()}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        >
          <SheetHeader className="border-b px-4 py-3 pr-12">
            <SheetTitle className="break-words text-sm">
              {cert.commonName}
            </SheetTitle>
            <SheetDescription className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="secondary">{cert.keychainLabel}</Badge>
              {cert.isCa ? (
                <Badge variant="outline">CA 根/中间证书</Badge>
              ) : null}
              {cert.isSelfSigned ? (
                <Badge variant="outline">自签名</Badge>
              ) : null}
              {cert.hasPrivateKey ? (
                <Badge variant="secondary" className="gap-1">
                  <KeyRound className="size-3" aria-hidden="true" />
                  含私钥身份
                </Badge>
              ) : null}
              <Badge
                variant={
                  cert.expiryStatus === "expired"
                    ? "destructive"
                    : cert.expiryStatus === "expiring_soon"
                      ? "secondary"
                      : "outline"
                }
              >
                {formatExpiryText(cert)}
              </Badge>
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
            {cert.identityIssues.length > 0 ? (
              <Alert variant="destructive">
                <ShieldAlert className="size-4" />
                <AlertTitle>私钥身份当前存在异常标记</AlertTitle>
                <AlertDescription className="break-all font-mono text-xs">
                  {cert.identityIssues.join(" · ")}
                  {cert.identityIssues.includes("CSSMERR_TP_NOT_TRUSTED")
                    ? "（证书或颁发者尚未受当前策略信任，可在下方设置信任）"
                    : ""}
                </AlertDescription>
              </Alert>
            ) : null}

            {actionError ? (
              <Alert variant="destructive">
                <AlertTitle>操作未完成</AlertTitle>
                <AlertDescription className="break-all whitespace-pre-wrap text-xs">
                  {actionError}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <a
                href={buildCertificateDownloadUrl(cert.keychain, cert.sha256)}
                download
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Download className="size-3.5" aria-hidden="true" />
                下载 .crt
              </a>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copyText("PEM 证书", cert.pem)}
              >
                {copiedKey === "PEM 证书" ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                复制 PEM
              </Button>
              {cert.writable ? (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={offline || busy}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  从钥匙串删除
                </Button>
              ) : (
                <Badge variant="outline" className="text-muted-foreground">
                  系统自带根证书只读（SIP 保护）
                </Badge>
              )}
            </div>

            <section className="flex flex-col gap-2 rounded-lg border p-3">
              <h3 className="text-xs font-medium">信任状态与调整</h3>
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div className="rounded-md bg-muted/40 p-2">
                  <div className="text-muted-foreground">用户信任域</div>
                  <div className="mt-0.5 font-medium">
                    {describeTrustDomain(cert.userTrust, cert.keychain)}
                  </div>
                </div>
                <div className="rounded-md bg-muted/40 p-2">
                  <div className="text-muted-foreground">系统全局信任域</div>
                  <div className="mt-0.5 font-medium">
                    {describeTrustDomain(cert.adminTrust, cert.keychain)}
                  </div>
                </div>
              </div>

              <div className="mt-1 flex flex-col gap-2">
                <div className="flex flex-col gap-1">
                  <Label className="text-xs text-muted-foreground">
                    操作目标域
                  </Label>
                  <Select
                    value={trustDomain}
                    onValueChange={(value) => {
                      if (value === "user" || value === "admin") {
                        setTrustDomain(value)
                      }
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {TRUST_DOMAIN_LABELS[trustDomain]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="user">
                        {TRUST_DOMAIN_LABELS.user}
                      </SelectItem>
                      <SelectItem value="admin">
                        {TRUST_DOMAIN_LABELS.admin}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <ActionButton
                    size="sm"
                    variant="outline"
                    disabled={offline || busy}
                    busy={trustMutation.isPending}
                    onClick={() => void handleTrust("trust_all")}
                  >
                    始终信任（全部）
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="outline"
                    disabled={offline || busy}
                    busy={trustMutation.isPending}
                    onClick={() => void handleTrust("trust_ssl")}
                  >
                    仅信任 SSL
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="outline"
                    disabled={offline || busy}
                    busy={trustMutation.isPending}
                    onClick={() => void handleTrust("trust_codesign")}
                  >
                    仅信任代码签名
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="outline"
                    disabled={offline || busy}
                    busy={trustMutation.isPending}
                    onClick={() => void handleTrust("deny")}
                  >
                    永不信任
                  </ActionButton>
                  <ActionButton
                    size="sm"
                    variant="ghost"
                    disabled={offline || busy}
                    busy={trustMutation.isPending}
                    onClick={() => void handleTrust("reset")}
                  >
                    清除自定义信任
                  </ActionButton>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  修改系统信任设置时，Mac 桌面会弹出密码 / Touch ID 授权框。
                </p>
              </div>
            </section>

            <section className="flex flex-col gap-2 rounded-lg border p-3">
              <h3 className="flex items-center gap-1.5 text-xs font-medium">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                信任链验证（verify-cert）
              </h3>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                  value={verifyPolicy}
                  onValueChange={(value) => {
                    if (
                      value === "basic" ||
                      value === "ssl" ||
                      value === "codeSign"
                    ) {
                      setVerifyPolicy(value)
                    }
                  }}
                >
                  <SelectTrigger className="w-full sm:w-48">
                    <SelectValue>
                      {VERIFY_POLICY_LABELS[verifyPolicy]}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="basic">
                      {VERIFY_POLICY_LABELS.basic}
                    </SelectItem>
                    <SelectItem value="ssl">
                      {VERIFY_POLICY_LABELS.ssl}
                    </SelectItem>
                    <SelectItem value="codeSign">
                      {VERIFY_POLICY_LABELS.codeSign}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={verifyHostName}
                  onChange={(e) => setVerifyHostName(e.target.value)}
                  placeholder="可选：待校验域名（如 localhost）"
                  className="flex-1"
                  aria-label="待校验域名"
                />
                <ActionButton
                  size="sm"
                  busy={verifyMutation.isPending}
                  onClick={() => void handleVerify()}
                >
                  运行验证
                </ActionButton>
              </div>

              {verifyResult ? (
                <Alert variant={verifyResult.valid ? "default" : "destructive"}>
                  <AlertTitle>
                    {verifyResult.valid ? "信任链验证通过" : "信任链验证未通过"}
                    （exit {verifyResult.exitCode}）
                  </AlertTitle>
                  <AlertDescription className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">
                    {verifyResult.output}
                  </AlertDescription>
                </Alert>
              ) : null}
            </section>

            <section className="flex flex-col gap-2 rounded-lg border p-3">
              <h3 className="text-xs font-medium">X.509 证书详情</h3>
              <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">钥匙串标签</dt>
                  <dd className="break-all">{cert.label}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">颁发者（CN）</dt>
                  <dd className="break-all">
                    {cert.issuerCommonName ?? (cert.issuer || "—")}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">生效时间</dt>
                  <dd>{formatCertDate(cert.validFrom)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">过期时间</dt>
                  <dd>{formatCertDate(cert.validTo)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Subject</dt>
                  <dd className="whitespace-pre-wrap break-all font-mono text-[11px]">
                    {cert.subject || "—"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Issuer</dt>
                  <dd className="whitespace-pre-wrap break-all font-mono text-[11px]">
                    {cert.issuer || "—"}
                  </dd>
                </div>
                {cert.subjectAltNames.length > 0 ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">SAN 覆盖域名 / IP</dt>
                    <dd className="mt-1 flex flex-wrap gap-1">
                      {cert.subjectAltNames.map((san) => (
                        <Badge
                          key={san}
                          variant="outline"
                          className="font-mono font-normal"
                        >
                          {san}
                        </Badge>
                      ))}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-muted-foreground">序列号</dt>
                  <dd className="break-all font-mono text-[11px]">
                    {cert.serialNumber || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">密钥用途</dt>
                  <dd className="break-all">
                    {cert.keyUsage.length > 0 ? cert.keyUsage.join(", ") : "—"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="flex items-center justify-between text-muted-foreground">
                    <span>SHA-256 指纹</span>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-[11px] hover:text-foreground"
                      onClick={() => void copyText("SHA-256", cert.sha256)}
                    >
                      <Copy className="size-3" aria-hidden="true" />
                      复制
                    </button>
                  </dt>
                  <dd className="break-all font-mono text-[11px]">
                    {cert.fingerprint256}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">钥匙串路径</dt>
                  <dd className="break-all font-mono text-[11px]">
                    {cert.keychainPath}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认从钥匙串删除证书？</AlertDialogTitle>
            <AlertDialogDescription className="space-y-1.5 text-xs">
              <span className="block">
                即将从「{cert.keychainLabel}」永久删除证书
                <strong className="text-foreground">
                  「{cert.commonName}」
                </strong>
                ，同时清除其自定义信任设置。
              </span>
              <span className="block break-all font-mono text-[11px]">
                SHA-256：{cert.sha256}
              </span>
              {cert.hasPrivateKey ? (
                <span className="block text-destructive">
                  该证书关联了本机私钥身份，删除后依赖此证书的 HTTPS
                  或代码签名将不可用。
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              取消
            </AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={deleteMutation.isPending}
              onClick={() => void handleDelete()}
            >
              删除证书
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
