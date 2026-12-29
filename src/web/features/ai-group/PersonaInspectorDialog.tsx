import { Badge } from "@freewind-ui/primitives/badge"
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
import type { AiGroupMood, AiGroupPersonaState } from "@shared/api-contract"
import { AtSign, BookOpen, Loader2, Save, Sparkles } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useAiGroupPersonaBrainQuery,
  useRefreshAiGroupPersonaBrain,
  useTriggerAiGroupRound,
  useUpdateAiGroupPersona,
  useUpdateAiGroupPersonaBrain,
} from "./queries"

const MOODS: readonly AiGroupMood[] = [
  "开心",
  "正常",
  "摸鱼",
  "犯困",
  "忙碌",
  "烦躁",
]

type PersonaInspectorDialogProps = {
  persona: AiGroupPersonaState | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onMention: (persona: AiGroupPersonaState) => void
}

export const PersonaInspectorDialog = ({
  persona,
  open,
  onOpenChange,
  onMention,
}: PersonaInspectorDialogProps) => {
  const [newLearned, setNewLearned] = useState("")
  const [newFaded, setNewFaded] = useState("")
  const [newAlias, setNewAlias] = useState("")
  const [dailyCapEdit, setDailyCapEdit] = useState<string | null>(null)
  const [brainDraft, setBrainDraft] = useState<{
    personaId: string
    content: string
  } | null>(null)
  const updatePersona = useUpdateAiGroupPersona()
  const triggerRound = useTriggerAiGroupRound()
  const brainQuery = useAiGroupPersonaBrainQuery(persona?.id ?? null, open)
  const updateBrain = useUpdateAiGroupPersonaBrain()
  const refreshBrain = useRefreshAiGroupPersonaBrain()

  if (!persona) return null

  const currentBrainContent =
    brainDraft?.personaId === persona.id
      ? brainDraft.content
      : (brainQuery.data?.content ?? "")
  const isBrainDirty =
    brainDraft?.personaId === persona.id &&
    brainDraft.content !== (brainQuery.data?.content ?? "")

  const update = (
    patch: Parameters<typeof updatePersona.mutate>[0]["input"]
  ) => {
    updatePersona.mutate(
      { personaId: persona.id, input: patch },
      {
        onError: (err) =>
          toast.error(err instanceof Error ? err.message : "更新失败"),
      }
    )
  }

  const addLearned = () => {
    const val = newLearned.trim()
    if (!val) return
    update({ learned: [val, ...persona.learned.filter((x) => x !== val)] })
    setNewLearned("")
  }

  const addFaded = () => {
    const val = newFaded.trim()
    if (!val) return
    update({ faded: [val, ...persona.faded.filter((x) => x !== val)] })
    setNewFaded("")
  }

  const addSourceName = () => {
    const val = newAlias.trim()
    if (!val) return
    update({
      sourceNames: [val, ...persona.sourceNames.filter((x) => x !== val)],
    })
    setNewAlias("")
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              style={{ backgroundColor: persona.avatarColor }}
              className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold text-white"
            >
              {persona.shortName}
            </span>
            <span>{persona.name}</span>
            <Badge variant="secondary">{persona.badge}</Badge>
          </DialogTitle>
          <DialogDescription>
            {persona.gender} · {persona.age} 岁 · {persona.city} ·{" "}
            {persona.occupation} — {persona.tagline}
            （线下信息仅作内部设定，不熟时默认注意保护隐私）
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5">
            <div>
              <div className="text-xs font-medium">允许在群里发言</div>
              <div className="text-[11px] text-muted-foreground">
                活跃峰值：{persona.peakHours}｜当前：{persona.activityLabel}
              </div>
            </div>
            <Switch
              checked={persona.enabled}
              onCheckedChange={(checked) => update({ enabled: checked })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 rounded-md border p-2.5">
            <div className="space-y-1">
              <Label className="text-xs">
                熟悉度（{persona.familiarity}/100）
              </Label>
              <div className="text-[11px] text-muted-foreground">
                {persona.familiarity < 25
                  ? "陌生：礼貌克制有距离"
                  : persona.familiarity < 60
                    ? "眼熟：偶尔搭茬顺手帮"
                    : "熟人：可以轻松互怼"}
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={persona.familiarity}
                onChange={(e) =>
                  update({ familiarity: Number(e.target.value) })
                }
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="persona-daily-cap" className="text-xs">
                今日上限（已发 {persona.todayCount}）
              </Label>
              <Input
                id="persona-daily-cap"
                type="number"
                min={0}
                max={1000}
                value={dailyCapEdit ?? String(persona.dailyCap)}
                onChange={(e) => setDailyCapEdit(e.target.value)}
                onBlur={() => {
                  const raw = (dailyCapEdit ?? String(persona.dailyCap)).trim()
                  setDailyCapEdit(null)
                  const val = Number(raw)
                  if (Number.isInteger(val) && val >= 0 && val <= 1000) {
                    if (val !== persona.dailyCap) update({ dailyCap: val })
                  } else {
                    toast.error("单人上限请输入 0–1000 之间的整数")
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    ;(e.currentTarget as HTMLInputElement).blur()
                  }
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">当前心情</Label>
            <div className="flex flex-wrap gap-1.5">
              {MOODS.map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={persona.mood === m ? "default" : "outline"}
                  onClick={() => update({ mood: m })}
                >
                  {m}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border p-2.5">
            <Label className="text-xs">
              原始群友映射（后续按此同步真实聊天更新）
            </Label>
            <div className="flex flex-wrap gap-1">
              {persona.sourceAccounts.map((acc) => (
                <Badge
                  key={`${acc.platform}:${acc.accountId}`}
                  variant="outline"
                  className="font-mono text-[10px]"
                >
                  {acc.platform.toUpperCase()}: {acc.accountId}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {persona.sourceNames.map((nm) => (
                <Badge key={nm} variant="secondary">
                  {nm}
                </Badge>
              ))}
            </div>
            <div className="flex gap-1.5 pt-1">
              <Input
                value={newAlias}
                onChange={(e) => setNewAlias(e.target.value)}
                placeholder="对方改名了？补充一个曾用名…"
                onKeyDown={(e) => {
                  if (e.key === "Enter") addSourceName()
                }}
              />
              <Button size="sm" variant="outline" onClick={addSourceName}>
                添加
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">特长（能提供信息与帮助）</Label>
            <div className="flex flex-wrap gap-1">
              {persona.strengths.map((item) => (
                <Badge key={item} variant="secondary">
                  {item}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">爱好（感兴趣、愿意参与）</Label>
            <div className="flex flex-wrap gap-1">
              {persona.hobbies.map((item) => (
                <Badge key={item} variant="outline">
                  {item}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">稳定擅长（known）</Label>
            <div className="flex flex-wrap gap-1">
              {persona.known.map((item) => (
                <Badge key={item} variant="secondary">
                  {item}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">固有盲区（blind_spot）</Label>
            <div className="flex flex-wrap gap-1">
              {persona.blindSpots.map((item) => (
                <Badge key={item} variant="outline">
                  {item}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">
              后来学会（learned，聊天会自动累积）
            </Label>
            <div className="flex flex-wrap gap-1">
              {persona.learned.length === 0 ? (
                <span className="text-xs text-muted-foreground">暂无</span>
              ) : (
                persona.learned.map((item) => (
                  <Badge key={item} variant="default">
                    {item}
                  </Badge>
                ))
              )}
            </div>
            <div className="flex gap-1.5">
              <Input
                value={newLearned}
                onChange={(e) => setNewLearned(e.target.value)}
                placeholder="手动教 TA 一条新知识…"
                onKeyDown={(e) => {
                  if (e.key === "Enter") addLearned()
                }}
              />
              <Button size="sm" variant="outline" onClick={addLearned}>
                添加
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">久置遗忘（faded）</Label>
            <div className="flex flex-wrap gap-1">
              {persona.faded.length === 0 ? (
                <span className="text-xs text-muted-foreground">暂无</span>
              ) : (
                persona.faded.map((item) => (
                  <Badge key={item} variant="outline" className="opacity-75">
                    {item}
                  </Badge>
                ))
              )}
            </div>
            <div className="flex gap-1.5">
              <Input
                value={newFaded}
                onChange={(e) => setNewFaded(e.target.value)}
                placeholder="标记一条 TA 忘了的事…"
                onKeyDown={(e) => {
                  if (e.key === "Enter") addFaded()
                }}
              />
              <Button size="sm" variant="outline" onClick={addFaded}>
                添加
              </Button>
            </div>
          </div>

          <div className="space-y-1.5 rounded-md border p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="flex items-center gap-1 text-xs">
                <BookOpen className="h-3.5 w-3.5" />
                独立知识库与记忆（
                {brainQuery.data?.fileName ?? `${persona.id}.md`}）
              </Label>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={refreshBrain.isPending || brainQuery.isLoading}
                  onClick={() => {
                    refreshBrain.mutate(persona.id, {
                      onSuccess: (res) => {
                        setBrainDraft(null)
                        toast.success(
                          res.addedCount > 0
                            ? `${persona.name} 沉淀了 ${res.addedCount} 条新内容`
                            : "本次搜集没有新增内容"
                        )
                      },
                      onError: (err) =>
                        toast.error(
                          err instanceof Error ? err.message : "搜集沉淀失败"
                        ),
                    })
                  }}
                >
                  {refreshBrain.isPending ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1 h-3.5 w-3.5" />
                  )}
                  让 TA 搜集沉淀一次
                </Button>
                <Button
                  size="sm"
                  disabled={!isBrainDirty || updateBrain.isPending}
                  onClick={() => {
                    updateBrain.mutate(
                      {
                        personaId: persona.id,
                        input: { content: currentBrainContent },
                      },
                      {
                        onSuccess: () => {
                          setBrainDraft(null)
                          toast.success("知识库与记忆文件已保存")
                        },
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "保存失败"
                          ),
                      }
                    )
                  }}
                >
                  {updateBrain.isPending ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="mr-1 h-3.5 w-3.5" />
                  )}
                  保存
                </Button>
              </div>
            </div>
            <div className="text-[11px] text-muted-foreground">
              存放实用
              URL/检测工具、个人知识积累、群友兴趣记忆及群氛围/话题观察；仅作为
              TA 的底层知识静默注入。
            </div>
            {brainQuery.isLoading ? (
              <div className="flex items-center gap-1.5 py-6 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在读取知识库文件…
              </div>
            ) : (
              <Textarea
                value={currentBrainContent}
                onChange={(e) =>
                  setBrainDraft({
                    personaId: persona.id,
                    content: e.target.value,
                  })
                }
                rows={12}
                className="font-mono text-xs leading-relaxed"
                placeholder="加载中…"
              />
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                onMention(persona)
                onOpenChange(false)
              }}
            >
              <AtSign className="mr-1 h-3.5 w-3.5" />
              在群里 @TA
            </Button>
            <Button
              size="sm"
              onClick={() => {
                triggerRound.mutate(
                  { personaId: persona.id },
                  {
                    onSuccess: (res) => {
                      toast.success(res.message)
                      onOpenChange(false)
                    },
                    onError: (err) =>
                      toast.error(
                        err instanceof Error ? err.message : "叫醒失败"
                      ),
                  }
                )
              }}
            >
              <Sparkles className="mr-1 h-3.5 w-3.5" />让 TA 冒个泡
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
