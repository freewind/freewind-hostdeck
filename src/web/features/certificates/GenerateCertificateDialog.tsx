import { Button } from "@freewind-ui/primitives/button"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import type { GenerateCertificateResponse } from "@shared/api-contract"
import type { CertificateGeneratePurpose } from "@shared/certificates"
import { describeError } from "@shared/format"
import { ActionButton } from "@web/components/custom/ActionButton"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { CodeBlock } from "@/registry-reui/bases/base/reui/code-block/code-block"
import { GENERATE_PURPOSE_LABELS } from "./format"
import { useGenerateCertificate } from "./queries"

type GenerateCertificateDialogProps = {
  open: boolean
  onClose: () => void
}

type TargetKeychain = "login" | "system"
type TrustAction = "none" | "trust_ssl" | "trust_codesign" | "trust_all"

const KEYCHAIN_LABELS: Record<TargetKeychain, string> = {
  login: "登录钥匙串（推荐）",
  system: "系统钥匙串（需本机授权）",
}

const TRUST_ACTION_LABELS: Record<TrustAction, string> = {
  none: "先不设为信任",
  trust_ssl: "设为始终信任 SSL",
  trust_codesign: "设为始终信任代码签名",
  trust_all: "设为始终信任（全部策略）",
}

const splitTokens = (raw: string): string[] =>
  raw
    .split(/[\s,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)

export const GenerateCertificateDialog = (
  props: GenerateCertificateDialogProps
) => {
  useHistoryOverlay(props.open, props.onClose)
  const generateMutation = useGenerateCertificate()

  const [commonName, setCommonName] = useState("localhost")
  const [purpose, setPurpose] = useState<CertificateGeneratePurpose>("https")
  const [dnsText, setDnsText] = useState("localhost")
  const [ipText, setIpText] = useState("127.0.0.1")
  const [validityDays, setValidityDays] = useState("825")
  const [targetKeychain, setTargetKeychain] = useState<TargetKeychain>("login")
  const [trustAction, setTrustAction] = useState<TrustAction>("trust_ssl")
  const [errorText, setErrorText] = useState<string | null>(null)
  const [partialResult, setPartialResult] =
    useState<GenerateCertificateResponse | null>(null)

  const handleClose = () => {
    setErrorText(null)
    setPartialResult(null)
    props.onClose()
  }

  const handlePurposeChange = (next: CertificateGeneratePurpose) => {
    setPurpose(next)
    if (next === "codesign") {
      if (commonName === "localhost") setCommonName("Local Code Signing")
      if (trustAction === "trust_ssl") setTrustAction("trust_codesign")
    } else {
      if (commonName === "Local Code Signing") setCommonName("localhost")
      if (trustAction === "trust_codesign") setTrustAction("trust_ssl")
    }
  }

  const handleSubmit = async (): Promise<void> => {
    setErrorText(null)
    setPartialResult(null)
    const days = Number.parseInt(validityDays, 10)
    if (!Number.isFinite(days) || days < 1 || days > 36500) {
      setErrorText("有效期天数需在 1 ~ 36500 之间")
      return
    }
    try {
      const res = await generateMutation.mutateAsync({
        commonName: commonName.trim(),
        purpose,
        dnsNames: purpose === "https" ? splitTokens(dnsText) : [],
        ipAddresses: purpose === "https" ? splitTokens(ipText) : [],
        validityDays: days,
        targetKeychain,
        trustAction,
        trustDomain: targetKeychain === "system" ? "admin" : "user",
      })
      if (res.trustError) {
        setPartialResult(res)
        toast.warning(res.message)
      } else {
        toast.success(res.message)
        handleClose()
      }
    } catch (error) {
      setErrorText(describeError(error))
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>生成本机自签证书</DialogTitle>
          <DialogDescription>
            使用本机 OpenSSL 生成 RSA-2048
            密钥对与证书，并自动导入钥匙串（含私钥）。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {errorText ? (
            <Alert variant="destructive">
              <AlertTitle>生成失败</AlertTitle>
              <AlertDescription className="break-all text-xs">
                {errorText}
              </AlertDescription>
            </Alert>
          ) : null}

          {partialResult ? (
            <Alert>
              <AlertTitle>{partialResult.message}</AlertTitle>
              <AlertDescription className="space-y-1.5 break-all text-xs">
                <p>{partialResult.trustError}</p>
                {partialResult.manualTrustCommand ? (
                  <CodeBlock
                    code={partialResult.manualTrustCommand}
                    language="bash"
                    wrap
                  />
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>证书用途</Label>
              <Select
                value={purpose}
                onValueChange={(v) => {
                  if (v === "https" || v === "codesign") handlePurposeChange(v)
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{GENERATE_PURPOSE_LABELS[purpose]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="https">
                    {GENERATE_PURPOSE_LABELS.https}
                  </SelectItem>
                  <SelectItem value="codesign">
                    {GENERATE_PURPOSE_LABELS.codesign}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="gen-cert-days">有效期（天）</Label>
              <Input
                id="gen-cert-days"
                type="number"
                min={1}
                max={36500}
                value={validityDays}
                onChange={(e) => setValidityDays(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gen-cert-cn">证书通用名（CN）</Label>
            <Input
              id="gen-cert-cn"
              value={commonName}
              onChange={(e) => setCommonName(e.target.value)}
              placeholder={
                purpose === "https"
                  ? "例如：localhost 或 dev.local"
                  : "例如：FreewindDev"
              }
            />
          </div>

          {purpose === "https" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="gen-cert-dns">SAN 域名（逗号或空格分隔）</Label>
                <Input
                  id="gen-cert-dns"
                  value={dnsText}
                  onChange={(e) => setDnsText(e.target.value)}
                  placeholder="localhost, *.local"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="gen-cert-ip">SAN IP（逗号或空格分隔）</Label>
                <Input
                  id="gen-cert-ip"
                  value={ipText}
                  onChange={(e) => setIpText(e.target.value)}
                  placeholder="127.0.0.1, 192.168.1.59"
                />
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>导入到钥匙串</Label>
              <Select
                value={targetKeychain}
                onValueChange={(v) => {
                  if (v === "login" || v === "system") setTargetKeychain(v)
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{KEYCHAIN_LABELS[targetKeychain]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="login">{KEYCHAIN_LABELS.login}</SelectItem>
                  <SelectItem value="system">
                    {KEYCHAIN_LABELS.system}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>创建后信任设置</Label>
              <Select
                value={trustAction}
                onValueChange={(v) => {
                  if (
                    v === "none" ||
                    v === "trust_ssl" ||
                    v === "trust_codesign" ||
                    v === "trust_all"
                  ) {
                    setTrustAction(v)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{TRUST_ACTION_LABELS[trustAction]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="trust_ssl">
                    {TRUST_ACTION_LABELS.trust_ssl}
                  </SelectItem>
                  <SelectItem value="trust_codesign">
                    {TRUST_ACTION_LABELS.trust_codesign}
                  </SelectItem>
                  <SelectItem value="trust_all">
                    {TRUST_ACTION_LABELS.trust_all}
                  </SelectItem>
                  <SelectItem value="none">
                    {TRUST_ACTION_LABELS.none}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            {partialResult ? "完成" : "取消"}
          </Button>
          {!partialResult ? (
            <ActionButton
              busy={generateMutation.isPending}
              onClick={() => void handleSubmit()}
            >
              生成并导入
            </ActionButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
