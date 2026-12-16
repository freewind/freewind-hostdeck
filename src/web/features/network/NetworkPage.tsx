import type { NetworkOverview, NetworkService } from "@shared/api-contract"
import { fetchPortBindings } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@web/components/ui/tabs"
import { PortsPanel } from "@web/features/ports/PortsPage"
import {
  Cable,
  EthernetPort,
  Globe,
  Network,
  RefreshCw,
  Router,
  TriangleAlert,
  Wifi,
} from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { useNetwork } from "./queries"

type EditMode = { serviceId: string; kind: "dns" | "ipv4" } | null

export type NetworkTab = "services" | "interfaces" | "dns-routes" | "ports"

const formatAddress = (item: {
  address: string
  prefixLength: number
}): string => `${item.address}/${item.prefixLength}`

type NetworkPageProps = {
  initialTab?: NetworkTab
  onTabChange?: (tab: NetworkTab) => void
}

export const NetworkPage = ({
  initialTab = "services",
  onTabChange,
}: NetworkPageProps) => {
  const { query, dnsMutation, ipv4Mutation, refresh } = useNetwork()
  const { data } = query
  const [activeTab, setActiveTab] = useState<NetworkTab>(initialTab)
  const [editing, setEditing] = useState<EditMode>(null)
  const [dnsText, setDnsText] = useState("")
  const [mode, setMode] = useState<"dhcp" | "manual">("dhcp")
  const [ip, setIp] = useState("")
  const [mask, setMask] = useState("")
  const [router, setRouter] = useState("")

  const portsQuery = useQuery({
    queryKey: ["network", "ports"],
    queryFn: fetchPortBindings,
    staleTime: 10_000,
  })
  const listeningPorts = useMemo(
    () =>
      (portsQuery.data?.bindings ?? [])
        .filter((item) => item.state === "LISTEN")
        .sort((left, right) => left.port - right.port),
    [portsQuery.data]
  )

  const startEdit = (service: NetworkService, kind: "dns" | "ipv4") => {
    setEditing({ serviceId: service.id, kind })
    if (kind === "dns") {
      setDnsText(service.dnsServers.join(", "))
    } else {
      const currentMode =
        service.ipv4Mode === "manual" || service.addresses.length > 0
          ? "manual"
          : "dhcp"
      setMode(service.ipv4Mode === "dhcp" ? "dhcp" : currentMode)
      setIp(service.addresses[0] ?? "")
      setMask(service.subnetMasks[0] ?? "")
      setRouter(service.routers[0] ?? "")
    }
  }

  const submitDns = (service: NetworkService) => {
    const servers = dnsText
      .split(/[\s,，;；]+/)
      .map((item) => item.trim())
      .filter(Boolean)
    dnsMutation.mutate({ service: service.id, servers })
    setEditing(null)
  }

  const submitIpv4 = (service: NetworkService) => {
    if (mode === "dhcp") {
      ipv4Mutation.mutate({ service: service.id, mode: "dhcp" })
    } else {
      ipv4Mutation.mutate({
        service: service.id,
        mode: "manual",
        ip: ip.trim(),
        subnetMask: mask.trim(),
        router: router.trim(),
      })
    }
    setEditing(null)
  }

  const capabilities = data?.capabilities
  const busy = dnsMutation.isPending || ipv4Mutation.isPending

  const renderBody = (render: (overview: NetworkOverview) => ReactNode) => {
    if (query.isLoading) {
      return (
        <div className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => `skeleton-${index}`).map(
            (key) => (
              <Skeleton key={key} className="h-48 w-full" />
            )
          )}
        </div>
      )
    }
    if (query.isError) {
      return (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>读取网络信息失败</AlertTitle>
          <AlertDescription>
            <div className="flex flex-wrap items-center gap-2">
              <span>{query.error.message}</span>
              <Button size="sm" variant="outline" onClick={refresh}>
                重试
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )
    }
    return data ? render(data) : null
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Network className="size-4" />
          <PageHeader title="网络管理" loading={query.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <Badge variant="secondary">
                配置后端：{data.capabilities.backend}
              </Badge>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                refresh()
                void portsQuery.refetch()
              }}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={query.isFetching ? "animate-spin" : undefined}
              />
              刷新
            </Button>
          </div>
        </div>
        {data ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>主机名：{data.hostname}</span>
            <span>网卡 {data.interfaces.length} 个</span>
            <span>路由 {data.routes.length} 条</span>
            <span>DNS {data.dnsServers.length} 个</span>
            <span>监听端口 {listeningPorts.length} 个</span>
          </div>
        ) : null}
      </header>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          const next = value as NetworkTab
          setActiveTab(next)
          onTabChange?.(next)
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="overflow-x-auto border-b px-4 py-2">
          <TabsList>
            <TabsTrigger value="services" className="gap-1.5">
              <Network className="size-3.5" />
              网络服务
            </TabsTrigger>
            <TabsTrigger value="interfaces" className="gap-1.5">
              <EthernetPort className="size-3.5" />
              网卡
            </TabsTrigger>
            <TabsTrigger value="dns-routes" className="gap-1.5">
              <Router className="size-3.5" />
              DNS 与路由
            </TabsTrigger>
            <TabsTrigger value="ports" className="gap-1.5">
              <Cable className="size-3.5" />
              端口管理
              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                {listeningPorts.length}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="services"
          className="mt-0 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
        >
          {renderBody((overview) => (
            <>
              {overview.note ? (
                <Alert>
                  <TriangleAlert />
                  <AlertTitle>提示</AlertTitle>
                  <AlertDescription>{overview.note}</AlertDescription>
                </Alert>
              ) : null}
              <section className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">网络服务与配置</h2>
                  {!capabilities?.configureDns &&
                  !capabilities?.configureIpv4 ? (
                    <span className="text-xs text-muted-foreground">
                      当前系统仅支持查看网络状态
                    </span>
                  ) : null}
                </div>
                {overview.services.length === 0 ? (
                  <Card>
                    <CardContent className="p-4 text-sm text-muted-foreground">
                      当前系统没有可配置的网络服务（macOS 使用
                      networksetup，Linux 需要 NetworkManager/nmcli）。
                    </CardContent>
                  </Card>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-2">
                    {overview.services.map((service) => {
                      const isEditing = editing?.serviceId === service.id
                      return (
                        <Card key={service.id} className="min-w-0">
                          <CardHeader className="pb-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                                  {service.type
                                    ?.toLowerCase()
                                    .includes("wi-fi") ||
                                  service.name
                                    .toLowerCase()
                                    .includes("wi-fi") ? (
                                    <Wifi className="size-4" />
                                  ) : (
                                    <EthernetPort className="size-4" />
                                  )}
                                  <span className="break-all">
                                    {service.name}
                                  </span>
                                </CardTitle>
                                <div className="mt-1 text-xs text-muted-foreground">
                                  {service.device ?? "无设备"} ·{" "}
                                  {service.type ?? "未知类型"}
                                </div>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {service.active ? (
                                  <Badge variant="secondary">已连接</Badge>
                                ) : (
                                  <Badge variant="outline">未激活</Badge>
                                )}
                                <Badge variant="outline">
                                  {service.ipv4Mode === "dhcp"
                                    ? "DHCP"
                                    : service.ipv4Mode === "manual"
                                      ? "手动 IP"
                                      : "IPv4 模式未知"}
                                </Badge>
                              </div>
                            </div>
                          </CardHeader>
                          <CardContent className="flex flex-col gap-3 text-sm">
                            <div className="grid gap-1 text-xs">
                              <div className="break-all">
                                <span className="text-muted-foreground">
                                  IP：
                                </span>
                                {service.addresses.length > 0
                                  ? service.addresses
                                      .map((address, index) =>
                                        service.subnetMasks[index]
                                          ? `${address}/${service.subnetMasks[index]}`
                                          : address
                                      )
                                      .join("、")
                                  : "自动获取 / 未分配"}
                              </div>
                              <div className="break-all">
                                <span className="text-muted-foreground">
                                  网关：
                                </span>
                                {service.routers.length > 0
                                  ? service.routers.join("、")
                                  : "—"}
                              </div>
                              <div className="break-all">
                                <span className="text-muted-foreground">
                                  DNS：
                                </span>
                                {service.dnsServers.length > 0
                                  ? service.dnsServers.join("、")
                                  : "自动（跟随系统）"}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy || !capabilities?.configureDns}
                                onClick={() => startEdit(service, "dns")}
                              >
                                设置 DNS
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy || !capabilities?.configureIpv4}
                                onClick={() => startEdit(service, "ipv4")}
                              >
                                设置 IPv4
                              </Button>
                            </div>

                            {isEditing && editing?.kind === "dns" ? (
                              <div className="flex flex-col gap-2 rounded-md border p-3">
                                <Label htmlFor={`dns-${service.id}`}>
                                  DNS 服务器（逗号或空格分隔；留空恢复自动获取）
                                </Label>
                                <Input
                                  id={`dns-${service.id}`}
                                  value={dnsText}
                                  onChange={(event) =>
                                    setDnsText(event.target.value)
                                  }
                                  placeholder="例如 223.5.5.5, 1.1.1.1"
                                />
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => submitDns(service)}
                                  >
                                    保存 DNS
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => {
                                      setDnsText("")
                                      dnsMutation.mutate({
                                        service: service.id,
                                        servers: [],
                                      })
                                      setEditing(null)
                                    }}
                                  >
                                    恢复自动 DNS
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditing(null)}
                                  >
                                    取消
                                  </Button>
                                </div>
                              </div>
                            ) : null}

                            {isEditing && editing?.kind === "ipv4" ? (
                              <div className="flex flex-col gap-2 rounded-md border p-3">
                                <Label>IPv4 获取方式</Label>
                                <Select
                                  value={mode}
                                  onValueChange={(value) =>
                                    setMode(
                                      value === "manual" ? "manual" : "dhcp"
                                    )
                                  }
                                >
                                  <SelectTrigger aria-label="IPv4 获取方式">
                                    <SelectValue>
                                      {mode === "manual"
                                        ? "手动配置"
                                        : "自动获取（DHCP）"}
                                    </SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="dhcp">
                                      自动获取（DHCP）
                                    </SelectItem>
                                    <SelectItem value="manual">
                                      手动配置
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                                {mode === "manual" ? (
                                  <div className="grid gap-2 sm:grid-cols-3">
                                    <div className="flex flex-col gap-1">
                                      <Label htmlFor={`ip-${service.id}`}>
                                        IP 地址
                                      </Label>
                                      <Input
                                        id={`ip-${service.id}`}
                                        value={ip}
                                        onChange={(event) =>
                                          setIp(event.target.value)
                                        }
                                        placeholder="192.168.1.50"
                                      />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                      <Label htmlFor={`mask-${service.id}`}>
                                        子网掩码
                                      </Label>
                                      <Input
                                        id={`mask-${service.id}`}
                                        value={mask}
                                        onChange={(event) =>
                                          setMask(event.target.value)
                                        }
                                        placeholder="255.255.255.0"
                                      />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                      <Label htmlFor={`router-${service.id}`}>
                                        路由器
                                      </Label>
                                      <Input
                                        id={`router-${service.id}`}
                                        value={router}
                                        onChange={(event) =>
                                          setRouter(event.target.value)
                                        }
                                        placeholder="192.168.1.1"
                                      />
                                    </div>
                                  </div>
                                ) : null}
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => submitIpv4(service)}
                                  >
                                    保存 IPv4 配置
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditing(null)}
                                  >
                                    取消
                                  </Button>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  修改网络配置会短暂中断当前连接；远程操作时请确认参数正确。
                                </p>
                              </div>
                            ) : null}
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          ))}
        </TabsContent>

        <TabsContent
          value="interfaces"
          className="mt-0 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
        >
          {renderBody((overview) => (
            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <EthernetPort className="size-4" />
                  网卡与地址
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {overview.interfaces.length === 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>没有读取到网卡</EmptyTitle>
                      <EmptyDescription>
                        请检查系统是否提供 ifconfig 或 ip 命令。
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  overview.interfaces.map((item) => (
                    <div
                      key={item.name}
                      className="flex flex-col gap-1 rounded-md border p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-medium">
                          {item.name}
                        </span>
                        <Badge
                          variant={
                            item.state === "up" ? "secondary" : "outline"
                          }
                        >
                          {item.state ?? "未知"}
                        </Badge>
                        {item.isLoopback ? (
                          <Badge variant="outline">回环</Badge>
                        ) : null}
                        {item.mtu !== null ? (
                          <span className="text-xs text-muted-foreground">
                            MTU {item.mtu}
                          </span>
                        ) : null}
                      </div>
                      <div className="break-all text-xs text-muted-foreground">
                        {item.mac ?? "无 MAC 地址"}
                      </div>
                      {item.addresses.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          未分配地址
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {item.addresses.map((address) => (
                            <Badge
                              key={`${address.family}-${address.address}-${address.prefixLength}`}
                              variant="outline"
                              className="font-mono"
                            >
                              {address.family === "ipv4" ? "IPv4" : "IPv6"}{" "}
                              {formatAddress(address)}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent
          value="dns-routes"
          className="mt-0 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
        >
          {renderBody((overview) => (
            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Globe className="size-4" />
                    DNS 解析
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  <div className="break-all">
                    <span className="text-muted-foreground">服务器：</span>
                    {overview.dnsServers.length > 0
                      ? overview.dnsServers.join("、")
                      : "未配置"}
                  </div>
                  <div className="break-all">
                    <span className="text-muted-foreground">搜索域：</span>
                    {overview.dnsSearch.length > 0
                      ? overview.dnsSearch.join("、")
                      : "—"}
                  </div>
                </CardContent>
              </Card>

              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Router className="size-4" />
                    路由表
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1.5 text-xs">
                  {overview.routes.length === 0 ? (
                    <span className="text-muted-foreground">没有路由信息</span>
                  ) : (
                    overview.routes.map((route) => (
                      <div
                        key={`${route.destination}-${route.gateway ?? ""}-${route.interfaceName ?? ""}-${route.metric ?? ""}`}
                        className="flex flex-wrap gap-x-2 gap-y-0.5 border-b pb-1.5 last:border-b-0 last:pb-0"
                      >
                        <span className="font-mono">{route.destination}</span>
                        <span className="text-muted-foreground">via</span>
                        <span className="font-mono">
                          {route.gateway ?? "直连"}
                        </span>
                        {route.interfaceName ? (
                          <span className="text-muted-foreground">
                            dev {route.interfaceName}
                          </span>
                        ) : null}
                        {route.metric !== null ? (
                          <span className="text-muted-foreground">
                            metric {route.metric}
                          </span>
                        ) : null}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          ))}
        </TabsContent>

        <TabsContent
          value="ports"
          className="mt-0 flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <PortsPanel />
        </TabsContent>
      </Tabs>
    </div>
  )
}
