import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Separator } from "@freewind-ui/primitives/separator"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  GroupStageLine,
  GroupStageLineStatus,
  GroupStagePacing,
  GroupStageSceneDetail,
  GroupStageSlot,
} from "@shared/api-contract"
import { buildHostFeatureHref } from "@shared/hosts"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Clock,
  ExternalLink,
  Hand,
  Loader2,
  Monitor,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  Send,
  SkipForward,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  useAddGroupStageLine,
  useCompileGroupStageScript,
  useDeleteGroupStageLine,
  useGroupStagePiModels,
  useGroupStageRunControls,
  useReorderGroupStageLines,
  useRunGroupStageSingleLine,
  useUpdateGroupStageLine,
  useUpdateGroupStageScene,
} from "./group-stage-queries"

const PACING_LABEL: Record<GroupStagePacing, string> = {
  slow: "慢热 (15-45s)",
  normal: "自然 (6-20s)",
  fast: "热络 (3-10s)",
}

const LINE_STATUS_META: Record<
  GroupStageLineStatus,
  {
    label: string
    variant: "default" | "secondary" | "outline" | "destructive"
  }
> = {
  pending: { label: "待发", variant: "outline" },
  waiting: { label: "等待中", variant: "secondary" },
  sending: { label: "发送中", variant: "default" },
  sent: { label: "已发送", variant: "default" },
  skipped: { label: "已跳过", variant: "outline" },
  failed: { label: "失败", variant: "destructive" },
  unknown: { label: "结果未知", variant: "destructive" },
}

const getSlotLabel = (slot: GroupStageSlot): string =>
  slot.kind === "android"
    ? slot.displayName
    : slot.displayName || slot.instanceName

const formatLogTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString("zh-CN", { hour12: false })

type ScriptTab = "material" | "timeline" | "logs"

export type GroupStageBoundPersona =
  | { status: "unsupported" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "none" }
  | { status: "missing"; personaId: string }
  | { status: "bound"; personaId: string; name: string; badge: string }

const getSlotManageHref = (slot: GroupStageSlot): string | null => {
  if (slot.kind === "linux-qq") {
    return buildHostFeatureHref("linux-qq", slot.hostId)
  }
  if (slot.kind === "napcat") {
    return buildHostFeatureHref("napcat", slot.hostId)
  }
  return null
}

type GroupStageScriptPanelProps = {
  detail: GroupStageSceneDetail
  boundPersonaBySlotId: ReadonlyMap<string, GroupStageBoundPersona>
  className?: string
  onSlotsChange: (nextSlots: GroupStageSlot[]) => void
}

export const GroupStageScriptPanel = ({
  detail,
  boundPersonaBySlotId,
  className = "",
  onSlotsChange,
}: GroupStageScriptPanelProps) => {
  const { scene, lines, run } = detail
  const sceneId = scene.id

  const [tab, setTab] = useState<ScriptTab>(
    lines.length > 0 ? "timeline" : "material"
  )
  const [dryRun, setDryRun] = useState(true)
  const [editingLineId, setEditingLineId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState("")
  const [targetGroupIdDraft, setTargetGroupIdDraft] = useState(
    scene.targetGroupId
  )
  const [targetGroupNameDraft, setTargetGroupNameDraft] = useState(
    scene.targetGroupName
  )
  const [styleNotesDraft, setStyleNotesDraft] = useState(scene.styleNotes)
  const [rawMaterialDraft, setRawMaterialDraft] = useState(scene.rawMaterial)
  const [targetTurnsDraft, setTargetTurnsDraft] = useState(
    String(scene.targetTurns)
  )

  const piModelsQuery = useGroupStagePiModels(true)

  const updateScene = useUpdateGroupStageScene(sceneId)
  const compileMutation = useCompileGroupStageScript(sceneId)
  const addLineMutation = useAddGroupStageLine(sceneId)
  const updateLineMutation = useUpdateGroupStageLine(sceneId)
  const deleteLineMutation = useDeleteGroupStageLine(sceneId)
  const reorderMutation = useReorderGroupStageLines(sceneId)
  const runSingleMutation = useRunGroupStageSingleLine(sceneId)
  const runControls = useGroupStageRunControls(sceneId)

  const isRunning = run.status === "running"
  const isPaused = run.status === "paused"

  // 倒计时每秒刷新一次，仅在运行且存在 nextSendAt 时启用。
  const nowQuery = useQuery({
    queryKey: ["group-stage", "clock", sceneId],
    queryFn: () => Date.now(),
    initialData: () => Date.now(),
    refetchInterval: isRunning && run.nextSendAt ? 500 : false,
    staleTime: 0,
  })
  const remainSec =
    isRunning && run.nextSendAt
      ? Math.max(0, Math.ceil((run.nextSendAt - nowQuery.data) / 1000))
      : null

  const modelOptions = useMemo(() => {
    const opts: {
      value: string
      label: string
      providerId: string
      modelId: string
    }[] = []
    for (const entry of piModelsQuery.data?.providers ?? []) {
      const providerLabel = entry.provider.name || entry.id
      for (const model of entry.provider.models) {
        opts.push({
          value: `${entry.id}::${model.id}`,
          label: `${providerLabel} / ${model.name || model.id}`,
          providerId: entry.id,
          modelId: model.id,
        })
      }
    }
    return opts
  }, [piModelsQuery.data?.providers])

  const selectedModelKey =
    scene.providerId && scene.modelId
      ? `${scene.providerId}::${scene.modelId}`
      : ""

  const sentCount = lines.filter((line) => line.status === "sent").length
  const activeLine = lines.find((line) => line.id === run.activeLineId) ?? null

  const updateSlotField = (
    slotId: string,
    patch: Partial<Pick<GroupStageSlot, "roleHint" | "targetIdOverride">>
  ) => {
    const nextSlots = scene.slots.map((slot) =>
      slot.id === slotId ? { ...slot, ...patch } : slot
    )
    onSlotsChange(nextSlots)
  }

  const handleCompile = async (mode: "replace" | "append") => {
    const parsedTurns = Number(targetTurnsDraft)
    const targetTurns =
      Number.isFinite(parsedTurns) && parsedTurns >= 2 && parsedTurns <= 30
        ? Math.round(parsedTurns)
        : scene.targetTurns
    const result = await compileMutation.mutateAsync({
      mode,
      rawMaterial: rawMaterialDraft,
      styleNotes: styleNotesDraft,
      pacing: scene.pacing,
      targetTurns,
      providerId: scene.providerId,
      modelId: scene.modelId,
      thinkingLevel: scene.thinkingLevel,
      slots: scene.slots,
    })
    if (result.lines.length > 0) setTab("timeline")
  }

  const moveLine = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= lines.length) return
    const nextIds = lines.map((line) => line.id)
    const [moved] = nextIds.splice(index, 1)
    nextIds.splice(target, 0, moved)
    reorderMutation.mutate(nextIds)
  }

  const startEditLine = (line: GroupStageLine) => {
    setEditingLineId(line.id)
    setEditingText(line.text)
  }

  const saveEditLine = (line: GroupStageLine) => {
    const trimmed = editingText.trim()
    if (!trimmed) return
    updateLineMutation.mutate({ lineId: line.id, body: { text: trimmed } })
    setEditingLineId(null)
  }

  const handleAddBlankLine = () => {
    const firstSlot = scene.slots[0]
    if (!firstSlot) return
    addLineMutation.mutate({
      slotId: firstSlot.id,
      text: "新台词（点击编辑）",
      delaySec: 8,
      trigger: "after_prev",
      note: "",
    })
  }

  return (
    <Card
      size="sm"
      className={`flex min-h-[480px] min-w-0 flex-col overflow-hidden md:h-full md:min-h-0 ${className}`}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Wand2 className="size-4 shrink-0" />
          <span className="truncate text-sm font-semibold">剧本编排台</span>
          <Badge variant="outline">
            {sentCount}/{lines.length}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Label htmlFor={`gs-dryrun-${sceneId}`} className="text-xs">
            预演
          </Label>
          <Switch
            id={`gs-dryrun-${sceneId}`}
            checked={dryRun}
            disabled={isRunning}
            onCheckedChange={setDryRun}
          />
        </div>
      </div>
      <Separator />

      {/* 播放控制条 */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b bg-muted/20 px-3 py-2">
        {isRunning ? (
          <Button
            size="sm"
            variant="outline"
            disabled={runControls.pause.isPending}
            onClick={() => runControls.pause.mutate()}
          >
            <Pause />
            暂停
          </Button>
        ) : isPaused ? (
          <Button
            size="sm"
            disabled={runControls.resume.isPending}
            onClick={() => runControls.resume.mutate()}
          >
            <Play />
            继续
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={lines.length === 0 || runControls.start.isPending}
            onClick={() => {
              runControls.start.mutate(dryRun)
              setTab("timeline")
            }}
          >
            <Play />
            {dryRun ? "开始预演" : "开始运行"}
          </Button>
        )}

        {isRunning || isPaused ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={runControls.stop.isPending}
            onClick={() => runControls.stop.mutate()}
          >
            <Square />
            停止
          </Button>
        ) : null}

        <Button
          size="sm"
          variant="outline"
          disabled={
            isRunning || lines.length === 0 || runControls.reset.isPending
          }
          onClick={() => runControls.reset.mutate()}
        >
          <RotateCcw />
          重置
        </Button>

        {remainSec !== null && activeLine ? (
          <Badge variant="secondary" className="ml-auto max-w-full truncate">
            <Clock className="size-3 shrink-0" />
            <span className="truncate">
              {remainSec}s 后 · {activeLine.speakerLabel}
            </span>
          </Badge>
        ) : isPaused && activeLine?.trigger === "manual" ? (
          <Badge variant="secondary" className="ml-auto max-w-full truncate">
            <Hand className="size-3 shrink-0" />
            <span className="truncate">待放行 · {activeLine.speakerLabel}</span>
          </Badge>
        ) : run.status === "completed" ? (
          <Badge variant="default" className="ml-auto">
            已完成
          </Badge>
        ) : run.status === "failed" ? (
          <Badge variant="destructive" className="ml-auto">
            已中断
          </Badge>
        ) : null}
      </div>

      {run.error ? (
        <div className="shrink-0 px-3 pt-2">
          <Alert variant="destructive">
            <AlertTitle className="text-xs">执行异常</AlertTitle>
            <AlertDescription className="text-xs break-words">
              {run.error}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as ScriptTab)}
          className="flex min-h-0 flex-1 flex-col gap-2.5"
        >
          <TabsList className="w-full shrink-0">
            <TabsTrigger value="material" className="flex-1">
              素材与演员
            </TabsTrigger>
            <TabsTrigger value="timeline" className="flex-1">
              剧本 ({lines.length})
            </TabsTrigger>
            <TabsTrigger value="logs" className="flex-1">
              <ScrollText className="size-3.5" />
              日志 ({run.logs.length})
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: 素材与演员 */}
          <TabsContent
            value="material"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor={`gs-gid-${sceneId}`} className="text-xs">
                  NapCat 目标群号
                </Label>
                <Input
                  id={`gs-gid-${sceneId}`}
                  size="sm"
                  value={targetGroupIdDraft}
                  placeholder="如 123456789"
                  onChange={(e) => setTargetGroupIdDraft(e.target.value)}
                  onBlur={() => {
                    if (targetGroupIdDraft !== scene.targetGroupId) {
                      updateScene.mutate({ targetGroupId: targetGroupIdDraft })
                    }
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`gs-gname-${sceneId}`} className="text-xs">
                  目标群名称（参考）
                </Label>
                <Input
                  id={`gs-gname-${sceneId}`}
                  size="sm"
                  value={targetGroupNameDraft}
                  placeholder="如 AI 交流冷启动群"
                  onChange={(e) => setTargetGroupNameDraft(e.target.value)}
                  onBlur={() => {
                    if (targetGroupNameDraft !== scene.targetGroupName) {
                      updateScene.mutate({
                        targetGroupName: targetGroupNameDraft,
                      })
                    }
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">
                  参演账号与角色 ({scene.slots.length})
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  在右侧分栏顶部「添加端」增减
                </span>
              </div>
              {scene.slots.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-3 text-xs text-muted-foreground">
                  尚未选择参演账号，请先添加 QQ 机器人或真机 Android 设备。
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {scene.slots.map((slot) => {
                    const bound = boundPersonaBySlotId.get(slot.id) ?? {
                      status:
                        slot.kind === "android"
                          ? ("unsupported" as const)
                          : ("loading" as const),
                    }
                    const manageHref = getSlotManageHref(slot)
                    const label = getSlotLabel(slot)
                    return (
                      <div
                        key={slot.id}
                        className="flex flex-col gap-1.5 rounded-md border bg-muted/20 p-2"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-medium">
                          {slot.kind === "napcat" ? (
                            <Bot className="size-3.5 shrink-0" />
                          ) : slot.kind === "linux-qq" ? (
                            <Monitor className="size-3.5 shrink-0" />
                          ) : (
                            <Smartphone className="size-3.5 shrink-0" />
                          )}
                          <span className="truncate">{label}</span>
                          <Badge
                            variant="outline"
                            className="ml-auto shrink-0 text-[10px]"
                          >
                            {slot.hostLabel}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {bound.status === "bound" ? (
                            <Badge
                              variant="secondary"
                              className="max-w-full truncate"
                            >
                              <Sparkles className="size-3 shrink-0" />
                              <span className="truncate">
                                {bound.badge
                                  ? `${bound.name} · ${bound.badge}`
                                  : bound.name}
                              </span>
                            </Badge>
                          ) : bound.status === "loading" ? (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Loader2 className="size-3 animate-spin" />
                              读取角色中…
                            </span>
                          ) : bound.status === "error" ? (
                            <span
                              className="truncate text-destructive"
                              title={bound.message}
                            >
                              角色读取失败
                            </span>
                          ) : bound.status === "missing" ? (
                            <Badge
                              variant="outline"
                              className="text-destructive"
                            >
                              未找到角色 {bound.personaId}
                            </Badge>
                          ) : bound.status === "unsupported" ? (
                            <span className="text-muted-foreground">
                              真机端不绑定 AI 角色
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              未绑定角色
                            </span>
                          )}
                          {manageHref ? (
                            <a
                              href={manageHref}
                              className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-primary hover:underline"
                            >
                              <span>
                                {bound.status === "bound" ? "去调整" : "去绑定"}
                              </span>
                              <ExternalLink className="size-3 shrink-0" />
                            </a>
                          ) : null}
                        </div>
                        <Input
                          size="sm"
                          value={slot.roleHint}
                          placeholder="定位（如 开场抛话题/捧哏）"
                          onChange={(e) =>
                            updateSlotField(slot.id, {
                              roleHint: e.target.value,
                            })
                          }
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor={`gs-model-${sceneId}`} className="text-xs">
                编剧 Pi 模型
              </Label>
              <select
                id={`gs-model-${sceneId}`}
                className="h-8 rounded-md border bg-background px-2 text-xs"
                value={selectedModelKey}
                onChange={(e) => {
                  const val = e.target.value
                  const sep = val.indexOf("::")
                  updateScene.mutate(
                    sep > 0
                      ? {
                          providerId: val.slice(0, sep),
                          modelId: val.slice(sep + 2),
                        }
                      : { providerId: "", modelId: "" }
                  )
                }}
              >
                <option value="">请选择用于生成剧本的 Pi 模型…</option>
                {modelOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor={`gs-pacing-${sceneId}`} className="text-xs">
                  发言节奏
                </Label>
                <select
                  id={`gs-pacing-${sceneId}`}
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                  value={scene.pacing}
                  onChange={(e) =>
                    updateScene.mutate({
                      pacing: e.target.value as GroupStagePacing,
                    })
                  }
                >
                  {(Object.keys(PACING_LABEL) as GroupStagePacing[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {PACING_LABEL[key]}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`gs-turns-${sceneId}`} className="text-xs">
                  目标句数
                </Label>
                <Input
                  id={`gs-turns-${sceneId}`}
                  size="sm"
                  type="number"
                  min={2}
                  max={30}
                  value={targetTurnsDraft}
                  onChange={(e) => setTargetTurnsDraft(e.target.value)}
                  onBlur={() => {
                    const n = Number(targetTurnsDraft)
                    if (Number.isFinite(n) && n >= 2 && n <= 30) {
                      updateScene.mutate({ targetTurns: Math.round(n) })
                    } else {
                      setTargetTurnsDraft(String(scene.targetTurns))
                    }
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor={`gs-style-${sceneId}`} className="text-xs">
                氛围与编排要求
              </Label>
              <Input
                id={`gs-style-${sceneId}`}
                size="sm"
                value={styleNotesDraft}
                placeholder="如：自然冷启动聊今天的新工具，别像广告，结尾抛个问题"
                onChange={(e) => setStyleNotesDraft(e.target.value)}
                onBlur={() => {
                  if (styleNotesDraft !== scene.styleNotes) {
                    updateScene.mutate({ styleNotes: styleNotesDraft })
                  }
                }}
              />
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor={`gs-mat-${sceneId}`} className="text-xs">
                参考素材（直接粘贴别的群记录或零散想法）
              </Label>
              <Textarea
                id={`gs-mat-${sceneId}`}
                rows={6}
                value={rawMaterialDraft}
                placeholder="可以贴多段、多话题、杂乱内容，AI 会自动提炼并分配给不同账号轮流互动…"
                onChange={(e) => setRawMaterialDraft(e.target.value)}
                onBlur={() => {
                  if (rawMaterialDraft !== scene.rawMaterial) {
                    updateScene.mutate({ rawMaterial: rawMaterialDraft })
                  }
                }}
              />
            </div>

            <div className="flex shrink-0 flex-wrap gap-2 pb-1">
              <Button
                size="sm"
                className="flex-1"
                disabled={
                  compileMutation.isPending ||
                  isRunning ||
                  scene.slots.length === 0 ||
                  !selectedModelKey
                }
                onClick={() => void handleCompile("replace")}
              >
                {compileMutation.isPending ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Sparkles />
                )}
                AI 生成剧本
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  compileMutation.isPending ||
                  isRunning ||
                  scene.slots.length === 0 ||
                  !selectedModelKey
                }
                onClick={() => void handleCompile("append")}
              >
                续写下一段
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              提示：真机 Android 端发送时会写入该手机当前已打开的 QQ 聊天窗口。
            </p>
          </TabsContent>

          {/* Tab 2: 剧本时间线 */}
          <TabsContent
            value="timeline"
            className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden"
          >
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
              {lines.length === 0 ? (
                <p className="rounded-md border border-dashed py-8 text-center text-xs text-muted-foreground">
                  还没有台词，切到「素材与演员」用 AI 生成，或点击下方手动添加。
                </p>
              ) : (
                lines.map((line, index) => {
                  const statusMeta = LINE_STATUS_META[line.status]
                  const isActive = run.activeLineId === line.id
                  const isEditing = editingLineId === line.id
                  return (
                    <div
                      key={line.id}
                      className={`flex flex-col gap-1.5 rounded-md border p-2 transition-colors ${
                        isActive ? "border-primary bg-primary/5" : "bg-card"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-muted-foreground">
                          #{index + 1}
                        </span>
                        <select
                          aria-label={`第 ${index + 1} 句发言人`}
                          className="h-6 max-w-[140px] rounded border bg-background px-1.5 text-[11px]"
                          value={line.slotId}
                          disabled={isRunning}
                          onChange={(e) =>
                            updateLineMutation.mutate({
                              lineId: line.id,
                              body: { slotId: e.target.value },
                            })
                          }
                        >
                          {scene.slots.map((slot) => (
                            <option key={slot.id} value={slot.id}>
                              {getSlotLabel(slot)}
                            </option>
                          ))}
                          {!scene.slots.some((s) => s.id === line.slotId) ? (
                            <option value={line.slotId}>
                              {line.speakerLabel}
                            </option>
                          ) : null}
                        </select>
                        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Clock className="size-3" />
                          <input
                            aria-label={`第 ${index + 1} 句等待秒数`}
                            type="number"
                            min={0}
                            max={600}
                            disabled={isRunning}
                            value={line.delaySec}
                            onChange={(e) => {
                              const n = Number(e.target.value)
                              if (Number.isFinite(n) && n >= 0 && n <= 600) {
                                updateLineMutation.mutate({
                                  lineId: line.id,
                                  body: { delaySec: Math.round(n) },
                                })
                              }
                            }}
                            className="h-6 w-12 rounded border bg-background px-1 text-center font-mono text-[11px]"
                          />
                          <span>s</span>
                        </div>
                        <button
                          type="button"
                          disabled={isRunning}
                          className={`rounded border px-1.5 py-0.5 text-[10px] ${
                            line.trigger === "manual"
                              ? "border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "text-muted-foreground hover:bg-muted"
                          }`}
                          onClick={() =>
                            updateLineMutation.mutate({
                              lineId: line.id,
                              body: {
                                trigger:
                                  line.trigger === "manual"
                                    ? "after_prev"
                                    : "manual",
                              },
                            })
                          }
                        >
                          {line.trigger === "manual" ? "手动放行" : "自动接上"}
                        </button>
                        <Badge
                          variant={statusMeta.variant}
                          className="ml-auto shrink-0 text-[10px]"
                        >
                          {statusMeta.label}
                        </Badge>
                      </div>

                      {isEditing ? (
                        <div className="flex flex-col gap-1.5">
                          <Textarea
                            rows={2}
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                          />
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingLineId(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => saveEditLine(line)}
                            >
                              保存
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => startEditLine(line)}
                          className="w-full rounded px-1 py-0.5 text-left text-xs leading-relaxed break-words whitespace-pre-wrap hover:bg-muted/60"
                        >
                          {line.text}
                        </button>
                      )}

                      {line.note ? (
                        <p className="text-[10px] text-muted-foreground">
                          备注：{line.note}
                        </p>
                      ) : null}
                      {line.error ? (
                        <p className="text-[11px] break-words text-destructive">
                          {line.error}
                        </p>
                      ) : null}

                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`上移第 ${index + 1} 句`}
                          disabled={isRunning || index === 0}
                          onClick={() => moveLine(index, -1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`下移第 ${index + 1} 句`}
                          disabled={isRunning || index === lines.length - 1}
                          onClick={() => moveLine(index, 1)}
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`跳过第 ${index + 1} 句`}
                          disabled={isRunning}
                          onClick={() =>
                            updateLineMutation.mutate({
                              lineId: line.id,
                              body: {
                                status:
                                  line.status === "skipped"
                                    ? "pending"
                                    : "skipped",
                              },
                            })
                          }
                        >
                          <SkipForward />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isRunning || runSingleMutation.isPending}
                          onClick={() =>
                            runSingleMutation.mutate({
                              lineId: line.id,
                              dryRun,
                            })
                          }
                        >
                          <Send />
                          {dryRun ? "试发" : "发这句"}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`删除第 ${index + 1} 句`}
                          disabled={isRunning}
                          onClick={() => deleteLineMutation.mutate(line.id)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={isRunning || scene.slots.length === 0}
              onClick={handleAddBlankLine}
            >
              <Plus />
              添加一条台词
            </Button>
          </TabsContent>

          {/* Tab 3: 运行日志 */}
          <TabsContent
            value="logs"
            className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-md border bg-muted/20 p-2"
          >
            {run.logs.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                暂无运行日志，启动预演或发送台词后在此实时显示。
              </p>
            ) : (
              run.logs
                .slice()
                .reverse()
                .map((log) => (
                  <div
                    key={log.id}
                    className={`rounded border px-2 py-1.5 text-xs ${
                      log.level === "error"
                        ? "border-destructive/40 bg-destructive/5 text-destructive"
                        : log.level === "warn"
                          ? "border-amber-500/40 bg-amber-500/5"
                          : "bg-background"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="font-mono">{formatLogTime(log.ts)}</span>
                      {log.speakerLabel ? (
                        <Badge
                          variant="outline"
                          className="px-1 py-0 text-[10px]"
                        >
                          {log.speakerLabel}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 break-words">{log.message}</p>
                  </div>
                ))
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
