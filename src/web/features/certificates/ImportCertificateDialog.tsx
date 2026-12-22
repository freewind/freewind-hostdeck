import { IdeaEditor } from "@freewind-ui/components/idea-editor"
import { Button, buttonVariants } from "@freewind-ui/primitives/button"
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
import type { ImportCertificateResponse } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { ActionButton } from "@web/components/custom/ActionButton"
import {
  BARE_IDEA_EDITOR_FEATURES,
  getSharedIdeaEditorPlugins,
  useEditorKeymapStore,
} from "@web/hooks/use-editor-keymap"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { cn } from "cn"
import { Upload } from "lucide-react"
import { type ChangeEvent, useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { CodeBlock } from "@/registry-reui/bases/base/reui/code-block/code-block"
import { useImportCertificate } from "./queries"

type ImportCertificateDialogProps = {
  open: boolean
  onClose: () => void
}

type TargetKeychain = "login" | "system"
type TrustAction = "none" | "trust_all" | "trust_ssl" | "trust_codesign"
type TrustDomain = "user" | "admin"

const KEYCHAIN_LABELS: Record<TargetKeychain, string> = {
  login: "登录钥匙串（免管理员权限）",
  system: "系统钥匙串（需本机授权）",
}

const TRUST_LABELS: Record<TrustAction, string> = {
  none: "暂不修改信任设置",
  trust_all: "设为始终信任（全部策略）",
  trust_ssl: "设为始终信任 SSL",
  trust_codesign: "设为始终信任代码签名",
}

const DOMAIN_LABELS: Record<TrustDomain, string> = {
  user: "当前用户信任域",
  admin: "系统全局信任域",
}

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export const ImportCertificateDialog = (
  props: ImportCertificateDialogProps
) => {
  useHistoryOverlay(props.open, props.onClose)
  const importMutation = useImportCertificate()

  const [fileName, setFileName] = useState<string | null>(null)
  const [contentBase64, setContentBase64] = useState<string | null>(null)
  const keymap = useEditorKeymapStore((s) => s.keymap)
  const setKeymap = useEditorKeymapStore((s) => s.setKeymap)
  const [pemText, setPemText] = useState("")
  const [passphrase, setPassphrase] = useState("")
  const [targetKeychain, setTargetKeychain] = useState<TargetKeychain>("login")
  const [trustAction, setTrustAction] = useState<TrustAction>("none")
  const [trustDomain, setTrustDomain] = useState<TrustDomain>("user")
  const [errorText, setErrorText] = useState<string | null>(null)
  const [partialResult, setPartialResult] =
    useState<ImportCertificateResponse | null>(null)

  const reset = () => {
    setFileName(null)
    setContentBase64(null)
    setPemText("")
    setPassphrase("")
    setErrorText(null)
    setPartialResult(null)
  }

  const handleClose = () => {
    reset()
    props.onClose()
  }

  const handleFileChange = async (
    event: ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = event.target.files?.[0]
    if (!file) return
    setErrorText(null)
    setPartialResult(null)
    if (file.size > 2 * 1024 * 1024) {
      setErrorText("证书文件不能超过 2 MB")
      return
    }
    const buf = await file.arrayBuffer()
    setFileName(file.name)
    setContentBase64(arrayBufferToBase64(buf))
  }

  const handleSubmit = async (): Promise<void> => {
    setErrorText(null)
    setPartialResult(null)
    if (!contentBase64 && !pemText.trim()) {
      setErrorText("请选择证书文件或粘贴 PEM 内容")
      return
    }

    const lower = (fileName ?? "").toLowerCase()
    const format =
      lower.endsWith(".p12") || lower.endsWith(".pfx") ? "p12" : "auto"

    try {
      const res = await importMutation.mutateAsync({
        contentBase64: contentBase64 ?? undefined,
        pemText: contentBase64 ? undefined : pemText.trim(),
        format,
        passphrase,
        targetKeychain,
        trustAction,
        trustDomain,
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
          <DialogTitle>导入证书到本机钥匙串</DialogTitle>
          <DialogDescription>
            支持 `.crt` / `.pem` / `.cer` / `.der` 以及含私钥的 `.p12` /
            `.pfx`。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {errorText ? (
            <Alert variant="destructive">
              <AlertTitle>导入失败</AlertTitle>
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

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cert-upload-file">选择证书文件</Label>
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="cert-upload-file"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "cursor-pointer"
                )}
              >
                <Upload className="size-3.5" aria-hidden="true" />
                {fileName ? "重新选择文件" : "上传证书文件"}
              </label>
              <input
                id="cert-upload-file"
                type="file"
                accept=".crt,.pem,.cer,.der,.p12,.pfx"
                className="sr-only"
                onChange={(e) => void handleFileChange(e)}
              />
              {fileName ? (
                <span className="text-xs text-muted-foreground">
                  {fileName}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cert-pem-text">或直接粘贴 PEM 文本</Label>
            <IdeaEditor
              id="cert-pem-text"
              value={pemText}
              defaultLanguage="plaintext"
              plugins={getSharedIdeaEditorPlugins()}
              features={BARE_IDEA_EDITOR_FEATURES}
              keymapLayout="none"
              keymap={keymap}
              onKeymapChange={setKeymap}
              disabled={Boolean(contentBase64)}
              height={140}
              onValueChange={setPemText}
              placeholder={
                contentBase64
                  ? "已选择文件；清空文件后可改为粘贴 PEM"
                  : "-----BEGIN CERTIFICATE-----\n..."
              }
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cert-p12-pass">
              PKCS#12 密码（仅 `.p12` / `.pfx` 需要）
            </Label>
            <Input
              id="cert-p12-pass"
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="无密码可留空"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>目标钥匙串</Label>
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
              <Label>导入后信任设置</Label>
              <Select
                value={trustAction}
                onValueChange={(v) => {
                  if (
                    v === "none" ||
                    v === "trust_all" ||
                    v === "trust_ssl" ||
                    v === "trust_codesign"
                  ) {
                    setTrustAction(v)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{TRUST_LABELS[trustAction]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{TRUST_LABELS.none}</SelectItem>
                  <SelectItem value="trust_all">
                    {TRUST_LABELS.trust_all}
                  </SelectItem>
                  <SelectItem value="trust_ssl">
                    {TRUST_LABELS.trust_ssl}
                  </SelectItem>
                  <SelectItem value="trust_codesign">
                    {TRUST_LABELS.trust_codesign}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {trustAction !== "none" ? (
            <div className="flex flex-col gap-1.5">
              <Label>信任域</Label>
              <Select
                value={trustDomain}
                onValueChange={(v) => {
                  if (v === "user" || v === "admin") setTrustDomain(v)
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{DOMAIN_LABELS[trustDomain]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">{DOMAIN_LABELS.user}</SelectItem>
                  <SelectItem value="admin">{DOMAIN_LABELS.admin}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            {partialResult ? "完成" : "取消"}
          </Button>
          {!partialResult ? (
            <ActionButton
              busy={importMutation.isPending}
              onClick={() => void handleSubmit()}
            >
              导入证书
            </ActionButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
