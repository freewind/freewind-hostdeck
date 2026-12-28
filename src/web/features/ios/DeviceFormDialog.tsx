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
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  IosDevice,
  IosDeviceInput,
  IosJailbreakType,
} from "@shared/api-contract"
import { type FormEvent, useState } from "react"

type DeviceFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  device: IosDevice | null
  submitting: boolean
  onSubmit: (payload: IosDeviceInput) => Promise<void>
}

export const DeviceFormDialog = ({
  open,
  onOpenChange,
  device,
  submitting,
  onSubmit,
}: DeviceFormDialogProps) => {
  const [id, setId] = useState(device?.id ?? "")
  const [name, setName] = useState(device?.name ?? "")
  const [host, setHost] = useState(device?.host ?? "")
  const [port, setPort] = useState(String(device?.port ?? 22))
  const [username, setUsername] = useState(device?.username ?? "root")
  const [sshAlias, setSshAlias] = useState(device?.sshAlias ?? "")
  const [identityFile, setIdentityFile] = useState(
    device?.identityFile ?? "~/.ssh/id_ed25519"
  )
  const [jailbreakType, setJailbreakType] = useState<IosJailbreakType>(
    device?.jailbreakType ?? "auto"
  )
  const [modelHint, setModelHint] = useState(device?.modelHint ?? "")
  const [osHint, setOsHint] = useState(device?.osHint ?? "")
  const [notes, setNotes] = useState(device?.notes ?? "")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const cleanName = name.trim()
    const cleanHost = host.trim()
    const parsedPort = Number.parseInt(port, 10)
    if (!cleanName || !cleanHost) {
      setError("请填写设备名称和 IP / 主机名")
      return
    }
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError("SSH 端口必须是 1~65535 的整数")
      return
    }
    setError(null)
    await onSubmit({
      ...(device ? {} : id.trim() ? { id: id.trim() } : {}),
      name: cleanName,
      host: cleanHost,
      port: parsedPort,
      username: username.trim() || "root",
      sshAlias: sshAlias.trim() || null,
      identityFile: identityFile.trim() || null,
      jailbreakType,
      modelHint: modelHint.trim() || null,
      osHint: osHint.trim() || null,
      notes: notes.trim() || null,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {device ? "编辑 iOS 设备" : "添加 iOS 设备"}
          </DialogTitle>
          <DialogDescription>
            使用 SSH 免密密钥连接已越狱设备，不保存任何明文密码。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {!device ? (
            <div className="space-y-1">
              <Label htmlFor="ios-dev-id">设备 ID（可选）</Label>
              <Input
                id="ios-dev-id"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="例如 ipad-pro（留空自动生成）"
                className="font-mono"
              />
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ios-dev-name">设备名称</Label>
              <Input
                id="ios-dev-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="iPad Air 2"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ios-dev-jb">越狱类型</Label>
              <Select
                value={jailbreakType}
                onValueChange={(val) =>
                  setJailbreakType(
                    val === "rootful" || val === "rootless" ? val : "auto"
                  )
                }
              >
                <SelectTrigger id="ios-dev-jb" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动探测</SelectItem>
                  <SelectItem value="rootless">rootless（/var/jb）</SelectItem>
                  <SelectItem value="rootful">rootful（/）</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_96px_110px]">
            <div className="space-y-1">
              <Label htmlFor="ios-dev-host">IP / 主机名</Label>
              <Input
                id="ios-dev-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.87"
                className="font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ios-dev-port">端口</Label>
              <Input
                id="ios-dev-port"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="22"
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ios-dev-user">用户名</Label>
              <Input
                id="ios-dev-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
                className="font-mono"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ios-dev-alias">SSH 别名（展示用）</Label>
              <Input
                id="ios-dev-alias"
                value={sshAlias}
                onChange={(e) => setSshAlias(e.target.value)}
                placeholder="ipad-air-2"
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ios-dev-key">私钥路径</Label>
              <Input
                id="ios-dev-key"
                value={identityFile}
                onChange={(e) => setIdentityFile(e.target.value)}
                placeholder="~/.ssh/id_ed25519"
                className="font-mono"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ios-dev-model">型号备注</Label>
              <Input
                id="ios-dev-model"
                value={modelHint}
                onChange={(e) => setModelHint(e.target.value)}
                placeholder="iPad5,3"
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ios-dev-os">系统版本备注</Label>
              <Input
                id="ios-dev-os"
                value={osHint}
                onChange={(e) => setOsHint(e.target.value)}
                placeholder="iPadOS 15.7.1"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="ios-dev-notes">备注</Label>
            <Textarea
              id="ios-dev-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="越狱方案、特殊路径或用途说明"
              rows={2}
            />
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "保存中…" : device ? "保存修改" : "添加设备"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
