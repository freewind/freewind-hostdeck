import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Waypoints } from "lucide-react"
import { useGlobalTopology } from "./queries"
import { TopologyCard } from "./TopologyCard"

export const GlobalTopologyPage = () => {
  const { topologyQuery, refresh } = useGlobalTopology()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Waypoints className="size-4" />
          <PageHeader title="网络拓扑" loading={topologyQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <RefreshButton
              onRefresh={refresh}
              loading={topologyQuery.isFetching}
              disabled={topologyQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        <TopologyCard
          data={topologyQuery.data}
          isLoading={topologyQuery.isLoading}
          isFetching={topologyQuery.isFetching}
          isError={topologyQuery.isError}
          error={topologyQuery.error}
          onRefresh={refresh}
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">拓扑是如何自动生成的？</CardTitle>
            <CardDescription>
              所有连接关系均来自实时接口返回值，新增或更换节点后刷新即可更新。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              控制端并发读取本机与全部已启用远端主机的 WireGuard
              实时状态，按每个接口的公钥进行跨主机匹配。
            </p>
            <p>
              同一 IPv4 虚拟子网内，按已配置对端（Peer）数量自动识别中心节点；
              当某个对端的{" "}
              <code className="rounded bg-subtle px-1">AllowedIPs</code>{" "}
              包含子网以外的网段时，自动标记为桥接网段。
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
