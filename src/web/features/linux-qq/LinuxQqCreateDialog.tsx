import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import type { LinuxQqCreateBody } from "@shared/api-contract"
import { useState } from "react"
import { useCreateLinuxQqInstance } from "./queries"

const suggestNextLinuxQqName = (existingNames: string[]): string => {
  const existing = new Set(existingNames.map((s) => s.trim()).filter(Boolean))
  for (let i = 1; i <= 999; i += 1) {
    const candidate = `linux-qq-${i}`
    if (!existing.has(candidate)) return candidate
  }
  return "linux-qq-1000"
}

export const LinuxQqCreateDialog = ({
  open,
  onOpenChange,
  imageReady,
  existingNames,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  imageReady: boolean
  existingNames: string[]
}) => {
  const createMutation = useCreateLinuxQqInstance()
  const suggestedName = suggestNextLinuxQqName(existingNames)
  const [name, setName] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState("")
  const [geometry, setGeometry] = useState("1024x768")
  const [depth, setDepth] = useState<"16" | "24">("16")
  const [memoryLimitMb, setMemoryLimitMb] = useState("768")
  const [cpus, setCpus] = useState("1")
  const [shmSizeMb, setShmSizeMb] = useState("128")
  const [maxOldSpaceMb, setMaxOldSpaceMb] = useState("256")
  const [proxyUrl, setProxyUrl] = useState("")
  const [restartPolicy, setRestartPolicy] =
    useState<LinuxQqCreateBody["restartPolicy"]>("always")

  const resolvedName = name ?? suggestedName

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setName(null)
      setRestartPolicy("always")
    }
    onOpenChange(nextOpen)
  }

  const handleSubmit = async () => {
    await createMutation.mutateAsync({
      name: resolvedName.trim() || undefined,
      displayName: displayName.trim(),
      geometry: geometry.trim() || "1024x768",
      depth: depth === "24" ? 24 : 16,
      memoryLimitMb: Number.parseInt(memoryLimitMb, 10) || 768,
      cpus: Number.parseFloat(cpus) || 1,
      shmSizeMb: Number.parseInt(shmSizeMb, 10) || 128,
      maxOldSpaceMb: Number.parseInt(maxOldSpaceMb, 10) || 256,
      proxyUrl: proxyUrl.trim(),
      restartPolicy,
      autoStart: true,
    })
    setName(null)
    setDisplayName("")
    setProxyUrl("")
    setRestartPolicy("always")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>新建纯官方 Linux QQ 容器</DialogTitle>
          <DialogDescription>
            使用 freewind/linux-qq:latest 镜像，无
            NapCat/机器人注入。每个实例自动分配独立
            hostname、machine-id、数据目录和仅本机监听的 VNC
            端口，默认停在登录页不登录。
          </DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="lqq-name">容器名（可选）</FieldLabel>
              <Input
                id="lqq-name"
                value={resolvedName}
                disabled={createMutation.isPending}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="lqq-display">显示名（可选）</FieldLabel>
              <Input
                id="lqq-display"
                placeholder="例如 小号 A / 备用号"
                value={displayName}
                disabled={createMutation.isPending}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="lqq-geom">分辨率</FieldLabel>
              <Input
                id="lqq-geom"
                value={geometry}
                disabled={createMutation.isPending}
                onChange={(e) => setGeometry(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>色深</FieldLabel>
              <Select
                value={depth}
                onValueChange={(v) => setDepth(v === "24" ? "24" : "16")}
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="16">16 位（最省）</SelectItem>
                  <SelectItem value="24">24 位（真彩）</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="lqq-mem">内存上限 MB</FieldLabel>
              <Input
                id="lqq-mem"
                inputMode="numeric"
                value={memoryLimitMb}
                disabled={createMutation.isPending}
                onChange={(e) => setMemoryLimitMb(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field>
              <FieldLabel htmlFor="lqq-cpus">CPU 核数</FieldLabel>
              <Input
                id="lqq-cpus"
                value={cpus}
                disabled={createMutation.isPending}
                onChange={(e) => setCpus(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="lqq-shm">SHM MB</FieldLabel>
              <Input
                id="lqq-shm"
                inputMode="numeric"
                value={shmSizeMb}
                disabled={createMutation.isPending}
                onChange={(e) => setShmSizeMb(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="lqq-heap">JS 堆上限</FieldLabel>
              <Input
                id="lqq-heap"
                inputMode="numeric"
                value={maxOldSpaceMb}
                disabled={createMutation.isPending}
                onChange={(e) => setMaxOldSpaceMb(e.target.value)}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="lqq-proxy">代理出口（可选）</FieldLabel>
            <Input
              id="lqq-proxy"
              placeholder="例如 http://192.168.1.2:7890 或 socks5://..."
              value={proxyUrl}
              disabled={createMutation.isPending}
              onChange={(e) => setProxyUrl(e.target.value)}
            />
            <FieldDescription>
              用于给不同账号分配独立出口 IP，留空则直连。
            </FieldDescription>
          </Field>

          <Field>
            <FieldLabel>重启策略</FieldLabel>
            <Select
              value={restartPolicy}
              onValueChange={(v) => {
                if (v === "no" || v === "unless-stopped" || v === "always") {
                  setRestartPolicy(v)
                }
              }}
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="always">always</SelectItem>
                <SelectItem value="unless-stopped">unless-stopped</SelectItem>
                <SelectItem value="no">no</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            取消
          </Button>
          <Button
            disabled={!imageReady || createMutation.isPending}
            onClick={() => void handleSubmit()}
          >
            {createMutation.isPending ? "创建中..." : "创建并启动"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
