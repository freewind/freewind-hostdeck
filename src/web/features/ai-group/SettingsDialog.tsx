import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@freewind-ui/primitives/alert-dialog"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Switch } from "@freewind-ui/primitives/switch"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  AiGroupConsensusItem,
  AiGroupModelOption,
  AiGroupSettings,
} from "@shared/api-contract"
import { Sparkles, Trash2, X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useAddAiGroupConsensus,
  useClearAiGroupMessages,
  useDeleteAiGroupConsensus,
  useSummarizeAiGroupConsensus,
  useUpdateAiGroupSettings,
} from "./queries"

const SCENE_PRESET_PRIVATE = `当前是「我和 AI 群友的私人交流群」。我知道你们是 AI，不用演陌生冷漠，但也保持真人口语、短句、不写小作文。多分享各自擅长领域里新鲜、随机、有点惊喜感的信息，减少无意义的客套。`

const SCENE_PRESET_WARMUP = `当前是「新开的 QQ 群冷启动暖场」。群里大多是陌生潜水新人，大家不熟不敢先开口。目标是在不同时间段轻快聊几句，展示乐观友好、乐于助人、有知识也有生活感的活人氛围，偶尔带一点新鲜信息。初期优先只跟群主或熟人轻聊，对不熟的外人克制少插话，言多必失。`

type SettingsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: AiGroupSettings
  resolvedModel: AiGroupModelOption | null
  models: AiGroupModelOption[]
  consensus: AiGroupConsensusItem[]
}

export const SettingsDialog = ({
  open,
  onOpenChange,
  settings,
  resolvedModel,
  models,
  consensus,
}: SettingsDialogProps) => {
  const updateSettings = useUpdateAiGroupSettings()
  const clearMessages = useClearAiGroupMessages()
  const addConsensusMutation = useAddAiGroupConsensus()
  const deleteConsensusMutation = useDeleteAiGroupConsensus()
  const summarizeConsensusMutation = useSummarizeAiGroupConsensus()
  const [newConsensus, setNewConsensus] = useState("")
  const [sceneEdit, setSceneEdit] = useState<string | null>(null)
  const sceneDraft = sceneEdit ?? settings.scenePrompt
  const [dailyCapEdit, setDailyCapEdit] = useState<string | null>(null)
  const dailyCapDraft = dailyCapEdit ?? String(settings.dailyGroupCap)
  const [intervalEdit, setIntervalEdit] = useState<string | null>(null)
  const intervalDraft = intervalEdit ?? String(settings.autoChatIntervalSec)

  const commitDailyCap = () => {
    const raw = dailyCapDraft.trim()
    setDailyCapEdit(null)
    const val = Number(raw)
    if (!Number.isInteger(val) || val < 5 || val > 5000) {
      toast.error("整群日限请输入 5–5000 之间的整数")
      return
    }
    if (val !== settings.dailyGroupCap) save({ dailyGroupCap: val })
  }

  const commitInterval = () => {
    const raw = intervalDraft.trim()
    setIntervalEdit(null)
    const val = Number(raw)
    if (!Number.isInteger(val) || val < 30 || val > 1800) {
      toast.error("间隔秒数请输入 30–1800 之间的整数")
      return
    }
    if (val !== settings.autoChatIntervalSec) save({ autoChatIntervalSec: val })
  }

  const currentValue =
    settings.providerId && settings.modelId
      ? `${settings.providerId}::${settings.modelId}`
      : ""

  const save = (patch: Parameters<typeof updateSettings.mutate>[0]) => {
    updateSettings.mutate(patch, {
      onError: (err) =>
        toast.error(err instanceof Error ? err.message : "保存设置失败"),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>AI 群聊设置</DialogTitle>
          <DialogDescription>
            控制群聊使用的模型、作息上下线门控和自动闲聊节奏。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ai-group-model" className="text-xs">
              对话模型（自动读取 Pi `models.json`）
            </Label>
            <select
              id="ai-group-model"
              value={currentValue}
              onChange={(e) => {
                const raw = e.target.value
                if (!raw) {
                  save({ providerId: null, modelId: null })
                  return
                }
                const [providerId, ...rest] = raw.split("::")
                save({
                  providerId: providerId || null,
                  modelId: rest.join("::") || null,
                })
              }}
              className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
            >
              <option value="">
                自动推荐
                {resolvedModel ? `（当前：${resolvedModel.label}）` : ""}
              </option>
              {models.map((m) => (
                <option
                  key={`${m.providerId}::${m.modelId}`}
                  value={`${m.providerId}::${m.modelId}`}
                >
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-md border p-2.5">
            <div>
              <div className="text-xs font-medium">按真实作息上下线</div>
              <div className="text-[11px] text-muted-foreground">
                关闭后即使凌晨也允许全员在线测试对话
              </div>
            </div>
            <Switch
              checked={settings.useScheduleGate}
              onCheckedChange={(checked) => save({ useScheduleGate: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-md border p-2.5">
            <div>
              <div className="text-xs font-medium">显示内心 OS / 潜水原因</div>
              <div className="text-[11px] text-muted-foreground">
                方便调试每个角色为什么接话或决定潜水
              </div>
            </div>
            <Switch
              checked={settings.showThoughts}
              onCheckedChange={(checked) => save({ showThoughts: checked })}
            />
          </div>

          <div className="space-y-1.5 rounded-md border p-2.5">
            <div className="text-xs font-medium">新群暖场与存在感策略</div>
            <div className="text-[11px] text-muted-foreground">
              暖场模式下，真人聊起来 AI 自动退居二线少插话；言多必失
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                variant={
                  settings.groupMode === "warmup" ? "default" : "outline"
                }
                onClick={() => save({ groupMode: "warmup" })}
              >
                暖场退让
              </Button>
              <Button
                size="sm"
                variant={
                  settings.groupMode === "normal" ? "default" : "outline"
                }
                onClick={() => save({ groupMode: "normal" })}
              >
                普通自由聊
              </Button>
              <div className="ml-auto flex items-center gap-1.5">
                <Label htmlFor="daily-group-cap" className="shrink-0 text-xs">
                  整群日限
                </Label>
                <Input
                  id="daily-group-cap"
                  type="number"
                  min={5}
                  max={5000}
                  value={dailyCapDraft}
                  onChange={(e) => setDailyCapEdit(e.target.value)}
                  onBlur={commitDailyCap}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitDailyCap()
                  }}
                  className="w-24"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <Label htmlFor="ai-group-scene-prompt" className="text-xs">
                补充提示词（当前群专属规则）
              </Label>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-[11px]"
                  onClick={() => setSceneEdit(SCENE_PRESET_PRIVATE)}
                >
                  私人交流群
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-[11px]"
                  onClick={() => setSceneEdit(SCENE_PRESET_WARMUP)}
                >
                  新群暖场托
                </Button>
              </div>
            </div>
            <Textarea
              id="ai-group-scene-prompt"
              value={sceneDraft}
              onChange={(e) => setSceneEdit(e.target.value)}
              rows={3}
              placeholder="角色本身不写死场景；在这里补充这个群的目标、允许谁跟谁聊、几时放开权限…"
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="outline"
                disabled={sceneDraft === settings.scenePrompt}
                onClick={() => {
                  save({ scenePrompt: sceneDraft })
                  setSceneEdit(null)
                  toast.success("补充提示词已保存")
                }}
              >
                保存提示词
              </Button>
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div>
                <div className="text-xs font-medium">
                  群内隐性共识（底层常识，{consensus.length} 条）
                </div>
                <div className="text-[11px] text-muted-foreground">
                  作为底层知识静默注入，不强调不显摆，防止说出反常识的话
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                disabled={summarizeConsensusMutation.isPending}
                onClick={() =>
                  summarizeConsensusMutation.mutate(undefined, {
                    onSuccess: (res) =>
                      toast.success(
                        res.added.length > 0
                          ? `新增 ${res.added.length} 条共识（共 ${res.total} 条）`
                          : "暂无需要新增的共识"
                      ),
                    onError: (err) =>
                      toast.error(
                        err instanceof Error ? err.message : "总结失败"
                      ),
                  })
                }
              >
                <Sparkles className="mr-1 h-3 w-3" />
                {summarizeConsensusMutation.isPending
                  ? "总结中…"
                  : "从历史总结"}
              </Button>
            </div>
            {consensus.length > 0 ? (
              <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
                {consensus.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 rounded bg-muted/60 px-2 py-1 text-xs"
                  >
                    <span className="leading-relaxed">{item.text}</span>
                    <button
                      type="button"
                      aria-label="删除共识"
                      className="mt-0.5 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => deleteConsensusMutation.mutate(item.id)}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="pt-1 text-[11px] text-muted-foreground">
                暂无条目，可点右上「从历史总结」自动提炼或手动添加。
              </div>
            )}
            <div className="flex gap-1.5 pt-1">
              <Input
                value={newConsensus}
                onChange={(e) => setNewConsensus(e.target.value)}
                placeholder="手动补一条群内常识/行情共识…"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newConsensus.trim()) {
                    addConsensusMutation.mutate(
                      { text: newConsensus.trim() },
                      {
                        onSuccess: () => setNewConsensus(""),
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "添加失败"
                          ),
                      }
                    )
                  }
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={
                  addConsensusMutation.isPending || !newConsensus.trim()
                }
                onClick={() =>
                  addConsensusMutation.mutate(
                    { text: newConsensus.trim() },
                    {
                      onSuccess: () => setNewConsensus(""),
                      onError: (err) =>
                        toast.error(
                          err instanceof Error ? err.message : "添加失败"
                        ),
                    }
                  )
                }
              >
                添加
              </Button>
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border p-2.5">
            <div className="text-xs font-medium">回复与打字节奏</div>
            <div className="text-[11px] text-muted-foreground">
              真实模式按字数和专注度慢回（14–32s 起步、句间
              7–28s）；试玩加速仅缩短等待
            </div>
            <div className="flex gap-2 pt-1">
              <Button
                size="sm"
                variant={
                  settings.paceMode === "realistic" ? "default" : "outline"
                }
                onClick={() => save({ paceMode: "realistic" })}
              >
                真实慢节奏
              </Button>
              <Button
                size="sm"
                variant={settings.paceMode === "fast" ? "default" : "outline"}
                onClick={() => save({ paceMode: "fast" })}
              >
                试玩加速
              </Button>
            </div>
          </div>

          <div className="space-y-2 rounded-md border p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium">自动闲聊（后台轮询）</div>
                <div className="text-[11px] text-muted-foreground">
                  开启后群友会定时评估要不要冒泡，默认克制留白
                </div>
              </div>
              <Switch
                checked={settings.autoChatEnabled}
                onCheckedChange={(checked) =>
                  save({ autoChatEnabled: checked })
                }
              />
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="auto-interval" className="shrink-0 text-xs">
                间隔秒数
              </Label>
              <Input
                id="auto-interval"
                type="number"
                min={30}
                max={1800}
                value={intervalDraft}
                onChange={(e) => setIntervalEdit(e.target.value)}
                onBlur={commitInterval}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitInterval()
                }}
                className="w-24"
              />
            </div>
          </div>

          <div className="flex justify-between pt-2">
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button variant="destructive" size="sm">
                    <Trash2 className="mr-1 h-3.5 w-3.5" />
                    清空群聊记录
                  </Button>
                }
              />
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>确定清空群聊记录？</AlertDialogTitle>
                  <AlertDialogDescription>
                    会删除当前所有消息并重置发言计数，梗图库和角色知识设置会保留。
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>取消</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() =>
                      clearMessages.mutate(undefined, {
                        onSuccess: () => {
                          toast.success("已清空群聊记录")
                          onOpenChange(false)
                        },
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "清空失败"
                          ),
                      })
                    }
                  >
                    确认清空
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              完成
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
