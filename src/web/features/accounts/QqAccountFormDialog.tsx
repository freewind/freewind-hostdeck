import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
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
  generateAccountPassword,
  QQ_NUMBER_PATTERN,
  QQ_SERVICE_PRESETS,
} from "@shared/accounts"
import {
  QQ_ACCOUNT_STATUSES,
  type QqAccountStatus,
  type QqAssetAccount,
} from "@shared/api-contract"
import { createQqAsset, updateQqAsset } from "@shared/client-api"
import { describeError } from "@shared/format"
import { Eye, EyeOff, KeyRound } from "lucide-react"
import { useState } from "react"
import { AccountExitFields } from "./AccountExitFields"
import { QQ_STATUS_META } from "./shared"

type QqFormInnerProps = {
  account: QqAssetAccount | null
  defaultKeepaliveDays: number
  onClose: () => void
  onSaved: () => Promise<void>
}

const QqFormInner = ({
  account,
  defaultKeepaliveDays,
  onClose,
  onSaved,
}: QqFormInnerProps) => {
  const isEditing = account !== null
  const [qqNumber, setQqNumber] = useState(account?.qqNumber ?? "")
  const [nickname, setNickname] = useState(account?.nickname ?? "")
  const [email, setEmail] = useState(account?.email ?? "")
  const [password, setPassword] = useState(account?.password ?? "")
  const [showPassword, setShowPassword] = useState(false)
  const [boundPhone, setBoundPhone] = useState(account?.boundPhone ?? "")
  const [securityNote, setSecurityNote] = useState(account?.securityNote ?? "")
  const [status, setStatus] = useState<QqAccountStatus>(
    account?.status ?? "active"
  )
  const [services, setServices] = useState<string[]>(
    account && account.services.length > 0
      ? account.services
      : ["QQ 聊天", "QQ 邮箱"]
  )
  const [tagsText, setTagsText] = useState(account?.tags.join(", ") ?? "")
  const [keepaliveIntervalDays, setKeepaliveIntervalDays] = useState(
    account?.keepaliveIntervalDays ?? defaultKeepaliveDays
  )
  const [initialCheckin, setInitialCheckin] = useState(true)
  const [exitId, setExitId] = useState(account?.exitId ?? "")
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
    const cleanQq = qqNumber.trim()
    if (!QQ_NUMBER_PATTERN.test(cleanQq)) {
      setErrorMsg("QQ 号需为 5–12 位数字且不能以 0 开头")
      return
    }
    const interval = Number(keepaliveIntervalDays)
    if (!Number.isInteger(interval) || interval < 1 || interval > 730) {
      setErrorMsg("保活周期需为 1–730 之间的整数（天）")
      return
    }

    setSubmitting(true)
    try {
      const common = {
        qqNumber: cleanQq,
        nickname: nickname.trim(),
        email: email.trim(),
        password,
        boundPhone: boundPhone.trim(),
        securityNote: securityNote.trim(),
        status,
        services,
        tags: parsedTags,
        keepaliveIntervalDays: interval,
        exitId: exitId.trim(),
        browserProfile: browserProfile.trim(),
        registeredIp: registeredIp.trim(),
        notes,
      }
      if (isEditing) {
        await updateQqAsset(account.id, common)
        toast.success(`已更新 QQ ${cleanQq}`)
      } else {
        await createQqAsset({
          ...common,
          source: "manual",
          initialCheckin,
        })
        toast.success(`已添加 QQ ${cleanQq}`)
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
          {isEditing ? "编辑 QQ 账号资产" : "新增 QQ 账号资产"}
        </DialogTitle>
        <DialogDescription>
          登记自有 QQ 号的昵称、密码、绑定手机、安全设备与防回收保活周期。
        </DialogDescription>
      </DialogHeader>

      <DialogBody>
        <form
          id="qq-account-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-4"
        >
          {errorMsg ? <FieldError>{errorMsg}</FieldError> : null}

          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="qq-number">QQ 号 *</FieldLabel>
                <Input
                  id="qq-number"
                  required
                  inputMode="numeric"
                  className="font-mono"
                  placeholder="5–12 位数字，如 123456789"
                  value={qqNumber}
                  onChange={(e) =>
                    setQqNumber(e.target.value.replace(/[^\d]/g, ""))
                  }
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="qq-nickname">昵称 / 归属</FieldLabel>
                <Input
                  id="qq-nickname"
                  placeholder="如：个人主号 / 小号 / 工作号"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel>账号状态</FieldLabel>
                <Select
                  value={status}
                  onValueChange={(val) => {
                    if (val) setStatus(val as QqAccountStatus)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>{QQ_STATUS_META[status].label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {QQ_ACCOUNT_STATUSES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {QQ_STATUS_META[key].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="qq-interval">保活周期（天）</FieldLabel>
                <Input
                  id="qq-interval"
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
                <FieldLabel htmlFor="qq-phone">绑定手机号</FieldLabel>
                <Input
                  id="qq-phone"
                  className="font-mono"
                  placeholder="138xxxx0000"
                  value={boundPhone}
                  onChange={(e) => setBoundPhone(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="qq-password">
                登录密码（本地存放，列表默认脱敏）
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="qq-password"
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
              <FieldLabel htmlFor="qq-email">
                关联 QQ 邮箱 / 别名邮箱
              </FieldLabel>
              <Input
                id="qq-email"
                className="font-mono"
                placeholder={
                  qqNumber.trim()
                    ? `留空默认 ${qqNumber.trim()}@qq.com`
                    : "留空自动生成 <QQ号>@qq.com"
                }
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>关联用途 / 服务</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {QQ_SERVICE_PRESETS.map((srv) => {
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
              <FieldLabel htmlFor="qq-tags">自定义标签</FieldLabel>
              <Input
                id="qq-tags"
                placeholder="逗号分隔，例如：主号, 小号, 家庭, 业务测试"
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

            <Field>
              <FieldLabel htmlFor="qq-security">密保 / 安全设备说明</FieldLabel>
              <Input
                id="qq-security"
                placeholder="如：已开设备锁、绑定本人手机 QQ 安全中心"
                value={securityNote}
                onChange={(e) => setSecurityNote(e.target.value)}
              />
              <FieldDescription>
                记录实名归属、设备锁或紧急联系人情况，防止遗忘找回条件。
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="qq-notes">备注</FieldLabel>
              <Textarea
                id="qq-notes"
                rows={3}
                placeholder="记录注册年份、群用途、等级或换绑提醒等"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>

            <AccountExitFields
              idPrefix="qq"
              exitId={exitId}
              browserProfile={browserProfile}
              registeredIp={registeredIp}
              onExitIdChange={setExitId}
              onBrowserProfileChange={setBrowserProfile}
              onRegisteredIpChange={setRegisteredIp}
            />

            {!isEditing ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="qq-initial-checkin"
                  checked={initialCheckin}
                  onCheckedChange={(checked) =>
                    setInitialCheckin(Boolean(checked))
                  }
                />
                <label
                  htmlFor="qq-initial-checkin"
                  className="cursor-pointer text-sm text-foreground"
                >
                  添加时同步记录一次当前保活打卡
                </label>
              </div>
            ) : null}
          </FieldGroup>
        </form>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" form="qq-account-form" loading={submitting}>
          {isEditing ? "保存修改" : "添加 QQ 号"}
        </Button>
      </DialogFooter>
    </>
  )
}

type QqAccountFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  account: QqAssetAccount | null
  defaultKeepaliveDays: number
  onSaved: () => Promise<void>
}

export const QqAccountFormDialog = ({
  open,
  onOpenChange,
  account,
  defaultKeepaliveDays,
  onSaved,
}: QqAccountFormDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="md">
      {open ? (
        <QqFormInner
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
