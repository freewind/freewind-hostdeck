import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  LinuxQqInstance,
  LinuxQqOcrResponse,
  LinuxQqShortcutKey,
} from "@shared/api-contract"
import { buildLinuxQqScreenUrl } from "@shared/client-api"
import {
  ArrowDown,
  ArrowUp,
  ClipboardCopy,
  ClipboardPaste,
  CornerDownLeft,
  Delete,
  Eye,
  ImagePlus,
  Loader2,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  ScanText,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Terminal,
  Trash2,
} from "lucide-react"
import { type ChangeEvent, type MouseEvent, useRef, useState } from "react"
import { LinuxQqHistoryPanel } from "./LinuxQqHistoryPanel"
import { LinuxQqLogsDialog } from "./LinuxQqLogsDialog"
import { LinuxQqSettingsDialog } from "./LinuxQqSettingsDialog"
import { LinuxQqVncPane } from "./LinuxQqVncPane"
import {
  useInspectLinuxQqOcr,
  useLinuxQqAction,
  useRunLinuxQqInput,
  useSendLinuxQqClipboard,
  useSuggestLinuxQqAiReply,
} from "./queries"

const SHORTCUTS: Array<{
  key: LinuxQqShortcutKey
  label: string
  icon?: "search" | "paste" | "enter" | "backspace"
}> = [
  { key: "search", label: "搜索 Ctrl+F", icon: "search" },
  { key: "paste", label: "粘贴 Ctrl+V", icon: "paste" },
  { key: "enter", label: "回车", icon: "enter" },
  { key: "escape", label: "Esc" },
  { key: "select_all", label: "全选" },
  { key: "backspace", label: "退格", icon: "backspace" },
]

export const LinuxQqInstancePanel = ({
  instance,
  compact = false,
}: {
  instance: LinuxQqInstance
  compact?: boolean
}) => {
  const running = instance.state === "running"
  const [viewMode, setViewMode] = useState<"vnc" | "screen">("vnc")
  const [screenNonce, setScreenNonce] = useState(() => Date.now())
  const [ocrResult, setOcrResult] = useState<LinuxQqOcrResponse | null>(null)
  const [aiHistoryContext, setAiHistoryContext] = useState("")
  const [draft, setDraft] = useState("")
  const [aiCandidates, setAiCandidates] = useState<string[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [logsOpen, setLogsOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const actionMutation = useLinuxQqAction()
  const ocrMutation = useInspectLinuxQqOcr(instance.name)
  const clipMutation = useSendLinuxQqClipboard(instance.name)
  const inputMutation = useRunLinuxQqInput(instance.name)
  const aiMutation = useSuggestLinuxQqAiReply(instance.name)

  const parseGeometry = (): { width: number; height: number } => {
    const [w, h] = instance.geometry.split("x").map((v) => Number(v))
    return {
      width: Number.isFinite(w) && w > 0 ? w : 1024,
      height: Number.isFinite(h) && h > 0 ? h : 768,
    }
  }

  const refreshScreen = () => setScreenNonce(Date.now())

  const handleScreenshotClick = async (
    event: MouseEvent<HTMLButtonElement>
  ) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const { width, height } = parseGeometry()
    const x = Math.round(((event.clientX - rect.left) / rect.width) * width)
    const y = Math.round(((event.clientY - rect.top) / rect.height) * height)
    await inputMutation.mutateAsync({
      action: "click",
      x,
      y,
      button: 1,
      double: false,
    })
    setTimeout(refreshScreen, 250)
  }

  const handleOcr = async () => {
    const result = await ocrMutation.mutateAsync()
    setOcrResult(result)
    refreshScreen()
  }

  const handleSendText = async (mode: "copy" | "paste" | "send") => {
    const text = draft
    if (!text.trim()) return
    await clipMutation.mutateAsync({ kind: "text", text, mode })
    if (mode === "send") setDraft("")
    if (viewMode === "screen") setTimeout(refreshScreen, 300)
  }

  const handleImagePick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void clipMutation.mutateAsync({
          kind: "image",
          imageBase64: reader.result,
          mode: "paste",
        })
      }
    }
    reader.readAsDataURL(file)
  }

  const handleAiSuggest = async () => {
    const ocrContext =
      aiHistoryContext.trim() ||
      ocrResult?.items.map((item) => item.text).join("\n") ||
      ""
    const res = await aiMutation.mutateAsync({
      prompt: draft.trim(),
      ocrContext,
    })
    setAiCandidates(res.candidates)
  }

  const title = instance.displayName || instance.name
  const shortMachineId = instance.machineId
    ? instance.machineId.slice(0, 8)
    : null

  return (
    <Card className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 py-0">
      <CardHeader className="gap-2 border-b px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate">{title}</span>
            {instance.displayName ? (
              <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">
                {instance.name}
              </span>
            ) : null}
          </CardTitle>
          <Badge variant={running ? "default" : "secondary"}>
            {running ? "运行中" : instance.state}
          </Badge>
          {ocrResult ? (
            <Badge
              variant={ocrResult.stage === "login" ? "outline" : "secondary"}
            >
              {ocrResult.stageLabel}
            </Badge>
          ) : null}
          {instance.memoryUsage ? (
            <span className="font-mono text-xs text-muted-foreground">
              {instance.memoryUsage.split("/")[0]?.trim()}
            </span>
          ) : null}
          {instance.cpuPercent ? (
            <span className="font-mono text-xs text-muted-foreground">
              CPU {instance.cpuPercent}
            </span>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {running ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={actionMutation.isPending}
                  onClick={() =>
                    void actionMutation.mutateAsync({
                      name: instance.name,
                      action: "restart",
                    })
                  }
                >
                  <RotateCcw className="size-3.5" />
                  {!compact ? "重启" : null}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={actionMutation.isPending}
                  onClick={() =>
                    void actionMutation.mutateAsync({
                      name: instance.name,
                      action: "stop",
                    })
                  }
                >
                  <Square className="size-3.5" />
                  {!compact ? "停止" : null}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={actionMutation.isPending}
                onClick={() =>
                  void actionMutation.mutateAsync({
                    name: instance.name,
                    action: "start",
                  })
                }
              >
                <Play className="size-3.5" />
                启动
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label="容器日志"
              onClick={() => setLogsOpen(true)}
            >
              <Terminal className="size-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="实例设置"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="size-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="删除实例"
              onClick={() => setRemoveOpen(true)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>分辨率 {instance.geometry}</span>
          {instance.memoryLimit ? (
            <span>限额 {instance.memoryLimit}</span>
          ) : null}
          {shortMachineId ? <span>ID {shortMachineId}</span> : null}
          <span>
            {instance.proxyUrl ? `代理 ${instance.proxyUrl}` : "直连出口"}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              size="sm"
              variant={viewMode === "vnc" ? "default" : "outline"}
              onClick={() => setViewMode("vnc")}
            >
              <Monitor className="size-3.5" />
              实时画面
            </Button>
            <Button
              size="sm"
              variant={viewMode === "screen" ? "default" : "outline"}
              onClick={() => {
                setViewMode("screen")
                refreshScreen()
              }}
            >
              <Eye className="size-3.5" />
              截图预览
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        {viewMode === "vnc" ? (
          <LinuxQqVncPane
            name={instance.name}
            running={running}
            vncPort={instance.vncPort}
            autoConnect={!compact}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>点击截图任意位置可转发左键点击</span>
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                disabled={!running}
                onClick={refreshScreen}
              >
                <RefreshCw className="size-3.5" />
                刷新截图
              </Button>
            </div>
            <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto rounded-md border bg-subtle/40 p-2">
              {running ? (
                <button
                  type="button"
                  className="max-w-full cursor-crosshair overflow-hidden rounded border bg-black"
                  onClick={(e) => void handleScreenshotClick(e)}
                >
                  <img
                    src={buildLinuxQqScreenUrl(instance.name, screenNonce)}
                    alt={`${title} 屏幕截图`}
                    className="block max-h-[60dvh] w-auto max-w-full object-contain"
                  />
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  容器未运行
                </span>
              )}
            </div>
          </div>
        )}

        {/* 快捷操作 + OCR 识图 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {SHORTCUTS.map((item) => (
            <Button
              key={item.key}
              size="sm"
              variant="outline"
              disabled={!running || inputMutation.isPending}
              onClick={() =>
                void inputMutation
                  .mutateAsync({ action: "key", key: item.key })
                  .then(() => {
                    if (viewMode === "screen") setTimeout(refreshScreen, 250)
                  })
              }
            >
              {item.icon === "search" ? <Search className="size-3.5" /> : null}
              {item.icon === "paste" ? (
                <ClipboardPaste className="size-3.5" />
              ) : null}
              {item.icon === "enter" ? (
                <CornerDownLeft className="size-3.5" />
              ) : null}
              {item.icon === "backspace" ? (
                <Delete className="size-3.5" />
              ) : null}
              {item.label}
            </Button>
          ))}
          <Button
            size="sm"
            variant="outline"
            disabled={!running || inputMutation.isPending}
            onClick={() =>
              void inputMutation
                .mutateAsync({ action: "scroll", direction: "up", steps: 4 })
                .then(() => {
                  if (viewMode === "screen") setTimeout(refreshScreen, 250)
                })
            }
          >
            <ArrowUp className="size-3.5" />
            上滚
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!running || inputMutation.isPending}
            onClick={() =>
              void inputMutation
                .mutateAsync({ action: "scroll", direction: "down", steps: 4 })
                .then(() => {
                  if (viewMode === "screen") setTimeout(refreshScreen, 250)
                })
            }
          >
            <ArrowDown className="size-3.5" />
            下滚
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="ml-auto"
            disabled={!running || ocrMutation.isPending}
            onClick={() => void handleOcr()}
          >
            {ocrMutation.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ScanText className="size-3.5" />
            )}
            OCR 识图
          </Button>
        </div>

        {/* OCR 识别结果（点击任意条目即可点击画面对应坐标） */}
        {ocrResult ? (
          <Alert>
            <AlertTitle className="flex flex-wrap items-center gap-2 text-xs">
              <span>
                识别状态：{ocrResult.stageLabel}（{ocrResult.items.length} 条，
                {ocrResult.durationMs}ms · {ocrResult.engine}）
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={() => setOcrResult(null)}
              >
                收起
              </Button>
            </AlertTitle>
            <AlertDescription className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
              {ocrResult.items.length === 0 ? (
                <span className="text-xs text-muted-foreground">
                  未识别到文字
                </span>
              ) : (
                ocrResult.items.slice(0, 60).map((item) => (
                  <button
                    key={`${item.bounds.left}-${item.bounds.top}-${item.bounds.right}-${item.text}`}
                    type="button"
                    className="rounded border bg-background px-2 py-0.5 text-left text-xs hover:bg-accent"
                    title={`点击坐标 (${item.bounds.cx}, ${item.bounds.cy})`}
                    onClick={() =>
                      void inputMutation
                        .mutateAsync({
                          action: "click",
                          x: item.bounds.cx,
                          y: item.bounds.cy,
                          button: 1,
                          double: false,
                        })
                        .then(() => {
                          if (viewMode === "screen") {
                            setTimeout(refreshScreen, 250)
                          }
                        })
                    }
                  >
                    {item.text}
                  </button>
                ))
              )}
            </AlertDescription>
          </Alert>
        ) : null}

        {/* AT-SPI 会话切换 + 全量滚动/增量消息归档 */}
        <LinuxQqHistoryPanel
          name={instance.name}
          running={running}
          onUseAiContext={(context) => setAiHistoryContext(context)}
        />

        {/* 剪贴板文本/图片发送器 + AI 候选回复 */}
        <div className="flex flex-col gap-2 rounded-md border p-2.5">
          {aiHistoryContext ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline">已附带归档聊天上下文</Badge>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={() => setAiHistoryContext("")}
              >
                清除
              </Button>
            </div>
          ) : null}
          <Textarea
            rows={2}
            value={draft}
            placeholder="输入中文消息（通过 X11 剪贴板写入容器，零注入）..."
            onChange={(e) => setDraft(e.target.value)}
          />
          {aiCandidates.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {aiCandidates.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  className="rounded border bg-subtle/50 px-2.5 py-1.5 text-left text-xs hover:bg-accent"
                  onClick={() => setDraft(candidate)}
                >
                  {candidate}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImagePick}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!running || clipMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="size-3.5" />
              粘贴图片
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={aiMutation.isPending}
              onClick={() => void handleAiSuggest()}
            >
              {aiMutation.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              AI 候选
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={!running || !draft.trim() || clipMutation.isPending}
                onClick={() => void handleSendText("copy")}
              >
                <ClipboardCopy className="size-3.5" />
                仅复制
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!running || !draft.trim() || clipMutation.isPending}
                onClick={() => void handleSendText("paste")}
              >
                <ClipboardPaste className="size-3.5" />
                粘贴
              </Button>
              <Button
                size="sm"
                disabled={!running || !draft.trim() || clipMutation.isPending}
                onClick={() => void handleSendText("send")}
              >
                <Send className="size-3.5" />
                粘贴并发送
              </Button>
            </div>
          </div>
        </div>
      </CardContent>

      <LinuxQqSettingsDialog
        instance={instance}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
      <LinuxQqLogsDialog
        name={instance.name}
        open={logsOpen}
        onOpenChange={setLogsOpen}
      />

      <AlertDialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除容器 {instance.name}？</AlertDialogTitle>
            <AlertDialogDescription>
              将强制停止并删除 Docker 容器 {instance.name}。
              账号持久化数据目录（
              {instance.instanceDir || "~/linux-qq/instances/..."}
              ）会保留，方便后续重建恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setRemoveOpen(false)
                void actionMutation.mutateAsync({
                  name: instance.name,
                  action: "remove",
                })
              }}
            >
              确认删除容器
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
