import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { IosDevice } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { Network, RefreshCw, Search, TriangleAlert } from "lucide-react"
import { useMemo, useState } from "react"
import { useIosNetworkOverview } from "./queries"

type NetworkTabProps = {
  device: IosDevice
}

type NetSubView = "sockets" | "interfaces" | "routes" | "arp"

export const NetworkTab = ({ device }: NetworkTabProps) => {
  const netQuery = useIosNetworkOverview(device.id, true)
  const [subView, setSubView] = useState<NetSubView>("sockets")
  const [socketFilter, setSocketFilter] = useState("")
  const [onlyListen, setOnlyListen] = useState(true)

  const filteredSockets = useMemo(() => {
    const q = socketFilter.trim().toLowerCase()
    return (netQuery.data?.sockets ?? []).filter((sock) => {
      if (onlyListen && sock.state !== "LISTEN") return false
      if (!q) return true
      return (
        sock.localAddress.toLowerCase().includes(q) ||
        sock.foreignAddress.toLowerCase().includes(q) ||
        sock.proto.toLowerCase().includes(q) ||
        sock.state.toLowerCase().includes(q)
      )
    })
  }, [netQuery.data?.sockets, socketFilter, onlyListen])

  const data = netQuery.data

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={subView === "sockets" ? "default" : "outline"}
            onClick={() => setSubView("sockets")}
          >
            监听 / 连接
            {data ? `（${data.sockets.length}）` : ""}
          </Button>
          <Button
            size="sm"
            variant={subView === "interfaces" ? "default" : "outline"}
            onClick={() => setSubView("interfaces")}
          >
            网卡
            {data ? `（${data.interfaces.length}）` : ""}
          </Button>
          <Button
            size="sm"
            variant={subView === "routes" ? "default" : "outline"}
            onClick={() => setSubView("routes")}
          >
            路由表
            {data ? `（${data.routes.length}）` : ""}
          </Button>
          <Button
            size="sm"
            variant={subView === "arp" ? "default" : "outline"}
            onClick={() => setSubView("arp")}
          >
            ARP 邻居
            {data ? `（${data.arpEntries.length}）` : ""}
          </Button>
        </div>

        <Button
          size="sm"
          variant="outline"
          disabled={netQuery.isFetching}
          onClick={() => void netQuery.refetch()}
        >
          <RefreshCw
            className={netQuery.isFetching ? "animate-spin" : ""}
            aria-hidden="true"
          />
          刷新
        </Button>
      </div>

      {data?.defaultGateway ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="font-mono">
            默认网关：{data.defaultGateway}
          </Badge>
          {data.defaultInterface ? (
            <Badge variant="outline" className="font-mono">
              出口网卡：{data.defaultInterface}
            </Badge>
          ) : null}
          <span>
            采样时间：{new Date(data.sampledAt).toLocaleTimeString("zh-CN")}
          </span>
        </div>
      ) : null}

      {netQuery.isError ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <AlertDescription>{describeError(netQuery.error)}</AlertDescription>
        </Alert>
      ) : netQuery.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : data ? (
        <>
          {subView === "sockets" ? (
            <Card size="sm">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Network className="size-4" aria-hidden="true" />
                  监听端口与网络连接（netstat -an）
                </CardTitle>
                <CardDescription>
                  查看 OpenSSH (22/2222)、VNC (5900/5901/5801)、usbmuxd
                  等服务端口。
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-[200px] flex-1">
                    <Input
                      size="sm"
                      value={socketFilter}
                      onChange={(e) => setSocketFilter(e.target.value)}
                      placeholder="按端口、IP、协议或状态筛选…"
                      startAddon={<Search aria-hidden="true" />}
                      clearable
                      onClear={() => setSocketFilter("")}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant={onlyListen ? "secondary" : "outline"}
                    onClick={() => setOnlyListen((v) => !v)}
                  >
                    仅看 LISTEN
                  </Button>
                </div>

                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>协议</TableHead>
                        <TableHead>本地地址</TableHead>
                        <TableHead>对端地址</TableHead>
                        <TableHead>状态</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredSockets.map((sock) => (
                        <TableRow
                          key={`${sock.proto}-${sock.localAddress}-${sock.foreignAddress}-${sock.state}`}
                        >
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {sock.proto}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {sock.localAddress}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {sock.foreignAddress}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge
                              variant={
                                sock.state === "LISTEN"
                                  ? "default"
                                  : sock.state === "ESTABLISHED"
                                    ? "secondary"
                                    : "outline"
                              }
                              className="font-mono text-[11px]"
                            >
                              {sock.state || "—"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {subView === "interfaces" ? (
            <div className="grid gap-3 md:grid-cols-2">
              {data.interfaces.map((iface) => (
                <Card key={iface.name} size="sm">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="font-mono text-sm">
                        {iface.name}
                      </CardTitle>
                      <div className="flex items-center gap-1">
                        {iface.mtu ? (
                          <Badge
                            variant="outline"
                            className="font-mono text-[11px]"
                          >
                            MTU {iface.mtu}
                          </Badge>
                        ) : null}
                        {iface.status ? (
                          <Badge
                            variant={
                              iface.status === "active"
                                ? "default"
                                : "secondary"
                            }
                            className="text-[11px]"
                          >
                            {iface.status}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-1 font-mono text-xs">
                    {iface.mac ? <div>MAC: {iface.mac}</div> : null}
                    {iface.ipv4.length > 0 ? (
                      <div>IPv4: {iface.ipv4.join(", ")}</div>
                    ) : null}
                    {iface.ipv6.length > 0 ? (
                      <div className="break-all text-muted-foreground">
                        IPv6: {iface.ipv6.join(", ")}
                      </div>
                    ) : null}
                    {iface.flags ? (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {iface.flags}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : null}

          {subView === "routes" ? (
            <Card size="sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">路由表（netstat -rn）</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>目标</TableHead>
                        <TableHead>网关</TableHead>
                        <TableHead>标志</TableHead>
                        <TableHead>接口</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.routes.map((route) => (
                        <TableRow
                          key={`${route.destination}-${route.gateway}-${route.flags}-${route.iface}`}
                        >
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {route.destination}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {route.gateway}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {route.flags}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {route.iface}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {subView === "arp" ? (
            <Card size="sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">ARP 邻居（arp -an）</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>IP</TableHead>
                        <TableHead>MAC</TableHead>
                        <TableHead>接口</TableHead>
                        <TableHead>类型</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.arpEntries.map((entry) => (
                        <TableRow key={`${entry.ip}-${entry.iface}`}>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {entry.ip}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {entry.mac}
                          </TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            {entry.iface}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[11px]">
                              {entry.permanent ? "永久" : "动态"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
