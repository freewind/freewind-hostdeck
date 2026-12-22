import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import type {
  FlClashConnection,
  FlClashMode,
  FlClashProxiesResponse,
  FlClashRoutingResponse,
  FlClashStatus,
} from "@shared/api-contract"
import { resolveExitChain } from "@shared/flclash-rules"
import { describeError, formatBytes } from "@shared/format"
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

const BUILTIN_DIRECT_TARGETS = new Set(["DIRECT", "REJECT", "PASS"])

type ActiveProxyNode = {
  name: string
  connections: number
  chainText: string
}

const formatConnectionChain = (chains: readonly string[]): string => {
  // Mihomo connection.chains 顺序为 [出口节点, ..., 入口策略组]，反转后即为「策略组 → ... → 出口节点」
  return [...chains].reverse().join(" → ")
}

const collectActiveProxyNodes = (
  connections: readonly FlClashConnection[] | undefined,
  fallbackChain: readonly { name: string; isNode: boolean }[],
  mode: FlClashMode | null
): ActiveProxyNode[] => {
  if (mode === "direct") {
    return [
      {
        name: "DIRECT",
        connections: connections?.length ?? 0,
        chainText: "DIRECT",
      },
    ]
  }
  const counts = new Map<string, ActiveProxyNode>()
  for (const conn of connections ?? []) {
    const exit = conn.chains.at(0)
    if (!exit || BUILTIN_DIRECT_TARGETS.has(exit)) continue
    const chainText = formatConnectionChain(conn.chains)
    const existing = counts.get(exit)
    if (existing) {
      existing.connections += 1
    } else {
      counts.set(exit, { name: exit, connections: 1, chainText })
    }
  }
  if (counts.size > 0) {
    return [...counts.values()].sort((a, b) => b.connections - a.connections)
  }
  const fallbackNode = fallbackChain.at(-1)?.name
  if (fallbackNode) {
    const chainText =
      fallbackChain.length > 0
        ? fallbackChain.map((hop) => hop.name).join(" → ")
        : fallbackNode
    return [{ name: fallbackNode, connections: 0, chainText }]
  }
  return []
}

type StatusCardsProps = {
  status: FlClashStatus | undefined
  proxies: FlClashProxiesResponse | undefined
  routing: FlClashRoutingResponse | undefined
  connections?: readonly FlClashConnection[]
}

export const StatusCards = ({
  status,
  proxies,
  routing,
  connections,
}: StatusCardsProps) => {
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

  const preferredStartGroup =
    currentMode === "global" ? "GLOBAL" : routing?.matchTarget
  const exitChain = resolveExitChain(
    proxies?.proxies ?? [],
    preferredStartGroup
  )
  const activeNodes = collectActiveProxyNodes(
    connections,
    exitChain,
    currentMode
  )
  const exitChainSummary =
    exitChain.length > 1 ? exitChain.map((hop) => hop.name).join(" → ") : null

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

      <Card className="min-w-0 gap-1.5 py-3">
        <CardHeader className="px-4">
          <CardDescription>
            {activeNodes.length > 1
              ? `使用中节点（${activeNodes.length}）`
              : "当前节点"}
          </CardDescription>
          {activeNodes.length <= 1 ? (
            <CardTitle className="break-words text-base">
              {activeNodes[0]?.name ?? "—"}
            </CardTitle>
          ) : null}
        </CardHeader>
        {activeNodes.length > 1 ? (
          <CardContent className="flex flex-col gap-1.5 px-4">
            {activeNodes.map((node) => (
              <div
                key={node.name}
                title={`${node.chainText}（${node.connections} 条连接）`}
                className="flex min-w-0 items-center justify-between gap-2 rounded-md border bg-muted/40 px-2.5 py-1 text-xs"
              >
                <span className="min-w-0 truncate font-medium">
                  {node.chainText}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                  {`${node.connections} 连接`}
                </span>
              </div>
            ))}
          </CardContent>
        ) : currentMode !== "direct" &&
          (activeNodes[0]?.chainText.includes(" → ") || exitChainSummary) ? (
          <CardContent className="px-4 text-xs text-muted-foreground break-words">
            {activeNodes[0]?.chainText.includes(" → ")
              ? activeNodes[0].chainText
              : exitChainSummary}
          </CardContent>
        ) : null}
      </Card>

      <Card className="min-w-0 gap-1 py-3">
        <CardHeader className="px-4">
          <CardDescription>实时速率</CardDescription>
          <CardTitle className="break-words text-base tabular-nums">
            {status === undefined ||
            (status.traffic.downloadRate === null &&
              status.traffic.uploadRate === null)
              ? "—"
              : `下载 ${status.traffic.downloadRate === null ? "—" : `${formatBytes(status.traffic.downloadRate)}/s`} · 上传 ${status.traffic.uploadRate === null ? "—" : `${formatBytes(status.traffic.uploadRate)}/s`}`}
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
