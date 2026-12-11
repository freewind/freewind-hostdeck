import {
  MCP_BRIDGE_BUILTIN_TOOLS,
  type McpBridgeBuiltinToolName,
  type McpBridgeUpstreamConfig,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import { Skeleton } from "@web/components/ui/skeleton"
import { Switch } from "@web/components/ui/switch"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@web/components/ui/tabs"
import {
  BARE_IDEA_EDITOR_FEATURES,
  getSharedIdeaEditorPlugins,
  useEditorKeymapStore,
} from "@web/hooks/use-editor-keymap"
import {
  Cable,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { IdeaEditor } from "@/components/freewind/idea-editor"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  useClearMcpBridgePerfLog,
  useMcpBridgePerfLogQuery,
  useMcpBridgeStateQuery,
  useRotateMcpBridgeToken,
  useUpdateMcpBridgeConfig,
} from "./queries"
import { UpstreamServerDialog } from "./UpstreamServerDialog"

const TOOL_DESCRIPTIONS: Record<McpBridgeBuiltinToolName, string> = {
  run_command: "在工作目录执行 bash 命令并返回 stdout/stderr",
  read_file: "按行号读取文件内容",
  edit_file: "精确替换文件中的指定片段",
  list_directory: "列出目录及符号链接目标",
  write_file: "写入或创建文件",
  DisplayMessage: "向客户端推送项目路径或当前任务提示",
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export const McpBridgePage = () => {
  const [tab, setTab] = useState("overview")
  const [showToken, setShowToken] = useState(false)
  const [upstreamDialogOpen, setUpstreamDialogOpen] = useState(false)
  const [editingUpstream, setEditingUpstream] = useState<{
    name: string
    config: McpBridgeUpstreamConfig
  } | null>(null)
  const [deletingUpstreamName, setDeletingUpstreamName] = useState<
    string | null
  >(null)

  const { keymap, setKeymap } = useEditorKeymapStore()
  const stateQuery = useMcpBridgeStateQuery()
  const perfQuery = useMcpBridgePerfLogQuery(tab === "perf")
  const updateConfig = useUpdateMcpBridgeConfig()
  const rotateToken = useRotateMcpBridgeToken()
  const clearPerfLog = useClearMcpBridgePerfLog()

  const [portDraft, setPortDraft] = useState<string | null>(null)
  const [workDirDraft, setWorkDirDraft] = useState<string | null>(null)
  const [skillsDirDraft, setSkillsDirDraft] = useState<string | null>(null)
  const [instructionFilesDraft, setInstructionFilesDraft] = useState<
    boolean | null
  >(null)
  const [instructionPathsDraft, setInstructionPathsDraft] = useState<
    string | null
  >(null)
  const [customInstructionsDraft, setCustomInstructionsDraft] = useState<
    string | null
  >(null)

  const data = stateQuery.data
  const portText = portDraft ?? (data ? String(data.config.port) : "7341")
  const workDir = workDirDraft ?? data?.config.workDir ?? ""
  const skillsDir = skillsDirDraft ?? data?.config.skillsDir ?? ""
  const instructionFiles =
    instructionFilesDraft ?? data?.config.instructionFiles ?? true
  const instructionPathsText =
    instructionPathsDraft ??
    (data?.config.instructionFilePaths ?? []).join("\n")
  const customInstructions =
    customInstructionsDraft ?? data?.config.customInstructions ?? ""

  const endpointUrl =
    typeof window !== "undefined" && data
      ? `http://${window.location.hostname}:${data.config.port}/mcp`
      : "http://127.0.0.1:7341/mcp"

  const upstreamEntries = useMemo(
    () => Object.entries(data?.config.mcpServers ?? {}),
    [data?.config.mcpServers]
  )

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`已复制${label}`)
    } catch {
      toast.error(`复制${label}失败`)
    }
  }

  const handleSaveBasic = async () => {
    const parsedPort = Number(portText.trim())
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      toast.error("端口必须是 1 到 65535 之间的整数")
      return
    }
    const parsedInstructionPaths = instructionPathsText
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean)
    const portChanged = data !== undefined && parsedPort !== data.config.port
    try {
      await updateConfig.mutateAsync({
        port: parsedPort,
        workDir: workDir.trim(),
        skillsDir: skillsDir.trim(),
        instructionFiles,
        instructionFilePaths: parsedInstructionPaths,
        customInstructions,
      })
      setPortDraft(null)
      setWorkDirDraft(null)
      setSkillsDirDraft(null)
      setInstructionFilesDraft(null)
      setInstructionPathsDraft(null)
      setCustomInstructionsDraft(null)
      toast.success(
        portChanged
          ? "基础配置已保存；端口变更需重启独立服务生效，其余配置自动热重载"
          : "基础配置已保存，独立服务将自动热重载"
      )
    } catch (error) {
      toast.error(`保存失败：${describeError(error)}`)
    }
  }

  const handleRotateToken = async () => {
    try {
      await rotateToken.mutateAsync()
      setShowToken(true)
      toast.success("Token 已重置，独立服务将自动生效")
    } catch (error) {
      toast.error(`重置 Token 失败：${describeError(error)}`)
    }
  }

  const handleToggleBuiltinTool = async (
    name: McpBridgeBuiltinToolName,
    checked: boolean
  ) => {
    if (!data) return
    try {
      await updateConfig.mutateAsync({
        tools: { ...data.config.tools, [name]: checked },
      })
      toast.success(`${name} 已${checked ? "开启" : "关闭"}`)
    } catch (error) {
      toast.error(`更新失败：${describeError(error)}`)
    }
  }

  const handleSaveUpstream = async (
    name: string,
    cfg: McpBridgeUpstreamConfig
  ) => {
    if (!data) return
    const nextServers: Record<string, McpBridgeUpstreamConfig> = {
      ...data.config.mcpServers,
    }
    if (editingUpstream?.name && editingUpstream.name !== name) {
      delete nextServers[editingUpstream.name]
    }
    nextServers[name] = cfg
    try {
      await updateConfig.mutateAsync({ mcpServers: nextServers })
      setUpstreamDialogOpen(false)
      setEditingUpstream(null)
      toast.success(`上游服务器 "${name}" 已保存`)
    } catch (error) {
      toast.error(`保存上游失败：${describeError(error)}`)
    }
  }

  const handleToggleUpstream = async (name: string, enabled: boolean) => {
    if (!data) return
    const target = data.config.mcpServers[name]
    if (!target) return
    const nextCfg: McpBridgeUpstreamConfig = enabled
      ? (({ disabled: _d, ...rest }) => rest)(target)
      : { ...target, disabled: true }
    try {
      await updateConfig.mutateAsync({
        mcpServers: {
          ...data.config.mcpServers,
          [name]: nextCfg,
        },
      })
      toast.success(`${name} 已${enabled ? "启用" : "禁用"}`)
    } catch (error) {
      toast.error(`更新上游失败：${describeError(error)}`)
    }
  }

  const handleDeleteUpstream = async (name: string) => {
    if (!data) return
    const nextServers = { ...data.config.mcpServers }
    delete nextServers[name]
    try {
      await updateConfig.mutateAsync({ mcpServers: nextServers })
      setDeletingUpstreamName(null)
      toast.success(`已删除上游服务器 "${name}"`)
    } catch (error) {
      toast.error(`删除失败：${describeError(error)}`)
    }
  }

  const handleClearPerfLog = async () => {
    try {
      await clearPerfLog.mutateAsync()
      toast.success("性能日志已清空")
    } catch (error) {
      toast.error(`清空失败：${describeError(error)}`)
    }
  }

  if (stateQuery.isLoading || !data) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="MCP Bridge" loading />
        <div className="space-y-4 p-4 md:p-6">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    )
  }

  const enabledUpstreams = upstreamEntries.filter(
    ([, cfg]) => !cfg.disabled
  ).length
  const enabledBuiltins = MCP_BRIDGE_BUILTIN_TOOLS.filter(
    (name) => data.config.tools[name]
  ).length

  const basicDirty =
    portText.trim() !== String(data.config.port) ||
    workDir.trim() !== data.config.workDir ||
    skillsDir.trim() !== data.config.skillsDir ||
    instructionFiles !== data.config.instructionFiles ||
    instructionPathsText.trim() !==
      data.config.instructionFilePaths.join("\n").trim() ||
    customInstructions !== data.config.customInstructions

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader title="MCP Bridge" loading={stateQuery.isFetching}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={data.running ? "success-light" : "warning-light"}>
            {data.running
              ? `独立服务运行中 :${data.config.port}`
              : `未检测到端口 :${data.config.port}`}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void stateQuery.refetch()}
            disabled={stateQuery.isFetching}
          >
            <RefreshCw className="size-3.5" />
            刷新
          </Button>
        </div>
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <p className="mb-4 text-xs text-muted-foreground">
          管理独立运行的 local-mcp-bridge-server 配置文件（{data.configPath}）·
          内置工具 {enabledBuiltins}/{MCP_BRIDGE_BUILTIN_TOOLS.length} 已开启 ·
          上游 {enabledUpstreams}/{upstreamEntries.length} 已启用
        </p>
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList className="flex-wrap">
            <TabsTrigger value="overview" className="gap-1.5">
              <Cable className="size-3.5" />
              连接与基础配置
            </TabsTrigger>
            <TabsTrigger value="tools" className="gap-1.5">
              <Wrench className="size-3.5" />
              工具与上游 ({upstreamEntries.length})
            </TabsTrigger>
            <TabsTrigger value="perf" className="gap-1.5">
              <Sparkles className="size-3.5" />
              性能日志
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">扩展连接配置</CardTitle>
                <CardDescription>
                  在 Chrome 扩展 Gemini MCP Bridge 中填写以下独立服务端点与
                  Bearer Token
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>MCP 端点 URL</Label>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={endpointUrl}
                        className="font-mono text-xs"
                      />
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => void copyText(endpointUrl, "端点地址")}
                        aria-label="复制端点地址"
                      >
                        <Copy className="size-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Bearer Token</Label>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        type={showToken ? "text" : "password"}
                        value={data.config.token}
                        className="font-mono text-xs"
                      />
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => setShowToken((v) => !v)}
                        aria-label={showToken ? "隐藏 Token" : "显示 Token"}
                      >
                        {showToken ? (
                          <EyeOff className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() =>
                          void copyText(data.config.token, "Bearer Token")
                        }
                        aria-label="复制 Token"
                      >
                        <Copy className="size-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleRotateToken()}
                        disabled={rotateToken.isPending}
                      >
                        <KeyRound className="size-3.5" />
                        重置
                      </Button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">工作区与指令配置</CardTitle>
                <CardDescription>
                  配置服务端口、工作目录、Skills
                  根目录以及每次初始化注入的指令文件与自定义系统提示词（保存后独立服务自动热重载）
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="bridge-port">监听端口（port）</Label>
                    <Input
                      id="bridge-port"
                      type="number"
                      min={1}
                      max={65535}
                      value={portText}
                      onChange={(e) => setPortDraft(e.target.value)}
                      className="font-mono text-xs"
                    />
                    <p className="text-xs text-muted-foreground">
                      修改端口后需手动重启独立服务进程
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bridge-workdir">
                      <span className="inline-flex items-center gap-1.5">
                        <FolderOpen className="size-3.5" />
                        工作目录（workDir）
                      </span>
                    </Label>
                    <Input
                      id="bridge-workdir"
                      value={workDir}
                      onChange={(e) => setWorkDirDraft(e.target.value)}
                      placeholder="留空则使用进程启动目录"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bridge-skillsdir">
                      Skills 根目录（skillsDir）
                    </Label>
                    <Input
                      id="bridge-skillsdir"
                      value={skillsDir}
                      onChange={(e) => setSkillsDirDraft(e.target.value)}
                      placeholder="~/.agents/skills"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bridge-custom-instructions">
                    自定义系统提示词（customInstructions，可选）
                  </Label>
                  <IdeaEditor
                    id="bridge-custom-instructions"
                    value={customInstructions}
                    defaultLanguage="markdown"
                    plugins={getSharedIdeaEditorPlugins()}
                    features={BARE_IDEA_EDITOR_FEATURES}
                    keymapLayout="none"
                    keymap={keymap}
                    onKeymapChange={setKeymap}
                    onValueChange={(next) => setCustomInstructionsDraft(next)}
                    placeholder="填写需要每次连接时自动注入给 AI 的系统提示词（留空则不注入）"
                    className="min-h-28 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bridge-instruction-paths">
                    指令文件路径列表（instructionFilePaths，每行一个，可选）
                  </Label>
                  <IdeaEditor
                    id="bridge-instruction-paths"
                    value={instructionPathsText}
                    defaultLanguage="plaintext"
                    plugins={getSharedIdeaEditorPlugins()}
                    features={BARE_IDEA_EDITOR_FEATURES}
                    keymapLayout="none"
                    keymap={keymap}
                    onKeymapChange={setKeymap}
                    onValueChange={(next) => setInstructionPathsDraft(next)}
                    placeholder={"~/.gemini/GEMINI.md\nAGENTS.md"}
                    className="min-h-24 font-mono text-xs"
                  />
                  <p className="text-xs text-muted-foreground">
                    支持 ~ 开头、绝对路径或相对于 workDir
                    的路径；为空时不读取任何指令文件
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border p-3">
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium">
                      初始化时注入指令文件与 Skills 索引
                    </div>
                    <div className="text-xs text-muted-foreground">
                      开启后在 MCP initialize 阶段注入上方配置的指令文件与
                      skillsDir 索引
                    </div>
                  </div>
                  <Switch
                    checked={instructionFiles}
                    onCheckedChange={(checked) =>
                      setInstructionFilesDraft(checked)
                    }
                  />
                </div>

                <div className="flex justify-end">
                  <Button
                    onClick={() => void handleSaveBasic()}
                    disabled={!basicDirty || updateConfig.isPending}
                  >
                    保存基础配置
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="tools" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">内置工具开关</CardTitle>
                <CardDescription>
                  控制 local-mcp-bridge-server 对客户端暴露的本地内置工具
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 md:grid-cols-2">
                  {MCP_BRIDGE_BUILTIN_TOOLS.map((toolName) => (
                    <div
                      key={toolName}
                      className="flex items-center justify-between gap-3 rounded-md border p-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-mono text-xs font-medium">
                          {toolName}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {TOOL_DESCRIPTIONS[toolName]}
                        </div>
                      </div>
                      <Switch
                        checked={data.config.tools[toolName]}
                        onCheckedChange={(checked) =>
                          void handleToggleBuiltinTool(toolName, checked)
                        }
                        disabled={updateConfig.isPending}
                      />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-base">
                    上游 MCP Servers ({upstreamEntries.length})
                  </CardTitle>
                  <CardDescription>
                    透传外部 stdio / Streamable HTTP MCP
                    服务的工具，暴露名称自动加 &lt;server&gt;__ 前缀
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingUpstream(null)
                    setUpstreamDialogOpen(true)
                  }}
                >
                  <Plus className="size-3.5" />
                  添加上游
                </Button>
              </CardHeader>
              <CardContent>
                {upstreamEntries.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    尚未配置任何上游 MCP 服务器
                  </p>
                ) : (
                  <div className="space-y-2">
                    {upstreamEntries.map(([name, cfg]) => {
                      const transport = "url" in cfg ? "http" : "stdio"
                      const enabled = !cfg.disabled
                      return (
                        <div
                          key={name}
                          className="flex flex-col justify-between gap-3 rounded-md border p-3 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-medium">
                                {name}
                              </span>
                              <Badge variant="outline">{transport}</Badge>
                              {!enabled ? (
                                <Badge variant="secondary">已禁用</Badge>
                              ) : null}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {"url" in cfg
                                ? cfg.url
                                : [cfg.command, ...(cfg.args ?? [])].join(" ")}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Switch
                              checked={enabled}
                              onCheckedChange={(checked) =>
                                void handleToggleUpstream(name, checked)
                              }
                              disabled={updateConfig.isPending}
                            />
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                setEditingUpstream({ name, config: cfg })
                                setUpstreamDialogOpen(true)
                              }}
                              aria-label={`编辑 ${name}`}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => setDeletingUpstreamName(name)}
                              aria-label={`删除 ${name}`}
                            >
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="perf" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">扩展性能日志</CardTitle>
                  <CardDescription>
                    {perfQuery.data
                      ? `${perfQuery.data.path} (${formatBytes(perfQuery.data.sizeBytes)})`
                      : "来自独立服务 /perf 端点上报的扩展性能记录"}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void perfQuery.refetch()}
                    disabled={perfQuery.isFetching}
                  >
                    <RefreshCw className="size-3.5" />
                    刷新
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleClearPerfLog()}
                    disabled={clearPerfLog.isPending}
                  >
                    <Trash2 className="size-3.5" />
                    清空
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="max-h-[540px] overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs leading-relaxed">
                  {perfQuery.data?.content ? (
                    <pre className="whitespace-pre-wrap break-words">
                      {perfQuery.data.content}
                    </pre>
                  ) : (
                    <div className="flex items-center gap-2 py-8 text-center text-muted-foreground">
                      <FileText className="size-4" />
                      暂无性能日志
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <UpstreamServerDialog
        open={upstreamDialogOpen}
        onOpenChange={(open) => {
          setUpstreamDialogOpen(open)
          if (!open) setEditingUpstream(null)
        }}
        editingName={editingUpstream?.name ?? null}
        initialConfig={editingUpstream?.config ?? null}
        existingNames={Object.keys(data.config.mcpServers)}
        submitting={updateConfig.isPending}
        onSubmit={handleSaveUpstream}
      />

      <Dialog
        open={deletingUpstreamName !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingUpstreamName(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除上游 MCP 服务器</DialogTitle>
            <DialogDescription>
              确定要从配置中移除上游服务器「{deletingUpstreamName}」吗？
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeletingUpstreamName(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                deletingUpstreamName &&
                void handleDeleteUpstream(deletingUpstreamName)
              }
              disabled={updateConfig.isPending}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
