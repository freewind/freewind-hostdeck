import {
  MCP_BRIDGE_BUILTIN_TOOLS,
  type McpBridgeBuiltinToolName,
  type McpBridgeLogLevel,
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
  Code2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { IdeaEditor } from "@/components/freewind/idea-editor"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  useClearMcpBridgeLogs,
  useClearMcpBridgePerfLog,
  useMcpBridgeLogsQuery,
  useMcpBridgePerfLogQuery,
  useMcpBridgeStateQuery,
  useRestartMcpBridge,
  useRotateMcpBridgeToken,
  useUpdateMcpBridgeConfig,
} from "./queries"
import { UpstreamServerDialog } from "./UpstreamServerDialog"

const BUILTIN_TOOL_META: Record<
  McpBridgeBuiltinToolName,
  { label: string; description: string; risk?: string }
> = {
  run_command: {
    label: "run_command",
    description: "在本机执行 bash 命令（支持工作目录、超时控制与超长输出落盘）",
    risk: "高权限",
  },
  read_file: {
    label: "read_file",
    description: "按行号读取本机文本文件，支持 offset/limit 分段读取",
  },
  edit_file: {
    label: "edit_file",
    description: "按精确字符串替换编辑文本文件（支持全部替换）",
    risk: "写文件",
  },
  write_file: {
    label: "write_file",
    description: "新建、覆盖或追加写入文本文件，自动创建父目录",
    risk: "写文件",
  },
  list_directory: {
    label: "list_directory",
    description: "列出目录中的文件和子目录（最多 1000 项）",
  },
  DisplayMessage: {
    label: "DisplayMessage",
    description: "向客户端 UI 发送 ProjectPath / CurrentTask 状态消息",
  },
}

const formatTime = (ms: number): string => {
  const d = new Date(ms)
  return d.toLocaleTimeString("zh-CN", { hour12: false })
}

export const McpBridgePage = () => {
  const keymap = useEditorKeymapStore((s) => s.keymap)
  const setKeymap = useEditorKeymapStore((s) => s.setKeymap)
  const [tab, setTab] = useState("overview")
  const stateQuery = useMcpBridgeStateQuery()
  const [autoRefreshLogs, setAutoRefreshLogs] = useState(true)
  const logsQuery = useMcpBridgeLogsQuery({
    enabled: tab === "logs",
    autoRefresh: tab === "logs" && autoRefreshLogs,
  })
  const perfQuery = useMcpBridgePerfLogQuery(tab === "perf")

  const updateConfig = useUpdateMcpBridgeConfig()
  const rotateToken = useRotateMcpBridgeToken()
  const restartBridge = useRestartMcpBridge()
  const clearLogs = useClearMcpBridgeLogs()
  const clearPerfLog = useClearMcpBridgePerfLog()

  const [showToken, setShowToken] = useState(false)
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

  const [toolSearch, setToolSearch] = useState("")
  const [toolFilter, setToolFilter] = useState<"all" | "builtin" | "upstream">(
    "all"
  )
  const [logLevelFilter, setLogLevelFilter] = useState<
    "all" | McpBridgeLogLevel
  >("all")
  const [logSearch, setLogSearch] = useState("")

  const [upstreamDialogOpen, setUpstreamDialogOpen] = useState(false)
  const [editingUpstreamName, setEditingUpstreamName] = useState<string | null>(
    null
  )
  const [jsonDialogOpen, setJsonDialogOpen] = useState(false)
  const [jsonDraft, setJsonDraft] = useState("{}")
  const [jsonError, setJsonError] = useState<string | null>(null)

  const data = stateQuery.data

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
    typeof window !== "undefined" ? `${window.location.origin}/mcp` : "/mcp"

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`已复制${label}`)
    } catch {
      toast.error(`复制${label}失败`)
    }
  }

  const handleToggleEnabled = async (enabled: boolean) => {
    try {
      await updateConfig.mutateAsync({ enabled })
      toast.success(enabled ? "MCP Bridge 已启用" : "MCP Bridge 已停用")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleSaveBasicConfig = async () => {
    try {
      const parsedInstructionPaths = instructionPathsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
      await updateConfig.mutateAsync({
        workDir: workDir.trim(),
        skillsDir: skillsDir.trim(),
        instructionFiles,
        instructionFilePaths: parsedInstructionPaths,
        customInstructions,
      })
      setWorkDirDraft(null)
      setSkillsDirDraft(null)
      setInstructionFilesDraft(null)
      setInstructionPathsDraft(null)
      setCustomInstructionsDraft(null)
      toast.success("基础配置已保存并生效")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleToggleBuiltinTool = async (
    name: McpBridgeBuiltinToolName,
    checked: boolean
  ) => {
    try {
      await updateConfig.mutateAsync({ tools: { [name]: checked } })
      toast.success(`${name} 已${checked ? "启用" : "禁用"}`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleRotateToken = async () => {
    if (
      !window.confirm(
        "确定要重置 Bearer Token 吗？重置后 Chrome 扩展需要同步更新为新 Token。"
      )
    ) {
      return
    }
    try {
      await rotateToken.mutateAsync()
      setShowToken(true)
      toast.success("Token 已重置，请更新扩展配置")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleRestart = async () => {
    try {
      await restartBridge.mutateAsync()
      toast.success("MCP Bridge 已重启并刷新上游连接")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleSaveUpstream = async (
    name: string,
    cfg: McpBridgeUpstreamConfig
  ) => {
    if (!data) return
    try {
      await updateConfig.mutateAsync({
        mcpServers: {
          ...data.config.mcpServers,
          [name]: cfg,
        },
      })
      setUpstreamDialogOpen(false)
      toast.success(`已保存上游 MCP「${name}」`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleToggleUpstream = async (name: string, disabled: boolean) => {
    if (!data) return
    const existing = data.config.mcpServers[name]
    if (!existing) return
    try {
      await updateConfig.mutateAsync({
        mcpServers: {
          ...data.config.mcpServers,
          [name]: { ...existing, disabled },
        },
      })
      toast.success(`上游「${name}」已${disabled ? "禁用" : "启用"}`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleDeleteUpstream = async (name: string) => {
    if (!data) return
    if (!window.confirm(`确定要删除上游 MCP「${name}」吗？`)) return
    const next = { ...data.config.mcpServers }
    delete next[name]
    try {
      await updateConfig.mutateAsync({ mcpServers: next })
      toast.success(`已删除上游 MCP「${name}」`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleSaveJsonUpstreams = async () => {
    try {
      const parsed = JSON.parse(jsonDraft) as Record<
        string,
        McpBridgeUpstreamConfig
      >
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("根结构必须是 JSON 对象（键值对为 服务器名 -> 配置）")
        return
      }
      setJsonError(null)
      await updateConfig.mutateAsync({ mcpServers: parsed })
      setJsonDialogOpen(false)
      toast.success("已保存上游 MCP JSON 配置")
    } catch (error) {
      setJsonError(describeError(error))
    }
  }

  const filteredTools = useMemo(() => {
    const list = data?.tools ?? []
    const q = toolSearch.trim().toLowerCase()
    return list.filter((item) => {
      if (toolFilter !== "all" && item.source !== toolFilter) return false
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.serverName ?? "").toLowerCase().includes(q)
      )
    })
  }, [data?.tools, toolSearch, toolFilter])

  const filteredLogs = useMemo(() => {
    const list = [...(logsQuery.data?.logs ?? [])].reverse()
    const q = logSearch.trim().toLowerCase()
    return list.filter((entry) => {
      if (logLevelFilter !== "all" && entry.level !== logLevelFilter) {
        return false
      }
      if (!q) return true
      return (
        entry.message.toLowerCase().includes(q) ||
        (entry.tag ?? "").toLowerCase().includes(q)
      )
    })
  }, [logsQuery.data?.logs, logLevelFilter, logSearch])

  if (stateQuery.isLoading) {
    return (
      <div className="space-y-4 p-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (stateQuery.isError || !data) {
    return (
      <div className="p-4">
        <Card>
          <CardHeader>
            <CardTitle>无法加载 MCP Bridge 状态</CardTitle>
            <CardDescription>{describeError(stateQuery.error)}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => void stateQuery.refetch()}>重试</Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const connectedUpstreams = data.upstreams.filter((u) => u.connected).length
  const enabledUpstreams = data.upstreams.filter((u) => !u.disabled).length
  const basicDirty =
    workDir.trim() !== data.config.workDir ||
    skillsDir.trim() !== data.config.skillsDir ||
    instructionFiles !== data.config.instructionFiles ||
    instructionPathsText.trim() !==
      data.config.instructionFilePaths.join("\n").trim() ||
    customInstructions !== data.config.customInstructions

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PageHeader
            title="MCP Bridge"
            titleClassName="text-lg font-semibold"
            loading={stateQuery.isLoading}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={data.running ? "success-light" : "secondary"}>
                {data.running ? "运行中" : "已停用"}
              </Badge>
              <div className="flex items-center gap-1.5 rounded-md border px-2.5 py-1">
                <span className="text-xs text-muted-foreground">启用</span>
                <Switch
                  checked={data.config.enabled}
                  disabled={updateConfig.isPending}
                  onCheckedChange={(v) => void handleToggleEnabled(v)}
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={restartBridge.isPending || !data.config.enabled}
                onClick={() => void handleRestart()}
              >
                <RotateCcw className="size-3.5" />
                重启
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={stateQuery.isFetching}
                onClick={() => void stateQuery.refetch()}
              >
                <RefreshCw className="size-3.5" />
                刷新
              </Button>
            </div>
          </PageHeader>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {`复用当前端口提供 /mcp 与 /perf · 已暴露 ${data.tools.length} 个工具 · 上游 ${connectedUpstreams}/${enabledUpstreams} 已连接`}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
            <TabsTrigger value="overview" className="gap-1.5">
              <Cable className="size-3.5" />
              连接与配置
            </TabsTrigger>
            <TabsTrigger value="tools" className="gap-1.5">
              <Wrench className="size-3.5" />
              工具与上游 ({data.tools.length})
            </TabsTrigger>
            <TabsTrigger value="logs" className="gap-1.5">
              <Terminal className="size-3.5" />
              运行日志
            </TabsTrigger>
            <TabsTrigger value="perf" className="gap-1.5">
              <FileText className="size-3.5" />
              性能日志
            </TabsTrigger>
          </TabsList>

          {/* 1. 连接与基础配置 */}
          <TabsContent value="overview" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="size-4" />
                  Chrome 扩展连接信息
                </CardTitle>
                <CardDescription>
                  在 Gemini MCP Bridge 扩展选项中填入以下地址与 Bearer
                  Token。服务直接复用当前 HostDeck 端口，同时保持 Origin 与
                  Token 校验。
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label>MCP 端点地址</Label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={endpointUrl}
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void copyText(endpointUrl, "端点地址")}
                    >
                      <Copy className="size-3.5" />
                      复制
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Bearer Token</Label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      readOnly
                      type={showToken ? "text" : "password"}
                      value={data.config.token}
                      className="min-w-[200px] flex-1 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setShowToken((v) => !v)}
                      title={showToken ? "隐藏 Token" : "显示 Token"}
                    >
                      {showToken ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void copyText(data.config.token, "Token")}
                    >
                      <Copy className="size-3.5" />
                      复制
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={rotateToken.isPending}
                      onClick={() => void handleRotateToken()}
                    >
                      <RotateCcw className="size-3.5" />
                      重置
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FolderOpen className="size-4" />
                  工作目录、指令文件与 Skills 根目录
                </CardTitle>
                <CardDescription>
                  配置命令执行的默认工作目录、自定义系统提示词、指令文件路径与全局
                  Skills 目录。
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="bridge-workdir">工作目录（workDir）</Label>
                    <Input
                      id="bridge-workdir"
                      value={workDir}
                      onChange={(e) => setWorkDirDraft(e.target.value)}
                      placeholder="例如 /Users/you/workspace 或 ~"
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
                    <p className="text-xs text-muted-foreground">
                      实际解析：{data.skillsDirResolved}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bridge-custom-instructions">
                    自定义系统提示词（可选）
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
                    height={160}
                    placeholder="留空则不注入自定义提示词；与下方指令文件可同时生效"
                    onValueChange={setCustomInstructionsDraft}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bridge-instruction-paths">
                    指令文件路径（可选，每行一个）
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
                    height={96}
                    placeholder={
                      "留空则不注入任何指令文件，例如：\n~/.gemini/GEMINI.md\nAGENTS.md"
                    }
                    onValueChange={setInstructionPathsDraft}
                  />
                  <p className="text-xs text-muted-foreground">
                    支持 ~ 路径、绝对路径或相对工作目录的路径；文件内支持 @path
                    递归导入。
                  </p>
                </div>

                <div className="flex items-center justify-between rounded-md border px-3 py-2.5">
                  <div className="pr-4">
                    <div className="text-sm font-medium">
                      注入系统提示词、指令文件与 Skills 索引
                    </div>
                    <div className="text-xs text-muted-foreground">
                      开启后在 MCP initialize
                      握手时附带自定义提示词、已配置的指令文件及 Skills
                      清单（均为可选，都有则一并注入）
                    </div>
                  </div>
                  <Switch
                    checked={instructionFiles}
                    onCheckedChange={setInstructionFilesDraft}
                  />
                </div>

                <div className="flex justify-end">
                  <Button
                    disabled={!basicDirty || updateConfig.isPending}
                    onClick={() => void handleSaveBasicConfig()}
                  >
                    {updateConfig.isPending ? "保存中…" : "保存基础配置"}
                  </Button>
                </div>

                <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      已识别的指令文件 ({data.instructionFilesFound.length})
                    </div>
                    {data.instructionFilesFound.length ? (
                      <ul className="space-y-1 font-mono text-xs">
                        {data.instructionFilesFound.map((file) => (
                          <li key={file} className="truncate">
                            {file}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="text-xs text-muted-foreground">
                        未命中任何已配置的指令文件
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Sparkles className="size-3.5" />
                      已扫描到的 Skills ({data.skills.length})
                    </div>
                    {data.skills.length ? (
                      <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                        {data.skills.map((skill) => (
                          <Badge
                            key={skill.folder}
                            variant="outline"
                            title={skill.description || skill.name}
                          >
                            {skill.folder}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-muted-foreground">
                        该目录下未发现 SKILL.md
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* 2. 工具与上游 MCP */}
          <TabsContent value="tools" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">内置工具开关</CardTitle>
                <CardDescription>
                  控制本机内置工具是否向扩展暴露；修改后立即重载生效。
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {MCP_BRIDGE_BUILTIN_TOOLS.map((toolName) => {
                    const meta = BUILTIN_TOOL_META[toolName]
                    const checked = data.config.tools[toolName]
                    return (
                      <div
                        key={toolName}
                        className="flex items-start justify-between gap-3 rounded-lg border p-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-sm font-medium">
                              {meta.label}
                            </span>
                            {meta.risk ? (
                              <Badge variant="warning-light" size="sm">
                                {meta.risk}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {meta.description}
                          </p>
                        </div>
                        <Switch
                          checked={checked}
                          disabled={updateConfig.isPending}
                          onCheckedChange={(v) =>
                            void handleToggleBuiltinTool(toolName, v)
                          }
                        />
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    上游 MCP Servers ({data.upstreams.length})
                  </CardTitle>
                  <CardDescription>
                    透传配置的 MCP 服务器，工具名自动加上 &lt;名称&gt;__ 前缀。
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setJsonDraft(
                        JSON.stringify(data.config.mcpServers, null, 2)
                      )
                      setJsonError(null)
                      setJsonDialogOpen(true)
                    }}
                  >
                    <Code2 className="size-3.5" />
                    JSON 编辑
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditingUpstreamName(null)
                      setUpstreamDialogOpen(true)
                    }}
                  >
                    <Plus className="size-3.5" />
                    添加上游
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {data.upstreams.length === 0 ? (
                  <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                    尚未配置上游 MCP 服务器。点击右上角「添加上游」或「JSON
                    编辑」添加。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {data.upstreams.map((u) => {
                      const cfg = data.config.mcpServers[u.name]
                      const summary =
                        cfg && "url" in cfg
                          ? cfg.url
                          : cfg
                            ? [cfg.command, ...(cfg.args ?? [])].join(" ")
                            : ""
                      return (
                        <div
                          key={u.name}
                          className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-semibold">
                                {u.name}
                              </span>
                              <Badge variant="outline" size="sm">
                                {u.transport}
                              </Badge>
                              {u.disabled ? (
                                <Badge variant="secondary" size="sm">
                                  已禁用
                                </Badge>
                              ) : u.connected ? (
                                <Badge variant="success-light" size="sm">
                                  已连接 · {u.toolCount} 工具
                                </Badge>
                              ) : (
                                <Badge variant="destructive-light" size="sm">
                                  未连接
                                </Badge>
                              )}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {summary}
                            </div>
                            {u.error ? (
                              <div className="text-xs text-destructive">
                                {u.error}
                              </div>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 self-end sm:self-center">
                            <Switch
                              checked={!u.disabled}
                              disabled={updateConfig.isPending}
                              onCheckedChange={(checked) =>
                                void handleToggleUpstream(u.name, !checked)
                              }
                            />
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                setEditingUpstreamName(u.name)
                                setUpstreamDialogOpen(true)
                              }}
                              title="编辑"
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => void handleDeleteUpstream(u.name)}
                              title="删除"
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

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  当前已暴露工具清单 ({filteredTools.length}/{data.tools.length}
                  )
                </CardTitle>
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={toolSearch}
                      onChange={(e) => setToolSearch(e.target.value)}
                      placeholder="按工具名、来源或描述筛选…"
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {(["all", "builtin", "upstream"] as const).map((mode) => (
                      <Button
                        key={mode}
                        size="sm"
                        variant={toolFilter === mode ? "default" : "outline"}
                        onClick={() => setToolFilter(mode)}
                      >
                        {mode === "all"
                          ? "全部"
                          : mode === "builtin"
                            ? "内置"
                            : "上游"}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {filteredTools.length === 0 ? (
                  <div className="py-6 text-center text-sm text-muted-foreground">
                    没有匹配的工具
                  </div>
                ) : (
                  <div className="divide-y rounded-md border">
                    {filteredTools.map((tool) => (
                      <div key={tool.name} className="space-y-1 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold">
                            {tool.name}
                          </span>
                          <Badge
                            variant={
                              tool.source === "builtin"
                                ? "info-light"
                                : "outline"
                            }
                            size="sm"
                          >
                            {tool.source === "builtin"
                              ? "内置"
                              : tool.serverName}
                          </Badge>
                        </div>
                        {tool.description ? (
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {tool.description}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* 3. 运行日志 */}
          <TabsContent value="logs" className="space-y-4">
            <Card>
              <CardHeader className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">运行与调用日志</CardTitle>
                    <CardDescription>
                      内存中保留最近 300 条请求、工具调用与上游状态日志。
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 rounded-md border px-2.5 py-1">
                      <span className="text-xs text-muted-foreground">
                        自动刷新
                      </span>
                      <Switch
                        checked={autoRefreshLogs}
                        onCheckedChange={setAutoRefreshLogs}
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void logsQuery.refetch()}
                    >
                      <RefreshCw className="size-3.5" />
                      刷新
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={clearLogs.isPending}
                      onClick={() => void clearLogs.mutateAsync()}
                    >
                      <Trash2 className="size-3.5" />
                      清空
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="搜索日志内容或请求号 (#12)…"
                    className="h-8 min-w-[200px] flex-1 text-xs"
                  />
                  <div className="flex items-center gap-1">
                    {(["all", "info", "warn", "error"] as const).map((lvl) => (
                      <Button
                        key={lvl}
                        size="sm"
                        variant={logLevelFilter === lvl ? "default" : "outline"}
                        onClick={() => setLogLevelFilter(lvl)}
                      >
                        {lvl === "all" ? "全部" : lvl.toUpperCase()}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {filteredLogs.length === 0 ? (
                  <div className="py-8 text-center text-sm text-muted-foreground">
                    暂无日志记录
                  </div>
                ) : (
                  <div className="max-h-[60vh] divide-y overflow-y-auto rounded-md border font-mono text-xs">
                    {filteredLogs.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-baseline gap-2 px-3 py-1.5"
                      >
                        <span className="shrink-0 text-muted-foreground">
                          {formatTime(entry.timestamp)}
                        </span>
                        <Badge
                          size="sm"
                          variant={
                            entry.level === "error"
                              ? "destructive-light"
                              : entry.level === "warn"
                                ? "warning-light"
                                : "secondary"
                          }
                        >
                          {entry.level.toUpperCase()}
                        </Badge>
                        {entry.tag ? (
                          <span className="shrink-0 font-semibold text-primary">
                            {entry.tag}
                          </span>
                        ) : null}
                        <span className="min-w-0 flex-1 break-all">
                          {entry.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* 4. 性能日志 */}
          <TabsContent value="perf" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    扩展性能日志 (/perf)
                  </CardTitle>
                  <CardDescription className="font-mono text-xs">
                    {perfQuery.data
                      ? `${perfQuery.data.path} (${perfQuery.data.sizeBytes} bytes)`
                      : "加载中…"}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void perfQuery.refetch()}
                  >
                    <RefreshCw className="size-3.5" />
                    刷新
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!perfQuery.data?.content}
                    onClick={() =>
                      void copyText(perfQuery.data?.content ?? "", "性能日志")
                    }
                  >
                    <Copy className="size-3.5" />
                    复制
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={clearPerfLog.isPending}
                    onClick={() => void clearPerfLog.mutateAsync()}
                  >
                    <Trash2 className="size-3.5" />
                    清空
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {perfQuery.data?.content ? (
                  <pre className="max-h-[60vh] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap">
                    {perfQuery.data.content}
                  </pre>
                ) : (
                  <div className="py-8 text-center text-sm text-muted-foreground">
                    尚无性能日志。在 Chrome 扩展选项中开启 Performance log
                    后，数据会自动上报到 /perf。
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {upstreamDialogOpen ? (
        <UpstreamServerDialog
          key={editingUpstreamName ?? "__new__"}
          open={upstreamDialogOpen}
          onOpenChange={setUpstreamDialogOpen}
          editingName={editingUpstreamName}
          initialConfig={
            editingUpstreamName
              ? (data.config.mcpServers[editingUpstreamName] ?? null)
              : null
          }
          existingNames={Object.keys(data.config.mcpServers)}
          submitting={updateConfig.isPending}
          onSubmit={handleSaveUpstream}
        />
      ) : null}

      <Dialog open={jsonDialogOpen} onOpenChange={setJsonDialogOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>批量编辑 mcpServers JSON</DialogTitle>
            <DialogDescription>
              与标准 MCP 客户端的 mcpServers 格式完全兼容，可直接粘贴替换。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <IdeaEditor
              id="bridge-mcp-servers-json"
              value={jsonDraft}
              defaultLanguage="json"
              plugins={getSharedIdeaEditorPlugins()}
              features={BARE_IDEA_EDITOR_FEATURES}
              keymapLayout="none"
              keymap={keymap}
              onKeymapChange={setKeymap}
              height={320}
              placeholder='{"fsearch": {"command": "fsearch", "args": ["mcp"]}}'
              onValueChange={setJsonDraft}
            />
            {jsonError ? (
              <div className="text-xs text-destructive">{jsonError}</div>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setJsonDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={updateConfig.isPending}
              onClick={() => void handleSaveJsonUpstreams()}
            >
              {updateConfig.isPending ? "保存中…" : "保存 JSON"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
