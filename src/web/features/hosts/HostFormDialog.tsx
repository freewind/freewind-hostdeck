import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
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
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { HostSource, HostTestResult } from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  type HostIconColorKey,
  type HostIconKey,
  type HostNetworkKind,
  validateHostAddress,
} from "@shared/hosts"
import { ExpiryDatePicker } from "@web/components/custom/ExpiryDatePicker"
import { HostIconPicker } from "@web/components/custom/HostIconPicker"
import { HostNetworkKindPicker } from "@web/components/custom/HostNetworkKindPicker"
import { CheckCircle2, PlugZap, TriangleAlert } from "lucide-react"
import { type FormEvent, useState } from "react"
import { useTestRemoteHost } from "./queries"

export type HostFormInitialValue = {
  editingHostId: string | null
  name: string
  host: string
  port: number
  source: HostSource
  instanceId: string | null
  enabled: boolean
  expiresAt: number | null
  icon: HostIconKey | null
  iconColor: HostIconColorKey | null
  networkKind: HostNetworkKind | null
}

export type HostFormSubmitPayload = {
  name: string
  host: string
  port: number
  source: HostSource
  instanceId: string | null
  enabled: boolean
  expiresAt: number | null
  icon: HostIconKey | null
  iconColor: HostIconColorKey | null
  networkKind: HostNetworkKind | null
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
  const [enabled, setEnabled] = useState(initial.enabled)
  const [expiresAt, setExpiresAt] = useState<number | null>(initial.expiresAt)
  const [icon, setIcon] = useState<HostIconKey | null>(initial.icon)
  const [iconColor, setIconColor] = useState<HostIconColorKey | null>(
    initial.iconColor
  )
  const [networkKind, setNetworkKind] = useState<HostNetworkKind | null>(
    initial.networkKind
  )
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
    await onSubmit({
      name: trimmedName,
      host: addressCheck.value,
      port,
      source: initial.source,
      instanceId: initial.instanceId,
      enabled,
      expiresAt,
      icon,
      iconColor,
      networkKind,
    })
  }

  const displayError = localError ?? submitError

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑远程主机" : "添加远程主机"}</DialogTitle>
          <DialogDescription>
            填入目标电脑局域网
            IP（或扫描带入的地址）与端口，保存后将作为顶部标签页展示。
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
            <Label htmlFor="host-form-icon">图标与颜色</Label>
            <HostIconPicker
              id="host-form-icon"
              icon={icon}
              iconColor={iconColor}
              disabled={submitting}
              onChange={(next) => {
                setIcon(next.icon)
                setIconColor(next.iconColor)
              }}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="host-form-network-kind">网络类型（可选）</Label>
            <HostNetworkKindPicker
              id="host-form-network-kind"
              value={networkKind}
              disabled={submitting}
              onChange={setNetworkKind}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="host-form-expires">到期日期（可选）</Label>
            <ExpiryDatePicker
              id="host-form-expires"
              value={expiresAt}
              disabled={submitting}
              onChange={setExpiresAt}
            />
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
            <Alert variant={testResult.reachable ? "default" : "destructive"}>
              {testResult.reachable ? (
                <CheckCircle2 aria-hidden="true" />
              ) : (
                <TriangleAlert aria-hidden="true" />
              )}
              <AlertTitle>{testResult.message}</AlertTitle>
              {testResult.displayName || testResult.lanIp ? (
                <AlertDescription className="text-xs">
                  {[
                    testResult.displayName
                      ? `主机：${testResult.displayName}`
                      : null,
                    testResult.platform ? `系统：${testResult.platform}` : null,
                    testResult.lanIp ? `局域网 IP：${testResult.lanIp}` : null,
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
                <Spinner aria-hidden="true" />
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
