import type { FlClashClientKind, FlClashProvider } from "@shared/api-contract"
import { describeError, formatTimestamp } from "@shared/format"
import { Button } from "@web/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@web/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { Table, TableBody, TableCell, TableRow } from "@web/components/ui/table"
import { ChevronRight, CircleCheck, Copy, FileCode } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  useFlClashProviderFileQuery,
  useFlClashProvidersQuery,
} from "./queries"
import { PlainYaml, YamlHighlight } from "./yaml-highlight"

const endpointOf = (server: string, port: number | null): string => {
  if (server === "") return "地址未知"
  return port === null ? server : `${server}:${port}`
}

const NodeTable = (props: { nodes: FlClashProvider["nodes"] }) => (
  <Table>
    <TableBody>
      {props.nodes.map((node, index) => (
        <TableRow
          key={`${node.name}-${node.server}-${node.port ?? ""}-${node.duplicateOf ?? 0}`}
        >
          <TableCell className="min-w-[48px] px-2 py-1 text-left text-muted-foreground tabular-nums">
            {index + 1}
          </TableCell>
          <TableCell className="min-w-[80px] px-2 py-1 text-left">
            {node.name}
          </TableCell>
          <TableCell className="min-w-[60px] px-2 py-1 text-left text-muted-foreground">
            {node.duplicateOf === null ? "" : `重复(${node.duplicateOf})`}
          </TableCell>
          <TableCell className="min-w-[60px] px-2 py-1 text-left text-muted-foreground">
            {node.type}
          </TableCell>
          <TableCell className="w-full min-w-[80px] max-w-0 truncate px-2 py-1 text-left text-muted-foreground">
            {endpointOf(node.server, node.port)}
          </TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
)

const ProfileFileBody = (props: { content: string; fileName: string }) => {
  const [highlight, setHighlight] = useState(false)
  if (!highlight) {
    return (
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground">
            {`按纯文本显示，共 ${props.content.length} 字符`}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setHighlight(true)}
          >
            添加高亮
          </Button>
        </div>
        <PlainYaml content={props.content} />
      </div>
    )
  }
  return <YamlHighlight content={props.content} fileName={props.fileName} />
}

const ProfileFileDialog = (props: {
  provider: FlClashProvider | null
  onClose: () => void
}) => {
  const query = useFlClashProviderFileQuery(props.provider?.id ?? null)
  return (
    <Dialog
      open={props.provider !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className="w-[min(96vw,1100px)] sm:max-w-[1100px]">
        <DialogHeader>
          <DialogTitle>{props.provider?.name ?? ""}</DialogTitle>
          <DialogDescription className="break-all">
            {query.data === undefined
              ? "正在读取订阅文件…"
              : `${query.data.path} · ${query.data.size} 字节${query.data.truncated ? "（超出上限，只显示前 200 万字符）" : ""}`}
          </DialogDescription>
        </DialogHeader>
        {query.isError ? (
          <Alert variant="destructive">
            <AlertTitle>读取订阅文件失败</AlertTitle>
            <AlertDescription>{describeError(query.error)}</AlertDescription>
          </Alert>
        ) : query.data === undefined ? (
          <p className="text-sm text-muted-foreground">读取中…</p>
        ) : (
          <ProfileFileBody
            key={`${props.provider?.id ?? ""}:${query.data.content.length}`}
            content={query.data.content}
            fileName={query.data.path.split("/").pop() ?? "profile.yaml"}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

export const ProvidersPanel = (props: { clientKind?: FlClashClientKind }) => {
  const query = useFlClashProvidersQuery()
  const data = query.data
  const effectiveKind = data?.clientKind ?? props.clientKind
  const isMihomo = effectiveKind === "mihomo"
  const [fileProvider, setFileProvider] = useState<FlClashProvider | null>(null)

  const copyUrl = async (url: string, name: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success(`已复制订阅链接：${name}`)
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  return (
    <section className="space-y-3" aria-label="代理订阅源">
      <div>
        <h2 className="text-sm font-medium">订阅源（proxy-providers）</h2>
        <p className="text-xs text-muted-foreground">
          {isMihomo
            ? "只读解析 Mihomo config.yaml 中的 proxy-providers 与内联节点（纯 Mihomo 环境已禁用 FlClash 数据库与 profiles 目录读取）"
            : "只读解析 FlClash 的运行时 config.yaml、database.sqlite 与 profiles/*.yaml，不写入私有配置文件"}
        </p>
      </div>

      {query.isLoading ? (
        <p className="text-sm text-muted-foreground">正在读取订阅源…</p>
      ) : null}

      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取订阅源失败</AlertTitle>
          <AlertDescription>{describeError(query.error)}</AlertDescription>
        </Alert>
      ) : null}

      {data !== undefined ? (
        <>
          <p className="text-xs break-all text-muted-foreground">
            {`${data.dataDir} · 读取于 ${formatTimestamp(data.sampledAt)}`}
          </p>
          {data.providers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {isMihomo
                ? "未发现订阅源：请在 Mihomo config.yaml 的 proxy-providers 或 proxies 中添加配置"
                : "未发现订阅源：请在 FlClash 或 config.yaml 的 proxy-providers 中添加订阅"}
            </p>
          ) : (
            <ul className="space-y-3">
              {data.providers.map((provider) => (
                <li
                  key={provider.id}
                  className="space-y-2 rounded-lg border p-3 transition-colors hover:border-ring/40 hover:bg-muted/40"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      <span className="min-w-0 truncate text-sm font-medium">
                        {provider.name}
                      </span>
                      {provider.inRuntimeConfig ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                          <CircleCheck aria-hidden="true" className="size-3" />
                          已挂载运行
                        </span>
                      ) : (
                        <Badge variant="secondary">未挂载</Badge>
                      )}
                      {provider.usedByGroups.map((groupName) => (
                        <Badge key={groupName} variant="outline">
                          {groupName}
                        </Badge>
                      ))}
                    </span>

                    {provider.url ? (
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`复制订阅链接：${provider.name}`}
                        onClick={() =>
                          void copyUrl(provider.url ?? "", provider.name)
                        }
                      >
                        <Copy aria-hidden="true" />
                        复制链接
                      </Button>
                    ) : null}

                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`查看配置文件：${provider.name}`}
                      onClick={() => setFileProvider(provider)}
                    >
                      <FileCode aria-hidden="true" />
                      文件
                    </Button>
                  </div>

                  <p className="font-mono text-xs break-all text-muted-foreground">
                    {provider.url ??
                      "（本地配置或未在 database.sqlite 中记录链接）"}
                  </p>

                  <Collapsible>
                    <div className="flex flex-wrap items-baseline gap-2">
                      <CollapsibleTrigger
                        render={
                          <button
                            type="button"
                            className="flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline [&[aria-expanded=true]>svg]:rotate-90"
                          >
                            <ChevronRight
                              aria-hidden="true"
                              className="size-3 transition-transform"
                            />
                            节点明细
                          </button>
                        }
                      />
                      <span className="text-xs text-muted-foreground">
                        {`共 ${provider.nodeCount} 个节点`}
                        {provider.nodesTruncated ? "（仅展示前 300 条）" : ""}
                        {provider.updatedAt
                          ? ` · 更新于 ${formatTimestamp(provider.updatedAt)}`
                          : ""}
                      </span>
                    </div>
                    <CollapsibleContent>
                      {provider.nodes.length === 0 ? (
                        <p className="mt-2 text-xs text-muted-foreground">
                          未读取到节点：该文件可能为空或为规则配置
                        </p>
                      ) : (
                        <div className="mt-1 max-h-72 overflow-auto pr-1">
                          <NodeTable nodes={provider.nodes} />
                        </div>
                      )}
                    </CollapsibleContent>
                  </Collapsible>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      <ProfileFileDialog
        provider={fileProvider}
        onClose={() => setFileProvider(null)}
      />
    </section>
  )
}
