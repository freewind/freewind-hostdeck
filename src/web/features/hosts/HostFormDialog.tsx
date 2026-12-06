import type { HostSource, HostTestResult } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { validateHostAddress } from "@shared/hosts"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Button } from "@web/components/ui/button"
import { Checkbox } from "@web/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import {
  CheckCircle2,
  LoaderCircle,
  PlugZap,
  TriangleAlert,
} from "lucide-react"
import { type FormEvent, useState } from "react"
import { useTestRemoteHost } from "./queries"

export type HostFormInitialValue = {
  editingHostId: string | null
  name: string
  host: string
  port: number
  hasExistingPassword: boolean
  source: HostSource
  mdnsId: string | null
  enabled: boolean
}

export type HostFormSubmitPayload = {
  name: string
  host: string
  port: number
  password: string | undefined
  source: HostSource
  mdnsId: string | null
  enabled: boolean
}

type HostFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: HostFormInitialValue
  submitting: boolean
  submitError: string | null
  onSubmit: (payload: HostFormSubmitPayload) => Promise<void>
}

export const HostFormDialog = ({
  open,
  onOpenChange,
  initial,
  submitting,
  submitError,
  onSubmit,
}: HostFormDialogProps) => {
  const isEdit = initial.editingHostId !== null
  const [name, setName] = useState(initial.name)
  const [host, setHost] = useState(initial.host)
  const [portText, setPortText] = useState(String(initial.port))
  const [password, setPassword] = useState("")
  const [clearPassword, setClearPassword] = useState(false)
  const [enabled, setEnabled] = useState(initial.enabled)
  const [localError, setLocalError] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<HostTestResult | null>(null)

  const testMutation = useTestRemoteHost()

  const parsePort = (): number | null => {
    const num = Number(portText.trim())
    if (!Number.isInteger(num) || num < 1 || num > 65535) return null
    return num
  }

  const handleTest = async (): Promise<void> => {
    setLocalError(null)
    setTestResult(null)
    const addressCheck = validateHostAddress(host)
    if (!addressCheck.ok) {
      setLocalError(addressCheck.message)
      return
    }
    const port = parsePort()
    if (port === null) {
      setLocalError("端口必须是 1-65535 的整数")
      return
    }
    try {
      const result = await testMutation.mutateAsync({
        host: addressCheck.value,
        port,
        password: clearPassword ? "" : password || undefined,
        existingHostId:
          isEdit && !clearPassword && !password
            ? (initial.editingHostId ?? undefined)
            : undefined,
      })
      setTestResult(result)
      if (!name.trim() && result.displayName) {
        setName(result.displayName)
      }
    } catch (error) {
      setLocalError(describeError(error))
    }
  }

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault()
    setLocalError(null)
    const trimmedName = name.trim()
    if (!trimmedName) {
      setLocalError("请输入主机名称")
      return
    }
    const addressCheck = validateHostAddress(host)
    if (!addressCheck.ok) {
      setLocalError(addressCheck.message)
      return
    }
    const port = parsePort()
    if (port === null) {
      setLocalError("端口必须是 1-65535 的整数")
      return
    }
    let nextPassword: string | undefined
    if (isEdit) {
      if (clearPassword) nextPassword = ""
      else if (password.length > 0) nextPassword = password
      else nextPassword = undefined
    } else {
      nextPassword = password
    }
    await onSubmit({
      name: trimmedName,
      host: addressCheck.value,
      port,
      password: nextPassword,
      source: initial.source,
      mdnsId: initial.mdnsId,
      enabled,
    })
  }

  const displayError = localError ?? submitError

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑远程主机" : "添加远程主机"}</DialogTitle>
          <DialogDescription>
            填入目标电脑局域网 IP（或 mDNS 带入的注册
            IP）与端口，保存后将作为顶部标签页展示。
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-2">
            <Label htmlFor="host-form-name">名称</Label>
            <Input
              id="host-form-name"
              placeholder="例如：客厅 Mac mini"
              value={name}
              disabled={submitting}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_7rem]">
            <div className="space-y-2">
              <Label htmlFor="host-form-ip">IP 或主机名</Label>
              <Input
                id="host-form-ip"
                placeholder="192.168.1.88"
                value={host}
                disabled={submitting}
                onChange={(event) => {
                  setHost(event.target.value)
                  setTestResult(null)
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="host-form-port">端口</Label>
              <Input
                id="host-form-port"
                inputMode="numeric"
                value={portText}
                disabled={submitting}
                onChange={(event) => {
                  setPortText(event.target.value)
                  setTestResult(null)
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="host-form-password">目标主机访问密码</Label>
            <Input
              id="host-form-password"
              type="password"
              placeholder={
                isEdit && initial.hasExistingPassword
                  ? "已配置密码，留空则保持不变"
                  : "对应目标主机 .env 中的 COMPUTER_MANAGER_PASSWORD"
              }
              value={password}
              disabled={submitting || clearPassword}
              onChange={(event) => {
                setPassword(event.target.value)
                setTestResult(null)
              }}
            />
            {isEdit && initial.hasExistingPassword ? (
              <div className="flex items-center gap-2 pt-1">
                <Checkbox
                  id="host-form-clear-password"
                  checked={clearPassword}
                  disabled={submitting}
                  onCheckedChange={(checked) => {
                    setClearPassword(checked === true)
                    if (checked === true) setPassword("")
                    setTestResult(null)
                  }}
                />
                <Label
                  htmlFor="host-form-clear-password"
                  className="text-xs text-muted-foreground"
                >
                  清空已保存的密码
                </Label>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="host-form-enabled"
              checked={enabled}
              disabled={submitting}
              onCheckedChange={(checked) => setEnabled(checked === true)}
            />
            <Label htmlFor="host-form-enabled">在顶部主机标签栏显示</Label>
          </div>

          {testResult ? (
            <Alert
              variant={
                testResult.reachable && testResult.authenticated
                  ? "default"
                  : "destructive"
              }
            >
              {testResult.reachable && testResult.authenticated ? (
                <CheckCircle2 aria-hidden="true" />
              ) : (
                <TriangleAlert aria-hidden="true" />
              )}
              <AlertTitle>{testResult.message}</AlertTitle>
              {testResult.displayName || testResult.registeredIp ? (
                <AlertDescription className="text-xs">
                  {[
                    testResult.displayName
                      ? `主机：${testResult.displayName}`
                      : null,
                    testResult.platform ? `系统：${testResult.platform}` : null,
                    testResult.registeredIp
                      ? `mDNS 注册 IP：${testResult.registeredIp}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </AlertDescription>
              ) : null}
            </Alert>
          ) : null}

          {displayError ? (
            <Alert variant="destructive">
              <AlertDescription>{displayError}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              disabled={submitting || testMutation.isPending}
              onClick={() => void handleTest()}
            >
              {testMutation.isPending ? (
                <LoaderCircle aria-hidden="true" className="animate-spin" />
              ) : (
                <PlugZap aria-hidden="true" />
              )}
              测试连接
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "正在保存…" : "保存"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
