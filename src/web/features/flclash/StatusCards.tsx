import type { FlClashMode, FlClashStatus } from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { toast } from "sonner"
import { useSetFlClashMode } from "./queries"

const MODES: { value: FlClashMode; label: string }[] = [
  { value: "rule", label: "规则" },
  { value: "global", label: "全局" },
  { value: "direct", label: "直连" },
]

const normalizeMode = (raw: string | null | undefined): FlClashMode | null => {
  const lower = (raw ?? "").toLowerCase()
  if (lower === "rule" || lower === "global" || lower === "direct") return lower
  return null
}

type StatusCardsProps = {
  status: FlClashStatus | undefined
}

export const StatusCards = ({ status }: StatusCardsProps) => {
  const setMode = useSetFlClashMode()
  const controllerAvailable = status?.availability.state === "available"
  const currentMode = normalizeMode(status?.config.mode)

  const handleModeChange = async (values: string[]) => {
    const next = values[0] as FlClashMode | undefined
    if (!next || next === currentMode || setMode.isPending) return
    try {
      const result = await setMode.mutateAsync(next)
      toast.success(result.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const lanState =
    status?.config.allowLan === true
      ? "（允许局域网）"
      : status?.config.allowLan === false
        ? "（仅本机）"
        : ""

  return (
    <section
      aria-label="Mihomo/FLClash 状态"
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      <Card className="min-w-0 gap-1 py-3">
        <CardHeader className="px-4">
          <CardDescription>内核版本</CardDescription>
          <CardTitle className="break-words text-base tabular-nums">
            {status?.core.version ?? "—"}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 text-xs text-muted-foreground">
          {status?.controllerTarget
            ? `控制接口 ${status.controllerTarget}${status.config.mixedPort ? ` · 混合端口 ${status.config.mixedPort}${lanState}` : ""}`
            : status?.clientKind === "mihomo"
              ? "Mihomo 独立核心"
              : "FlClash 内嵌 Mihomo 核心"}
        </CardContent>
      </Card>

      <Card className="min-w-0 gap-2 py-3">
        <CardHeader className="px-4">
          <CardDescription>运行模式（热切换）</CardDescription>
          <CardTitle className="break-words text-base">
            {status?.config.mode ?? "—"}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <ToggleGroup
            variant="outline"
            size="sm"
            value={currentMode ? [currentMode] : []}
            onValueChange={(values) => void handleModeChange(values)}
          >
            {MODES.map((item) => (
              <ToggleGroupItem
                key={item.value}
                value={item.value}
                disabled={!controllerAvailable || setMode.isPending}
                aria-label={`切换到${item.label}模式`}
              >
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardContent>
      </Card>

      <Card className="min-w-0 gap-1 py-3">
        <CardHeader className="px-4">
          <CardDescription>TUN 配置</CardDescription>
          <CardTitle className="break-words text-base tabular-nums">
            {status?.config.tunEnabled === null ||
            status?.config.tunEnabled === undefined
              ? "—"
              : status.config.tunEnabled
                ? "已启用"
                : "未启用"}
          </CardTitle>
        </CardHeader>
      </Card>

      <Card className="min-w-0 gap-1 py-3">
        <CardHeader className="px-4">
          <CardDescription>下载速率</CardDescription>
          <CardTitle className="break-words text-base tabular-nums">
            {status?.traffic.downloadRate === null || status === undefined
              ? "—"
              : `${formatBytes(status.traffic.downloadRate)}/s`}
          </CardTitle>
        </CardHeader>
      </Card>

      <Card className="min-w-0 gap-1 py-3">
        <CardHeader className="px-4">
          <CardDescription>上传速率</CardDescription>
          <CardTitle className="break-words text-base tabular-nums">
            {status?.traffic.uploadRate === null || status === undefined
              ? "—"
              : `${formatBytes(status.traffic.uploadRate)}/s`}
          </CardTitle>
        </CardHeader>
      </Card>

      <Card className="min-w-0 gap-1 py-3">
        <CardHeader className="px-4">
          <CardDescription>累计流量</CardDescription>
          <CardTitle className="break-words text-base tabular-nums">
            {status?.traffic.downloadTotal === null || status === undefined
              ? "—"
              : `下载 ${formatBytes(status.traffic.downloadTotal)} · 上传 ${formatBytes(status.traffic.uploadTotal ?? 0)}`}
          </CardTitle>
        </CardHeader>
      </Card>
    </section>
  )
}
