import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type {
  WireguardTopology,
  WireguardTopologyEdge,
  WireguardTopologyLanSubnet,
  WireguardTopologyNode,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  Cable,
  Laptop,
  Network,
  RefreshCw,
  Router,
  Server,
  TriangleAlert,
  Wifi,
} from "lucide-react"
import { useMemo, useState } from "react"

const formatHandshakeAge = (seconds: number | null): string => {
  if (seconds === null) return "从未握手"
  if (seconds < 60) return `${seconds} 秒前`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`
  return `${Math.floor(seconds / 86400)} 天前`
}

const formatSampleTime = (unixSec: number): string =>
  new Date(unixSec * 1000).toLocaleTimeString("zh-CN", { hour12: false })

const stripPort = (addr: string | null): string | null => {
  if (!addr) return null
  if (addr.startsWith("[")) return addr.split("]")[0]?.slice(1) ?? addr
  return addr.split(":")[0] ?? addr
}

const nodePrimaryIp = (node: WireguardTopologyNode): string => {
  const ifaceAddr = node.interfaces.find((i) => i.address)?.address
  if (ifaceAddr) return ifaceAddr.split("/")[0] ?? ifaceAddr
  return stripPort(node.hostAddress) ?? "—"
}

type PositionedNode = {
  id: string
  label: string
  sublabel: string
  badge: string
  role: "peer" | "relay" | "gateway" | "lan_bus"
  online: boolean
  x: number
  y: number
  w: number
  h: number
}

const NODE_W = 190
const NODE_H = 68
const COL_GAP = 128
const ROW_GAP = 36
const PAD_X = 28
const PAD_Y = 48

type GraphLayout = {
  width: number
  height: number
  nodes: PositionedNode[]
  nodeById: Map<string, PositionedNode>
  edges: WireguardTopologyEdge[]
  columns: { title: string; x: number }[]
}

const computeGraphLayout = (topology: WireguardTopology): GraphLayout => {
  const gatewayIds = new Set<string>()
  for (const lan of topology.lanSubnets) {
    for (const gwId of lan.gatewayNodeIds) gatewayIds.add(gwId)
  }

  const wgEdges = topology.edges.filter((e) => e.kind === "wireguard")
  const bridgeEdges = topology.edges.filter((e) => e.kind === "lan_bridge")

  const peers = topology.nodes.filter((n) => n.kind === "peer")
  const relays = topology.nodes.filter(
    (n) => n.kind === "host" && n.interfaces.length > 0 && !gatewayIds.has(n.id)
  )
  const gateways = topology.nodes.filter(
    (n) => n.kind === "host" && gatewayIds.has(n.id)
  )

  const colSpecs: { title: string; items: PositionedNode[] }[] = []

  // 局域网在左，外网在右
  if (topology.lanSubnets.length > 0) {
    colSpecs.push({
      title: "局域网段",
      items: topology.lanSubnets.map((lan) => {
        const hostCount = lan.devices.filter((d) => d.hasHostDeck).length
        const otherCount = lan.devices.filter((d) => !d.hasHostDeck).length
        return {
          id: `lan-net:${lan.cidr}`,
          label: lan.cidr,
          sublabel: `${hostCount} 台主控主机 · ${otherCount} 台其他设备`,
          badge: "LAN",
          role: "lan_bus",
          online: true,
          x: 0,
          y: 0,
          w: NODE_W + 16,
          h: NODE_H,
        }
      }),
    })
  }

  if (gateways.length > 0) {
    colSpecs.push({
      title: "桥接网关",
      items: gateways.map((n) => ({
        id: n.id,
        label: n.name,
        sublabel: [
          ...new Set(
            n.interfaces
              .map((i) => i.address?.split("/")[0])
              .filter(Boolean) as string[]
          ),
          stripPort(n.hostAddress),
        ]
          .filter(Boolean)
          .filter((v, idx, arr) => arr.indexOf(v) === idx)
          .slice(0, 2)
          .join(" / "),
        badge: "网关",
        role: "gateway",
        online: n.reachable,
        x: 0,
        y: 0,
        w: NODE_W,
        h: NODE_H,
      })),
    })
  }

  if (relays.length > 0) {
    colSpecs.push({
      title: "公网 / 中枢节点",
      items: relays.map((n) => ({
        id: n.id,
        label: n.name,
        sublabel:
          n.interfaces
            .map((i) => i.address?.split("/")[0])
            .filter(Boolean)
            .filter((v, idx, arr) => arr.indexOf(v) === idx)
            .join(", ") || nodePrimaryIp(n),
        badge: n.interfaces.map((i) => i.name).join(" / "),
        role: "relay",
        online: n.reachable,
        x: 0,
        y: 0,
        w: NODE_W,
        h: NODE_H,
      })),
    })
  }

  if (peers.length > 0) {
    colSpecs.push({
      title: "外部客户端",
      items: peers.map((n) => ({
        id: n.id,
        label: n.name,
        sublabel: nodePrimaryIp(n),
        badge: n.reachable ? "在线" : "离线",
        role: "peer",
        online: n.reachable,
        x: 0,
        y: 0,
        w: NODE_W,
        h: NODE_H,
      })),
    })
  }

  const maxRows = Math.max(1, ...colSpecs.map((c) => c.items.length))
  const contentHeight = maxRows * NODE_H + (maxRows - 1) * ROW_GAP
  const height = Math.max(200, contentHeight + PAD_Y * 2 + 12)

  const positioned: PositionedNode[] = []
  const columns: { title: string; x: number }[] = []

  let curX = PAD_X
  for (const col of colSpecs) {
    const colW = Math.max(...col.items.map((item) => item.w))
    const colH = col.items.length * NODE_H + (col.items.length - 1) * ROW_GAP
    const startY = PAD_Y + (contentHeight - colH) / 2
    columns.push({ title: col.title, x: curX + colW / 2 })
    for (const [idx, item] of col.items.entries()) {
      positioned.push({
        ...item,
        x: curX,
        y: startY + idx * (NODE_H + ROW_GAP),
      })
    }
    curX += colW + COL_GAP
  }

  const width = Math.max(320, curX - COL_GAP + PAD_X)
  const nodeById = new Map(positioned.map((n) => [n.id, n]))

  return {
    width,
    height,
    nodes: positioned,
    nodeById,
    edges: [...wgEdges, ...bridgeEdges],
    columns,
  }
}

/** 计算两个节点之间平滑的连线路径（同列垂直弧线，跨列水平贝塞尔曲线）。 */
const buildEdgePath = (
  a: PositionedNode,
  b: PositionedNode,
  offsetIndex: number
): { d: string; mx: number; my: number } => {
  const aCx = a.x + a.w / 2
  const aCy = a.y + a.h / 2
  const bCx = b.x + b.w / 2
  const bCy = b.y + b.h / 2

  if (Math.abs(a.x - b.x) < 4) {
    // 同列节点：向右拱出一条清晰弧线，避免穿过节点本身
    const startX = a.x + a.w
    const endX = b.x + b.w
    const curve = 48 + offsetIndex * 16
    const mx = startX + curve * 0.78
    const my = (aCy + bCy) / 2
    return {
      d: `M ${startX} ${aCy} C ${startX + curve} ${aCy}, ${endX + curve} ${bCy}, ${endX} ${bCy}`,
      mx,
      my,
    }
  }

  const left = aCx < bCx ? a : b
  const right = aCx < bCx ? b : a
  const x1 = left.x + left.w
  const y1 = left.y + left.h / 2 + offsetIndex * 10
  const x2 = right.x
  const y2 = right.y + right.h / 2 + offsetIndex * 10
  const dx = Math.max(36, (x2 - x1) * 0.45)
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  return {
    d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
    mx,
    my,
  }
}

const LanSubnetPanel = ({ lan }: { lan: WireguardTopologyLanSubnet }) => {
  const managed = lan.devices.filter((d) => d.hasHostDeck)
  const unmanaged = lan.devices.filter((d) => !d.hasHostDeck)

  return (
    <div className="space-y-3 rounded-lg border p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Wifi className="size-4 text-primary" />
        <span className="text-sm font-semibold">局域网互联：{lan.cidr}</span>
        <Badge variant="secondary">{managed.length} 台 HostDeck 主机</Badge>
        <Badge variant="outline">{unmanaged.length} 台其他在线设备</Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        以下设备同处 {lan.cidr} 局域网内彼此直连互通，未安装 WireGuard
        的设备也可经桥接网关被隧道内节点按 IP 访问。
      </p>

      {managed.length > 0 ? (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">
            已纳管主机（HostDeck）
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {managed.map((dev) => (
              <div
                key={dev.id}
                className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    role="img"
                    className={
                      dev.reachable
                        ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                        : "inline-block size-2 shrink-0 rounded-full bg-muted-foreground/40"
                    }
                    aria-label={dev.reachable ? "在线" : "离线"}
                  />
                  {dev.kind === "gateway" ? (
                    <Router className="size-3.5 shrink-0 text-primary" />
                  ) : (
                    <Server className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-medium">{dev.name}</div>
                    <div className="font-mono text-muted-foreground">
                      {dev.ip}
                      {dev.mac ? ` · ${dev.mac}` : ""}
                    </div>
                  </div>
                </div>
                <Badge
                  variant={dev.kind === "gateway" ? "default" : "secondary"}
                  className="shrink-0"
                >
                  {dev.kind === "gateway" ? "网关" : "主机"}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {unmanaged.length > 0 ? (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">
            其他在线设备（来自 ARP 邻居表，未装 HostDeck / WireGuard）
          </div>
          <div className="flex flex-wrap gap-1.5">
            {unmanaged.map((dev) => (
              <div
                key={dev.id}
                className="flex items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1 text-xs"
              >
                <Laptop className="size-3 shrink-0 text-muted-foreground" />
                <span className="font-mono font-medium">{dev.ip}</span>
                {dev.mac ? (
                  <span className="hidden font-mono text-muted-foreground sm:inline">
                    {dev.mac}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export const TopologyCard = ({
  data,
  isLoading,
  isFetching,
  isError,
  error,
  onRefresh,
}: {
  data: WireguardTopology | undefined
  isLoading: boolean
  isFetching: boolean
  isError: boolean
  error: unknown
  onRefresh: () => void
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  const layout = useMemo(() => (data ? computeGraphLayout(data) : null), [data])

  const nodeNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const n of data?.nodes ?? []) map.set(n.id, n.name)
    return map
  }, [data])

  const wgEdges = useMemo(
    () => (data?.edges ?? []).filter((e) => e.kind === "wireguard"),
    [data]
  )

  const edgeCountsByPair = useMemo(() => {
    const seen = new Map<string, number>()
    const offsets = new Map<string, number>()
    for (const edge of layout?.edges ?? []) {
      const pairKey = [edge.sourceId, edge.targetId].sort().join("|")
      const idx = seen.get(pairKey) ?? 0
      offsets.set(edge.id, idx)
      seen.set(pairKey, idx + 1)
    }
    return offsets
  }, [layout])

  const hostCount = data
    ? data.nodes.filter((n) => n.kind === "host").length
    : 0
  const lanTotal = data
    ? data.lanSubnets.reduce((sum, s) => sum + s.devices.length, 0)
    : 0

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Network className="size-4" />
                实时网络拓扑图（自动探测）
              </CardTitle>
              {data ? (
                <>
                  <Badge variant="outline">{wgEdges.length} 条 WG 链路</Badge>
                  <Badge variant="secondary">{hostCount} 台 WG 主机</Badge>
                  {lanTotal > 0 ? (
                    <Badge variant="outline">{lanTotal} 台局域网设备</Badge>
                  ) : null}
                </>
              ) : null}
            </div>
            <CardDescription>
              按公钥匹配真实的点对点 WireGuard 隧道连线，并结合 ARP
              邻居表与已登记主机自动展现桥接局域网。点击任意节点可高亮它的所有直连路径。
              {data ? ` 采样于 ${formatSampleTime(data.sampledAt)}。` : ""}
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw
              className={isFetching ? "size-3.5 animate-spin" : "size-3.5"}
            />
            {isFetching ? "探测中…" : "重新探测"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>拓扑探测失败</AlertTitle>
            <AlertDescription>
              {error instanceof Error
                ? error.message
                : "无法读取控制端拓扑接口，请稍后重试。"}
            </AlertDescription>
          </Alert>
        ) : null}

        {isLoading ? <Skeleton className="h-64 w-full" /> : null}

        {data && layout && layout.nodes.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyTitle>暂未探测到网络连接</EmptyTitle>
              <EmptyDescription>
                当前可达主机均未配置运行中的 WireGuard 接口。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : null}

        {layout && layout.nodes.length > 0 ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-5 bg-emerald-500" />
                  WireGuard 在线
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-0 w-5 border-t-2 border-dashed border-muted-foreground/50" />
                  WireGuard 离线
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-5 bg-primary" />
                  局域网桥接
                </span>
              </div>
              {selectedNodeId ? (
                <button
                  type="button"
                  className="cursor-pointer underline hover:text-foreground"
                  onClick={() => setSelectedNodeId(null)}
                >
                  取消高亮
                </button>
              ) : null}
            </div>

            <div className="overflow-x-auto rounded-lg border bg-muted/20 p-2">
              <div
                className="relative mx-auto"
                style={{ width: layout.width, height: layout.height }}
              >
                <svg
                  width={layout.width}
                  height={layout.height}
                  viewBox={`0 0 ${layout.width} ${layout.height}`}
                  className="pointer-events-none block select-none"
                  role="img"
                  aria-label="网络拓扑连线"
                >
                  {layout.columns.map((col) => (
                    <text
                      key={col.title}
                      x={col.x}
                      y={24}
                      textAnchor="middle"
                      className="fill-muted-foreground text-[11px] font-medium"
                    >
                      {col.title}
                    </text>
                  ))}

                  {layout.edges.map((edge) => {
                    const a = layout.nodeById.get(edge.sourceId)
                    const b = layout.nodeById.get(edge.targetId)
                    if (!a || !b) return null
                    const offsetIdx = edgeCountsByPair.get(edge.id) ?? 0
                    const { d, mx, my } = buildEdgePath(a, b, offsetIdx)
                    const isHighlighted =
                      !selectedNodeId ||
                      edge.sourceId === selectedNodeId ||
                      edge.targetId === selectedNodeId
                    const strokeColor =
                      edge.kind === "lan_bridge"
                        ? "var(--primary)"
                        : edge.online
                          ? "#10b981"
                          : "#94a3b8"
                    const labelText =
                      edge.label ?? (edge.kind === "lan_bridge" ? "LAN" : "WG")

                    return (
                      <g
                        key={edge.id}
                        style={{ opacity: isHighlighted ? 1 : 0.18 }}
                      >
                        <path
                          d={d}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={edge.online ? 2.2 : 1.6}
                          strokeDasharray={
                            edge.kind === "wireguard" && !edge.online
                              ? "6 5"
                              : undefined
                          }
                        />
                        <rect
                          x={mx - 22 - Math.max(0, labelText.length - 4) * 3.5}
                          y={my - 9}
                          width={44 + Math.max(0, labelText.length - 4) * 7}
                          height={18}
                          rx={9}
                          className="fill-background stroke-border"
                          strokeWidth={1}
                        />
                        <text
                          x={mx}
                          y={my + 4}
                          textAnchor="middle"
                          className="fill-foreground font-mono text-[10px]"
                        >
                          {labelText}
                        </text>
                      </g>
                    )
                  })}
                </svg>

                {/* 节点卡片使用原生 button，语义与键盘聚焦完全正确 */}
                {layout.nodes.map((node) => {
                  const isConnected =
                    !selectedNodeId ||
                    node.id === selectedNodeId ||
                    layout.edges.some(
                      (e) =>
                        (e.sourceId === selectedNodeId &&
                          e.targetId === node.id) ||
                        (e.targetId === selectedNodeId &&
                          e.sourceId === node.id)
                    )
                  const isSelected = selectedNodeId === node.id
                  return (
                    <button
                      key={node.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedNodeId((prev) =>
                          prev === node.id ? null : node.id
                        )
                      }
                      style={{
                        left: node.x,
                        top: node.y,
                        width: node.w,
                        height: node.h,
                        opacity: isConnected ? 1 : 0.3,
                      }}
                      className={
                        isSelected
                          ? "absolute flex cursor-pointer flex-col justify-center gap-1 rounded-lg border-2 border-primary bg-card px-3 text-left shadow-sm transition-opacity"
                          : node.role === "lan_bus"
                            ? "absolute flex cursor-pointer flex-col justify-center gap-1 rounded-lg border border-primary/50 bg-primary/5 px-3 text-left transition-opacity hover:border-primary"
                            : "absolute flex cursor-pointer flex-col justify-center gap-1 rounded-lg border bg-card px-3 text-left transition-opacity hover:border-primary/60"
                      }
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={
                            node.role === "lan_bus"
                              ? "inline-block size-2 shrink-0 rounded-full bg-primary"
                              : node.online
                                ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                                : "inline-block size-2 shrink-0 rounded-full bg-muted-foreground/40"
                          }
                        />
                        <span className="truncate text-xs font-semibold">
                          {node.label}
                        </span>
                      </div>
                      <span className="truncate font-mono text-[10.5px] text-muted-foreground">
                        {node.sublabel}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* 局域网设备明细（含未装 WireGuard 的主机与未装 HostDeck 的设备） */}
        {data?.lanSubnets.map((lan) => (
          <LanSubnetPanel key={lan.cidr} lan={lan} />
        ))}

        {/* 点对点 WireGuard 链路明细表 */}
        {wgEdges.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Cable className="size-4" />
              WireGuard 链路明细（{wgEdges.length}）
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>连接两端</TableHead>
                    <TableHead>接口</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>最近握手</TableHead>
                    <TableHead className="whitespace-nowrap">
                      流量 (收 / 发)
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {wgEdges.map((edge) => (
                    <TableRow key={edge.id}>
                      <TableCell className="text-xs font-medium whitespace-nowrap">
                        {nodeNameById.get(edge.sourceId) ?? edge.sourceId} ↔{" "}
                        {nodeNameById.get(edge.targetId) ?? edge.targetId}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-xs">
                          {edge.interfaceName ?? "wg"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={edge.online ? "default" : "secondary"}>
                          {edge.online ? "在线" : "离线"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatHandshakeAge(edge.handshakeAgeSec)}
                      </TableCell>
                      <TableCell className="font-mono text-xs whitespace-nowrap">
                        {formatBytes(edge.rxBytes)} /{" "}
                        {formatBytes(edge.txBytes)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}

        {data && data.unreachableHosts.length > 0 ? (
          <Alert>
            <TriangleAlert className="size-4" />
            <AlertTitle>
              部分主机未提供 WireGuard 接口详情（{data.unreachableHosts.length}{" "}
              台，若在局域网内已归入上方局域网视图）
            </AlertTitle>
            <AlertDescription>
              <ul className="mt-1 space-y-1 text-xs">
                {data.unreachableHosts.map((host) => (
                  <li key={host.id} className="flex flex-wrap gap-x-2">
                    <span className="font-medium">{host.name}</span>
                    <span className="font-mono text-muted-foreground">
                      {host.hostAddress}
                    </span>
                    <span className="text-muted-foreground">
                      （{host.reason}）
                    </span>
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
