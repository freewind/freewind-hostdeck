import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import type {
  FlClashProvidersResponse,
  FlClashProxiesResponse,
  FlClashRoutingResponse,
} from "@shared/api-contract"
import { resolveExitChain } from "@shared/flclash-rules"
import { Fragment } from "react"

const BUILTIN_PROXIES = new Set(["DIRECT", "REJECT", "PASS", "COMPATIBLE"])

export const ExitChainCard = (props: {
  providers: FlClashProvidersResponse | undefined
  providersIsError: boolean
  proxies: FlClashProxiesResponse | undefined
  routing: FlClashRoutingResponse | undefined
}) => {
  const activeProviders = (props.providers?.providers ?? []).filter(
    (item) => item.inRuntimeConfig
  )
  const providerNodes = activeProviders.reduce(
    (sum, item) => sum + item.nodeCount,
    0
  )
  const runtimeLeafNodes = (props.proxies?.proxies ?? []).filter(
    (item) => item.members.length === 0 && !BUILTIN_PROXIES.has(item.name)
  ).length
  const totalNodes = providerNodes > 0 ? providerNodes : runtimeLeafNodes
  const chain = resolveExitChain(
    props.proxies?.proxies ?? [],
    props.routing?.matchTarget
  )
  const last = chain.at(-1)

  return (
    <Card size="sm" className="min-w-0">
      <CardHeader>
        <CardTitle>当前生效出口</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">
          {props.providersIsError
            ? "读取订阅源摘要失败"
            : props.providers === undefined
              ? "正在读取订阅源…"
              : `已挂载 ${activeProviders.length} 个订阅源 · 共 ${totalNodes} 个节点 · ${props.routing?.groups.length ?? 0} 个代理组 · ${props.routing?.rules.length ?? 0} 条分流规则`}
        </p>

        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {props.routing?.matchTarget
              ? `默认兜底出口链（MATCH → ${props.routing.matchTarget}）`
              : "主出口链"}
          </p>
          {chain.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {props.proxies === undefined
                ? "正在读取内核代理组…"
                : "暂未读取到代理组，无法解析出口节点"}
            </p>
          ) : (
            <p className="flex flex-wrap items-center gap-1 text-xs">
              {chain.map((hop, index) => (
                <Fragment key={hop.name}>
                  {index > 0 ? (
                    <span className="text-muted-foreground">→</span>
                  ) : null}
                  <span
                    className={
                      hop.isNode
                        ? "max-w-full rounded-md border px-2 py-0.5 break-all"
                        : "text-muted-foreground"
                    }
                  >
                    {hop.name}
                  </span>
                </Fragment>
              ))}
              {last && !last.isNode ? (
                <span className="text-muted-foreground">（未选中）</span>
              ) : null}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
