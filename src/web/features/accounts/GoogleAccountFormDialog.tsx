import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input, Textarea } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { toast } from "@freewind-ui/primitives/sonner"
import {
  GOOGLE_SERVICE_PRESETS,
  generateAccountPassword,
} from "@shared/accounts"
import {
  GOOGLE_ASSET_STATUSES,
  type GoogleAssetAccount,
  type GoogleAssetStatus,
} from "@shared/api-contract"
import { createGoogleAsset, updateGoogleAsset } from "@shared/client-api"
import { describeError } from "@shared/format"
import { Eye, EyeOff, KeyRound } from "lucide-react"
import { useState } from "react"
import { AccountLineFields } from "./AccountLineFields"
import { GOOGLE_STATUS_META } from "./shared"

type GoogleFormInnerProps = {
  account: GoogleAssetAccount | null
  defaultKeepaliveDays: number
  onClose: () => void
  onSaved: () => Promise<void>
}

const GoogleFormInner = ({
  account,
  defaultKeepaliveDays,
  onClose,
  onSaved,
}: GoogleFormInnerProps) => {
  const isEditing = account !== null
  const [email, setEmail] = useState(account?.email ?? "")
  const [displayName, setDisplayName] = useState(account?.displayName ?? "")
  const [hostedDomain, setHostedDomain] = useState(account?.hostedDomain ?? "")
  const [password, setPassword] = useState(account?.password ?? "")
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState<GoogleAssetStatus>(
    account?.status ?? "active"
  )
  const [services, setServices] = useState<string[]>(
    account && account.services.length > 0 ? account.services : ["Gmail"]
  )
  const [tagsText, setTagsText] = useState(account?.tags.join(", ") ?? "")
  const [recoveryEmail, setRecoveryEmail] = useState(
    account?.recoveryEmail ?? ""
  )
  const [recoveryPhone, setRecoveryPhone] = useState(
    account?.recoveryPhone ?? ""
  )
  const [totpNote, setTotpNote] = useState(account?.totpNote ?? "")
  const [keepaliveIntervalDays, setKeepaliveIntervalDays] = useState(
    account?.keepaliveIntervalDays ?? defaultKeepaliveDays
  )
  const [lineId, setLineId] = useState(account?.lineId ?? "")
  const [browserProfile, setBrowserProfile] = useState(
    account?.browserProfile ?? ""
  )
  const [registeredIp, setRegisteredIp] = useState(account?.registeredIp ?? "")
  const [notes, setNotes] = useState(account?.notes ?? "")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const toggleService = (service: string) => {
    setServices((prev) =>
      prev.includes(service)
        ? prev.filter((item) => item !== service)
        : [...prev, service]
    )
  }

  const parsedTags = tagsText
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setErrorMsg(null)
    if (!email.trim()) {
      setErrorMsg("请填写 Google 邮箱地址")
      return
    }
    const interval = Number(keepaliveIntervalDays)
    if (!Number.isInteger(interval) || interval < 1 || interval > 730) {
      setErrorMsg("保活周期需为 1–730 之间的整数（天）")
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        email: email.trim(),
        displayName: displayName.trim(),
        hostedDomain: hostedDomain.trim(),
        password,
        status,
        services,
        tags: parsedTags,
        recoveryEmail: recoveryEmail.trim(),
        recoveryPhone: recoveryPhone.trim(),
        totpNote: totpNote.trim(),
        keepaliveIntervalDays: interval,
        lineId: lineId.trim(),
        browserProfile: browserProfile.trim(),
        registeredIp: registeredIp.trim(),
        notes,
      }
      if (isEditing) {
        await updateGoogleAsset(account.id, payload)
        toast.success(`已更新 ${payload.email}`)
      } else {
        await createGoogleAsset(payload)
        toast.success(`已添加 ${payload.email}`)
      }
      await onSaved()
      onClose()
    } catch (error) {
      setErrorMsg(describeError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {isEditing ? "编辑 Google 账号资产" : "新增 Google 账号资产"}
        </DialogTitle>
        <DialogDescription>
          登记或维护自有 Google 账号的基础信息、关联服务、恢复方式与保活周期。
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <form
          id="hd-google-account-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-4"
        >
          {errorMsg ? <FieldError>{errorMsg}</FieldError> : null}
          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="hd-acc-email">Google 邮箱 *</FieldLabel>
                <Input
                  id="hd-acc-email"
                  type="email"
                  required
                  placeholder="example@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="hd-acc-name">显示名称 / 归属</FieldLabel>
                <Input
                  id="hd-acc-name"
                  placeholder="如：个人主号 / 开发测试"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel>账号状态</FieldLabel>
                <Select
                  value={status}
                  onValueChange={(val) => {
                    if (val) setStatus(val as GoogleAssetStatus)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {GOOGLE_STATUS_META[status].label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {GOOGLE_ASSET_STATUSES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {GOOGLE_STATUS_META[key].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="hd-acc-interval">
                  保活周期（天）
                </FieldLabel>
                <Input
                  id="hd-acc-interval"
                  type="number"
                  min={1}
                  max={730}
                  value={keepaliveIntervalDays}
                  onChange={(e) =>
                    setKeepaliveIntervalDays(Number(e.target.value) || 30)
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="hd-acc-domain">Workspace 域名</FieldLabel>
                <Input
                  id="hd-acc-domain"
                  placeholder="个人 Gmail 留空"
                  value={hostedDomain}
                  onChange={(e) => setHostedDomain(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="hd-acc-password">
                密码（本地存放，列表默认脱敏）
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="hd-acc-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="可选，留空表示不记录密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  endAddon={
                    <button
                      type="button"
                      aria-label={showPassword ? "隐藏密码" : "显示密码"}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </button>
                  }
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPassword(generateAccountPassword(16))
                    setShowPassword(true)
                  }}
                >
                  <KeyRound />
                  <span>生成强密</span>
                </Button>
              </div>
            </Field>
            <Field>
              <FieldLabel>关联 Google 服务</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {GOOGLE_SERVICE_PRESETS.map((srv) => {
                  const active = services.includes(srv)
                  return (
                    <button
                      key={srv}
                      type="button"
                      onClick={() => toggleService(srv)}
                      className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <Badge variant={active ? "default" : "outline"} size="lg">
                        {srv}
                      </Badge>
                    </button>
                  )
                })}
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="hd-acc-tags">自定义标签</FieldLabel>
              <Input
                id="hd-acc-tags"
                placeholder="逗号分隔，例如：主号, 美区, 家庭组"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
              {parsedTags.length > 0 ? (
                <div className="flex flex-wrap gap-1 pt-1">
                  {parsedTags.map((tag) => (
                    <Badge key={tag} variant="secondary">
                      #{tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="hd-acc-recovery-email">
                  辅助恢复邮箱
                </FieldLabel>
                <Input
                  id="hd-acc-recovery-email"
                  placeholder="backup@example.com"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="hd-acc-recovery-phone">
                  绑定手机号
                </FieldLabel>
                <Input
                  id="hd-acc-recovery-phone"
                  placeholder="+86 / +1 ..."
                  value={recoveryPhone}
                  onChange={(e) => setRecoveryPhone(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="hd-acc-totp">
                2FA / 备用验证码说明
              </FieldLabel>
              <Input
                id="hd-acc-totp"
                placeholder="如：已绑 1Password TOTP / Passkey 存于 Mac"
                value={totpNote}
                onChange={(e) => setTotpNote(e.target.value)}
              />
              <FieldDescription>
                记录两步验证方式或密钥存放位置，便于跨设备核对。
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="hd-acc-notes">备注</FieldLabel>
              <Textarea
                id="hd-acc-notes"
                rows={3}
                placeholder="记录用途、订阅到期日、地区节点注意事项等"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>

            <AccountLineFields
              idPrefix="hd-acc"
              lineId={lineId}
              browserProfile={browserProfile}
              registeredIp={registeredIp}
              onLineIdChange={setLineId}
              onBrowserProfileChange={setBrowserProfile}
              onRegisteredIpChange={setRegisteredIp}
            />
          </FieldGroup>
        </form>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button
          type="submit"
          form="hd-google-account-form"
          loading={submitting}
        >
          {isEditing ? "保存修改" : "添加账号"}
        </Button>
      </DialogFooter>
    </>
  )
}

export const GoogleAccountFormDialog = ({
  open,
  onOpenChange,
  account,
  defaultKeepaliveDays,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  account: GoogleAssetAccount | null
  defaultKeepaliveDays: number
  onSaved: () => Promise<void>
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="md">
      {open ? (
        <GoogleFormInner
          key={account?.id ?? "new"}
          account={account}
          defaultKeepaliveDays={defaultKeepaliveDays}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
