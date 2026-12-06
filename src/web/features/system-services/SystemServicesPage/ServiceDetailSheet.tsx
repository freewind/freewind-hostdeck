import type { ServiceLogStream, SystemService } from "@shared/api-contract"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { Input } from "@web/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@web/components/ui/sheet"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@web/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import type { ServiceAction } from "@web/features/system-services/actions"
import { useServiceLogsQuery } from "@web/features/system-services/queries"
import {
  domainShortLabel,
  formatIntervalHuman,
  formatUptime,
  fullCommandLine,
  isPersonalService,
  plistFileName,
  policyBadges,
  shortServiceName,
} from "@web/features/system-services/service-presentation"
import type { InspectorTab } from "@web/features/system-services/store"
import {
  Copy,
  FolderOpen,
  MoreHorizontal,
  Play,
  Power,
  RefreshCw,
  RotateCw,
  Shield,
  Square,
  Trash2,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"

type Props = {
  service: SystemService | null
  duplicateCount: number
  tab: InspectorTab
  onTabChange: (tab: InspectorTab) => void
  onClose: () => void
  busy: boolean
  onAction: (action: ServiceAction, service: SystemService) => void
  onReveal: (service: SystemService) => void
  onCopy: (text: string, what: string) => void
}

const STATE_STYLE: Record<
  SystemService["state"],
  { label: string; dot: string; badge: string }
> = {
  running: {
    label: "运行中",
    dot: "bg-emerald-500",
    badge:
      "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 border-emerald-600/20",
  },
  failed: {
    label: "异常失败",
    dot: "bg-red-500",
    badge: "bg-red-600/10 text-red-700 dark:text-red-400 border-red-600/20",
  },
  stopped: {
    label: "已停止",
    dot: "bg-zinc-400",
    badge: "bg-muted text-muted-foreground border-border",
  },
  disabled: {
    label: "已禁用",
    dot: "bg-amber-500",
    badge:
      "bg-amber-600/10 text-amber-700 dark:text-amber-400 border-amber-600/20",
  },
}

const PathBlock = (props: {
  label: string
  value: string
  onCopy: () => void
  onReveal?: () => void
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{props.label}</span>
      <div className="flex items-center gap-1">
        {props.onReveal ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            onClick={props.onReveal}
          >
            <FolderOpen aria-hidden="true" className="size-3" />
            Finder
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs"
          onClick={props.onCopy}
        >
          <Copy aria-hidden="true" className="size-3" />
          复制
        </Button>
      </div>
    </div>
    <p className="rounded-md border bg-muted/40 px-2.5 py-2 font-mono text-xs break-all whitespace-pre-wrap">
      {props.value}
    </p>
  </div>
)

const ServiceLogsPane = (props: {
  service: SystemService
  active: boolean
  onCopy: (text: string, what: string) => void
}) => {
  const defaultStream: ServiceLogStream = props.service.stderrPath
    ? "stderr"
    : "stdout"
  const [stream, setStream] = useState<ServiceLogStream>(defaultStream)
  const [filter, setFilter] = useState("")

  const target = useMemo(
    () => ({
      label: props.service.label,
      domain: props.service.domain,
      fileName: plistFileName(props.service.filePath),
    }),
    [props.service.label, props.service.domain, props.service.filePath]
  )
  const query = useServiceLogsQuery(target, stream, props.active)
  const data = query.data

  const keyword = filter.trim().toLowerCase()
  const displayedContent = useMemo(() => {
    const raw = data?.content ?? ""
    if (keyword === "") return raw
    return raw
      .split("\n")
      .filter((line) => line.toLowerCase().includes(keyword))
      .join("\n")
  }, [data?.content, keyword])

  return (
    <div className="space-y-3 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          variant="outline"
          size="sm"
          value={[stream]}
          onValueChange={(values) => {
            const next = values[0] as ServiceLogStream | undefined
            if (next) setStream(next)
          }}
        >
          <ToggleGroupItem value="stderr">
            错误日志 (stderr)
            {props.service.stderrPath ? "" : " · 未配"}
          </ToggleGroupItem>
          <ToggleGroupItem value="stdout">
            标准输出 (stdout)
            {props.service.stdoutPath ? "" : " · 未配"}
          </ToggleGroupItem>
        </ToggleGroup>

        <div className="ml-auto flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            刷新
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!displayedContent}
            onClick={() => props.onCopy(displayedContent, "日志内容")}
          >
            <Copy aria-hidden="true" className="size-3.5" />
            复制
          </Button>
        </div>
      </div>

      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取日志失败</AlertTitle>
          <AlertDescription>{describeError(query.error)}</AlertDescription>
        </Alert>
      ) : query.isLoading ? (
        <p className="text-xs text-muted-foreground">正在读取末尾日志…</p>
      ) : data && data.path === null ? (
        <div className="rounded-md border bg-muted/30 p-4 text-xs text-muted-foreground">
          {`该服务的 plist 未配置 ${stream === "stderr" ? "StandardErrorPath" : "StandardOutPath"}，无法直接读取日志。`}
        </div>
      ) : data && !data.exists ? (
        <div className="space-y-1 rounded-md border bg-muted/30 p-4 text-xs text-muted-foreground">
          <p>日志文件尚未生成或已被移除：</p>
          <p className="font-mono break-all">{data.path}</p>
        </div>
      ) : data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-xs break-all text-muted-foreground">
              {`${data.path} · ${formatBytes(data.size)}${data.modified ? ` · 更新于 ${formatTimestamp(data.modified)}` : ""}${data.truncated ? " · 仅展示末尾 300 行" : ""}`}
            </p>
          </div>
          <div className="relative">
            <Input
              value={filter}
              placeholder="在当前日志中过滤关键词（如 error、timeout、EADDRINUSE）"
              aria-label="过滤日志关键词"
              className={filter === "" ? undefined : "pr-8"}
              onChange={(event) => setFilter(event.target.value)}
            />
            {filter === "" ? null : (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="清除日志过滤"
                className="absolute top-1/2 right-1 -translate-y-1/2"
                onClick={() => setFilter("")}
              >
                <X aria-hidden="true" />
              </Button>
            )}
          </div>
          {displayedContent.trim() === "" ? (
            <p className="rounded-md border bg-muted/30 p-4 text-xs text-muted-foreground">
              {keyword ? "没有匹配关键词的日志行" : "日志文件当前为空"}
            </p>
          ) : (
            <pre className="max-h-[56vh] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-all">
              {displayedContent}
            </pre>
          )}
        </>
      ) : null}
    </div>
  )
}

export const ServiceDetailSheet = ({
  service,
  duplicateCount,
  tab,
  onTabChange,
  onClose,
  busy,
  onAction,
  onReveal,
  onCopy,
}: Props) => {
  const uptime = service ? formatUptime(service.startedAt) : null
  const envEntries = service ? Object.entries(service.environment) : []
  const policies = service ? policyBadges(service) : []
  const stateInfo = service ? STATE_STYLE[service.state] : null
  const fileName = service ? plistFileName(service.filePath) : null

  return (
    <Sheet
      open={service !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SheetContent
        side="right"
        className="flex h-full w-[min(96vw,680px)] flex-col gap-0 p-0 sm:max-w-[680px]"
      >
        {service && stateInfo ? (
          <>
            <SheetHeader className="space-y-3 border-b px-5 pt-5 pb-4 pr-12">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle className="text-base font-semibold break-all">
                    {shortServiceName(service.label)}
                  </SheetTitle>
                  {isPersonalService(service) ? (
                    <Badge variant="secondary">自建</Badge>
                  ) : null}
                  {duplicateCount > 1 ? (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                    >
                      {`Label 重复 ×${duplicateCount}`}
                    </Badge>
                  ) : null}
                  {service.requiresRoot ? (
                    <Badge variant="outline" className="gap-1">
                      <Shield aria-hidden="true" className="size-3" />
                      系统只读
                    </Badge>
                  ) : null}
                </div>
                <SheetDescription className="flex flex-wrap items-center gap-1.5 font-mono text-xs break-all">
                  <span>{service.label}</span>
                  {fileName && fileName !== `${service.label}.plist` ? (
                    <span className="text-amber-700 dark:text-amber-400">
                      {`(${fileName})`}
                    </span>
                  ) : null}
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="复制服务标识"
                    onClick={() => onCopy(service.label, "服务标识")}
                  >
                    <Copy aria-hidden="true" className="size-3" />
                  </Button>
                </SheetDescription>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-medium ${stateInfo.badge}`}
                >
                  <span className={`size-1.5 rounded-full ${stateInfo.dot}`} />
                  {stateInfo.label}
                  {uptime ? ` · ${uptime}` : ""}
                </span>
                <Badge variant="outline">
                  {`${domainShortLabel(service.domain)}域 · ${service.loaded ? "已加载" : "未加载"}`}
                </Badge>
                {service.pid !== null ? (
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {`PID ${service.pid}`}
                  </Badge>
                ) : null}
                {service.listeningPorts.map((port) => (
                  <Badge
                    key={port}
                    variant="secondary"
                    className="font-mono tabular-nums"
                  >
                    {`:${port}`}
                  </Badge>
                ))}
                {service.lastExitCode !== null && service.lastExitCode !== 0 ? (
                  <Badge
                    variant="destructive"
                    className="font-mono tabular-nums"
                  >
                    {`上次退出码 ${service.lastExitCode}`}
                  </Badge>
                ) : null}
              </div>

              {duplicateCount > 1 ? (
                <Alert className="border-amber-500/40 bg-amber-500/5">
                  <AlertTitle className="text-xs">
                    {`同目录下有 ${duplicateCount} 个 plist 共用该 Label`}
                  </AlertTitle>
                  <AlertDescription className="text-xs">
                    {`当前查看的是 ${fileName}。launchd 按 Label 识别服务，因此重复文件会显示相同的 PID 与运行状态；卸载多余副本时仅会移出该 plist 文件，不会停止同 Label 的其余配置。`}
                  </AlertDescription>
                </Alert>
              ) : null}

              {service.requiresRoot ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  <span>
                    系统级服务需要 root 权限修改，这里提供只读排障与日志查看
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onReveal(service)}
                  >
                    <FolderOpen aria-hidden="true" className="size-3.5" />在
                    Finder 显示
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {service.state === "running" ? (
                    <>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => onAction("restart", service)}
                      >
                        <RotateCw aria-hidden="true" className="size-3.5" />
                        重启
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onAction("stop", service)}
                      >
                        <Square aria-hidden="true" className="size-3.5" />
                        停止
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        onAction(service.loaded ? "start" : "load", service)
                      }
                    >
                      <Play aria-hidden="true" className="size-3.5" />
                      {service.loaded ? "启动" : "加载并启动"}
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onReveal(service)}
                  >
                    <FolderOpen aria-hidden="true" className="size-3.5" />
                    Finder
                  </Button>

                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          aria-label="更多服务操作"
                        >
                          <MoreHorizontal
                            aria-hidden="true"
                            className="size-4"
                          />
                          更多
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() =>
                          onAction(
                            service.disabled ? "enable" : "disable",
                            service
                          )
                        }
                      >
                        <Power aria-hidden="true" className="size-3.5" />
                        {service.disabled ? "启用开机自启" : "禁用开机自启"}
                      </DropdownMenuItem>
                      {service.loaded ? (
                        <DropdownMenuItem
                          onClick={() => onAction("load", service)}
                        >
                          <RefreshCw aria-hidden="true" className="size-3.5" />
                          重新加载 plist
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => onAction("unload", service)}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        卸载并移到废纸篓
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <Tabs
                value={tab}
                onValueChange={(next) => onTabChange(next as InspectorTab)}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="overview">概览</TabsTrigger>
                  <TabsTrigger value="logs">
                    日志
                    {service.stderrPath || service.stdoutPath ? "" : "（未配）"}
                  </TabsTrigger>
                  <TabsTrigger value="plist">plist 原文</TabsTrigger>
                </TabsList>

                <TabsContent value="overview" className="space-y-4 pt-3">
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle>启动命令与文件位置</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <PathBlock
                        label="启动命令"
                        value={fullCommandLine(service)}
                        onCopy={() =>
                          onCopy(fullCommandLine(service), "启动命令")
                        }
                      />
                      {service.workingDirectory ? (
                        <PathBlock
                          label="工作目录"
                          value={service.workingDirectory}
                          onCopy={() =>
                            onCopy(service.workingDirectory ?? "", "工作目录")
                          }
                        />
                      ) : null}
                      <PathBlock
                        label="plist 文件"
                        value={service.filePath}
                        onCopy={() => onCopy(service.filePath, "plist 路径")}
                        onReveal={() => onReveal(service)}
                      />
                      {service.stderrPath ? (
                        <PathBlock
                          label="错误日志路径（stderr）"
                          value={service.stderrPath}
                          onCopy={() =>
                            onCopy(service.stderrPath ?? "", "stderr 路径")
                          }
                        />
                      ) : null}
                      {service.stdoutPath &&
                      service.stdoutPath !== service.stderrPath ? (
                        <PathBlock
                          label="标准输出路径（stdout）"
                          value={service.stdoutPath}
                          onCopy={() =>
                            onCopy(service.stdoutPath ?? "", "stdout 路径")
                          }
                        />
                      ) : null}
                    </CardContent>
                  </Card>

                  <Card size="sm">
                    <CardHeader>
                      <CardTitle>运行策略</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {policies.map((tag) => (
                          <Badge key={tag} variant="secondary">
                            {tag}
                          </Badge>
                        ))}
                        {service.processType ? (
                          <Badge variant="outline">
                            {`进程类型：${service.processType}`}
                          </Badge>
                        ) : null}
                        {service.throttleInterval !== null ? (
                          <Badge variant="outline">
                            {`重启节流：${service.throttleInterval}s`}
                          </Badge>
                        ) : null}
                        {service.startInterval !== null ? (
                          <Badge variant="outline">
                            {`周期：${formatIntervalHuman(service.startInterval)}`}
                          </Badge>
                        ) : null}
                      </div>
                      {service.lastExitCode !== null ? (
                        <p className="text-xs text-muted-foreground">
                          {`最近一次退出码：${service.lastExitCode}${service.lastExitCode === 0 ? "（正常退出）" : "（异常退出，建议切到「日志」查看报错）"}`}
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>

                  {envEntries.length > 0 ? (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle>{`环境变量（${envEntries.length}）`}</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {envEntries.map(([key, value]) => (
                          <div
                            key={key}
                            className="space-y-0.5 rounded-md border bg-muted/30 px-2.5 py-1.5 font-mono text-xs"
                          >
                            <p className="font-medium text-foreground">{key}</p>
                            <p className="break-all text-muted-foreground">
                              {value}
                            </p>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  ) : null}
                </TabsContent>

                <TabsContent value="logs">
                  <ServiceLogsPane
                    key={service.filePath}
                    service={service}
                    active={tab === "logs"}
                    onCopy={onCopy}
                  />
                </TabsContent>

                <TabsContent value="plist" className="space-y-3 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs break-all text-muted-foreground">
                      {service.filePath}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onReveal(service)}
                      >
                        <FolderOpen aria-hidden="true" className="size-3.5" />
                        Finder
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onCopy(service.plist, "plist 原文")}
                      >
                        <Copy aria-hidden="true" className="size-3.5" />
                        复制原文
                      </Button>
                    </div>
                  </div>
                  <pre className="max-h-[62vh] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-all">
                    {service.plist}
                  </pre>
                </TabsContent>
              </Tabs>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
