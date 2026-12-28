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
  ACCOUNT_PLATFORM_STATUSES,
  type AccountPlatformDefinition,
  type AccountPlatformStatus,
  generateAccountPassword,
} from "@shared/accounts"
import type { PlatformAssetAccount } from "@shared/api-contract"
import { createPlatformAsset, updatePlatformAsset } from "@shared/client-api"
import { describeError } from "@shared/format"
import { Eye, EyeOff, KeyRound } from "lucide-react"
import { useState } from "react"
import { AccountLineFields } from "./AccountLineFields"
import { PLATFORM_STATUS_META } from "./shared"

type PlatformFormInnerProps = {
  config: AccountPlatformDefinition
  account: PlatformAssetAccount | null
  onClose: () => void
  onSaved: () => Promise<void>
}

const PlatformFormInner = ({
  config,
  account,
  onClose,
  onSaved,
}: PlatformFormInnerProps) => {
  const isEditing = account !== null
  const [handle, setHandle] = useState(account?.handle ?? "")
  const [displayName, setDisplayName] = useState(account?.displayName ?? "")
  const [boundEmail, setBoundEmail] = useState(account?.boundEmail ?? "")
  const [boundPhone, setBoundPhone] = useState(account?.boundPhone ?? "")
  const [password, setPassword] = useState(account?.password ?? "")
  const [showPassword, setShowPassword] = useState(false)
  const [securityNote, setSecurityNote] = useState(account?.securityNote ?? "")
  const [status, setStatus] = useState<AccountPlatformStatus>(
    account?.status ?? "active"
  )
  const [services, setServices] = useState<string[]>(
    account && account.services.length > 0
      ? account.services
      : config.services[0]
        ? [config.services[0]]
        : []
  )
  const [tagsText, setTagsText] = useState(account?.tags.join(", ") ?? "")
  const [keepaliveIntervalDays, setKeepaliveIntervalDays] = useState(
    account?.keepaliveIntervalDays ?? config.defaultKeepaliveDays
  )
  const [initialCheckin, setInitialCheckin] = useState(true)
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
    const normalized = config.normalizeHandle(handle)
    const handleErr = config.validateHandle(normalized)
    if (handleErr) {
      setErrorMsg(handleErr)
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
        handle: normalized,
        displayName: displayName.trim(),
        boundEmail: boundEmail.trim(),
        boundPhone: boundPhone.trim(),
        password,
        securityNote: securityNote.trim(),
        status,
        services,
        tags: parsedTags,
        keepaliveIntervalDays: interval,
        lineId: lineId.trim(),
        browserProfile: browserProfile.trim(),
        registeredIp: registeredIp.trim(),
        notes,
      }
      if (isEditing) {
        await updatePlatformAsset(config.id, account.id, common)
        toast.success(`已更新 ${config.name} 账号 ${normalized}`)
      } else {
        await createPlatformAsset(config.id, {
          ...common,
          source: "manual",
          initialCheckin,
        })
        toast.success(`已添加 ${config.name} 账号 ${normalized}`)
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
          {isEditing
            ? `编辑 ${config.name} 账号资产`
            : `新增 ${config.name} 账号资产`}
        </DialogTitle>
        <DialogDescription>{config.description}</DialogDescription>
      </DialogHeader>

      <DialogBody>
        <form
          id={`platform-account-form-${config.id}`}
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-4"
        >
          {errorMsg ? <FieldError>{errorMsg}</FieldError> : null}

          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="pf-handle">
                  {config.handleLabel} *
                </FieldLabel>
                <Input
                  id="pf-handle"
                  required
                  className="font-mono"
                  placeholder={config.handlePlaceholder}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                />
                <FieldDescription>{config.handleHint}</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="pf-name">
                  {config.displayNameLabel}
                </FieldLabel>
                <Input
                  id="pf-name"
                  placeholder={config.displayNamePlaceholder}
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
                    if (val) setStatus(val as AccountPlatformStatus)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {PLATFORM_STATUS_META[status].label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ACCOUNT_PLATFORM_STATUSES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {PLATFORM_STATUS_META[key].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="pf-interval">保活周期（天）</FieldLabel>
                <Input
                  id="pf-interval"
                  type="number"
                  min={1}
                  max={730}
                  value={keepaliveIntervalDays}
                  onChange={(e) =>
                    setKeepaliveIntervalDays(
                      Number(e.target.value) || config.defaultKeepaliveDays
                    )
                  }
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="pf-phone">
                  {config.boundPhoneLabel}
                </FieldLabel>
                <Input
                  id="pf-phone"
                  className="font-mono"
                  placeholder={config.boundPhonePlaceholder}
                  value={boundPhone}
                  onChange={(e) => setBoundPhone(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="pf-email">
                {config.boundEmailLabel}
              </FieldLabel>
              <Input
                id="pf-email"
                className="font-mono"
                placeholder={config.boundEmailPlaceholder}
                value={boundEmail}
                onChange={(e) => setBoundEmail(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="pf-password">
                {config.passwordLabel}
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id="pf-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="可选，留空表示不记录"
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
              <FieldDescription>{config.passwordHint}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>关联用途 / 服务</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {config.services.map((srv) => {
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
              <FieldLabel htmlFor="pf-tags">自定义标签</FieldLabel>
              <Input
                id="pf-tags"
                placeholder="逗号分隔，例如：主号, 海外, 工作"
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
              <FieldLabel htmlFor="pf-security">
                {config.securityNoteLabel}
              </FieldLabel>
              <Input
                id="pf-security"
                placeholder={config.securityNotePlaceholder}
                value={securityNote}
                onChange={(e) => setSecurityNote(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="pf-notes">备注</FieldLabel>
              <Textarea
                id="pf-notes"
                rows={3}
                placeholder="记录用途、认证信息、续费/保号到期日或设备注意事项"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>

            <AccountLineFields
              idPrefix="pf"
              lineId={lineId}
              browserProfile={browserProfile}
              registeredIp={registeredIp}
              onLineIdChange={setLineId}
              onBrowserProfileChange={setBrowserProfile}
              onRegisteredIpChange={setRegisteredIp}
            />

            {!isEditing ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="pf-initial-checkin"
                  checked={initialCheckin}
                  onCheckedChange={(checked) =>
                    setInitialCheckin(Boolean(checked))
                  }
                />
                <label
                  htmlFor="pf-initial-checkin"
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
        <Button
          type="submit"
          form={`platform-account-form-${config.id}`}
          loading={submitting}
        >
          {isEditing ? "保存修改" : `添加 ${config.name} 账号`}
        </Button>
      </DialogFooter>
    </>
  )
}

type PlatformAccountFormDialogProps = {
  config: AccountPlatformDefinition
  open: boolean
  onOpenChange: (open: boolean) => void
  account: PlatformAssetAccount | null
  onSaved: () => Promise<void>
}

export const PlatformAccountFormDialog = ({
  config,
  open,
  onOpenChange,
  account,
  onSaved,
}: PlatformAccountFormDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="md">
      {open ? (
        <PlatformFormInner
          key={`${config.id}:${account?.id ?? "new"}`}
          config={config}
          account={account}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
