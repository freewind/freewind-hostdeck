import { CodeBlock } from "@freewind-ui/components/code-block"
import { CopyButton } from "@freewind-ui/components/copy-button"
import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import { SplitButton } from "@freewind-ui/components/split-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import { Separator } from "@freewind-ui/primitives/separator"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type { McpServer } from "@shared/api-contract"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { ArrowLeft, Pencil, Plug, PlugZap, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { CallRecords } from "./CallRecords"
import {
  CONNECTION_LABELS,
  formatDateTime,
  formatRelative,
  prettyJson,
  transportLabel,
} from "./format"
import { PromptsPanel } from "./PromptsPanel"
import { ResourcesPanel } from "./ResourcesPanel"
import { ServerLogs } from "./ServerLogs"
import { ToolsPanel } from "./ToolsPanel"
import { MCP_TABS, type McpTab } from "./useMcpSelection"

/** 把服务器配置还原成常见客户端的 JSON 形状，便于复制到别处。 */
const configJson = (server: McpServer): string => {
  const spec: Record<string, unknown> =
    server.config.transport === "stdio"
      ? {
          type: "stdio",
          command: server.config.command,
          args: server.config.args,
          ...(server.config.cwd ? { cwd: server.config.cwd } : {}),
          ...(server.config.env.length > 0
            ? {
                env: Object.fromEntries(
                  server.config.env.map((item) => [item.key, item.value])
                ),
              }
            : {}),
        }
      : {
          type: "http",
          url: server.config.url,
          ...(server.config.headers.length > 0
            ? {
                headers: Object.fromEntries(
                  server.config.headers.map((item) => [item.key, item.value])
                ),
              }
            : {}),
        }
  // 标准字段名是 timeout，单位是秒；没设置就不写这一项。
  if (server.config.timeoutSeconds !== null) {
    spec.timeout = server.config.timeoutSeconds
  }
  return prettyJson({ mcpServers: { [server.config.name]: spec } })
}

/** 本机命令与远程地址的只读摘要：连接前要能看清「即将执行什么」。 */
const ConfigSummary = (props: { server: McpServer }) => {
  const { config } = props.server
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">配置</span>
        <span className="text-xs text-muted-foreground">
          {transportLabel(config.transport)}
        </span>
        <CopyButton
          value={configJson(props.server)}
          variant="outline"
          size="sm"
          copyLabel="复制 JSON"
          className="ml-auto shrink-0 px-3"
          onCopy={(_value, ok) => {
            if (ok) {
              toast.success("已复制配置 JSON")
            } else {
              toast.error("复制失败：当前环境不允许访问剪贴板")
            }
          }}
        />
      </div>
      {config.transport === "stdio" ? (
        <CodeBlock
          code={`${[config.command, ...config.args].join(" ")}${config.cwd ? `\n\n工作目录：${config.cwd}` : ""}`}
          lang="bash"
          wrap
        />
      ) : (
        <CodeBlock code={config.url} lang="text" wrap />
      )}
      {config.transport === "stdio" && config.env.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">环境变量</span>
          <ul className="flex flex-col gap-0.5">
            {config.env.map((item) => (
              <li key={item.key} className="font-mono text-xs break-all">
                {item.key}={item.value}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {config.transport === "http" && config.headers.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted-foreground">请求头</span>
          <ul className="flex flex-col gap-0.5">
            {config.headers.map((item) => (
              <li key={item.key} className="font-mono text-xs break-all">
                {item.key}: {item.value}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {config.tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {config.tags.map((tag) => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>
      ) : null}
      <span className="text-xs text-muted-foreground">
        调用超时
        {config.timeoutSeconds === null
          ? " 60 秒（默认）"
          : ` ${config.timeoutSeconds} 秒`}
      </span>
      <span className="text-xs text-muted-foreground">
        创建于 {formatDateTime(config.createdAt)} · 最近修改{" "}
        {formatRelative(config.updatedAt)}
      </span>
    </div>
  )
}

type ServerDetailProps = {
  server: McpServer
  tab: McpTab
  onSelectTab: (tab: McpTab) => void
  onBack: () => void
  /** 连接或断开进行中：动作按钮禁用，防重复提交。 */
  busy: boolean
  onConnect: () => void
  onDisconnect: () => void
  onEdit: () => void
  onDelete: () => Promise<boolean>
}

/**
 * 服务器详情。
 *
 * 顶部的连接状态、失败原因与「能力可能已过期」提示常驻可见；能力分区只展示
 * 服务端真的声明过的内容，没有的能力不假装成可用的空入口。
 */
export const ServerDetail = (props: ServerDetailProps) => {
  const { server } = props
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deleting = useDialogSubmit(() => setConfirmDelete(false))
  useHistoryOverlay(confirmDelete, () => setConfirmDelete(false))

  const connected = server.status.state === "connected"
  const connecting = server.status.state === "connecting"
  const capabilities = server.capabilities
  const counts = {
    tools: capabilities?.tools.length ?? 0,
    resources:
      (capabilities?.resources.length ?? 0) +
      (capabilities?.resourceTemplates.length ?? 0),
    prompts: capabilities?.prompts.length ?? 0,
  }
  const callDisabledReason = connected
    ? null
    : `当前${CONNECTION_LABELS[server.status.state]}，不能调用；请先连接服务器。`

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="icon-md"
            aria-label="返回服务器列表"
            title="返回列表"
            className="md:hidden"
            onClick={props.onBack}
          >
            <ArrowLeft />
          </Button>
          <h1 className="min-w-0 truncate text-sm font-medium">
            {server.config.name}
          </h1>
          <SplitButton
            size="sm"
            variant={
              connected
                ? "default"
                : server.status.state === "failed"
                  ? "destructive-soft"
                  : "secondary"
            }
            disabled={props.busy || connecting}
            menuClassName="w-max min-w-24"
            menuAriaLabel={`切换 ${server.config.name} 连接状态`}
            menu={
              connected ? (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={props.onDisconnect}
                >
                  <Plug aria-hidden="true" />
                  断开
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={props.onConnect}>
                  <PlugZap aria-hidden="true" />
                  连接
                </DropdownMenuItem>
              )
            }
          >
            {CONNECTION_LABELS[server.status.state]}
          </SplitButton>
          {!server.config.enabled ? (
            <Badge variant="outline">已停用</Badge>
          ) : null}
          {server.serverInfo ? (
            <span className="text-xs text-muted-foreground">
              {server.serverInfo.name} v{server.serverInfo.version} · 协议{" "}
              {server.serverInfo.protocolVersion}
            </span>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="px-3"
              disabled={props.busy}
              onClick={props.onEdit}
            >
              <Pencil aria-hidden="true" />
              编辑
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="px-3 text-destructive"
              disabled={props.busy}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden="true" />
              删除
            </Button>
          </div>
        </div>

        {server.config.description ? (
          <p className="text-xs break-words text-muted-foreground">
            {server.config.description}
          </p>
        ) : null}

        <Tabs
          value={props.tab}
          onValueChange={(next) => {
            if (typeof next === "string") props.onSelectTab(next as McpTab)
          }}
        >
          <TabsList className="flex-wrap">
            {MCP_TABS.map((item) => (
              <TabsTrigger key={item.key} value={item.key}>
                {item.label}
                {item.key === "tools" && counts.tools > 0
                  ? ` ${counts.tools}`
                  : ""}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </header>

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
        <div className="mx-auto flex min-w-0 max-w-3xl flex-col gap-4">
          {server.status.state === "failed" && server.status.lastError ? (
            <Alert variant="destructive">
              <AlertTitle>连接失败</AlertTitle>
              <AlertDescription>
                {server.status.lastError}
                <br />
                修好配置（例如换成有效的凭据）之后再点「连接」重试。
              </AlertDescription>
            </Alert>
          ) : null}

          {server.status.state === "disconnected" && capabilities ? (
            <Alert>
              <AlertTitle>当前未连接</AlertTitle>
              <AlertDescription>
                下面的能力来自上次成功连接（
                {formatRelative(capabilities.fetchedAt)}），可能已经过期；
                调用前需要先连接。
              </AlertDescription>
            </Alert>
          ) : null}

          {server.status.state === "disconnected" && !capabilities ? (
            <Alert>
              <AlertTitle>当前未连接</AlertTitle>
              <AlertDescription>
                连上以后才会读到这台服务器声明的工具、资源与提示词。
              </AlertDescription>
            </Alert>
          ) : null}

          <ConfigSummary server={server} />

          <Separator />

          {props.tab === "tools" ? (
            <ToolsPanel server={server} disabledReason={callDisabledReason} />
          ) : null}
          {props.tab === "resources" ? (
            <ResourcesPanel
              server={server}
              disabledReason={callDisabledReason}
            />
          ) : null}
          {props.tab === "prompts" ? (
            <PromptsPanel server={server} disabledReason={callDisabledReason} />
          ) : null}
          {props.tab === "records" ? (
            <div className="flex min-w-0 flex-col gap-4">
              <CallRecords serverId={server.config.id} />
              {server.config.transport === "stdio" ? (
                <ServerLogs server={server} />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <ConfirmMenu
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        actionLabel="删除"
        variant="destructive"
        busy={deleting.busy}
        onConfirm={() => void deleting.submit(() => props.onDelete())}
      />
    </div>
  )
}
