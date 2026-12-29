import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Separator } from "@freewind-ui/primitives/separator"
import { Switch } from "@freewind-ui/primitives/switch"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  AiPersona,
  AiPersonaCreate,
  AiPersonaMood,
  AiPersonaOrigin,
  AiPersonaSourceAccount,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useCreateAiPersona, useUpdateAiPersona } from "./queries"

const MOODS: readonly AiPersonaMood[] = [
  "开心",
  "正常",
  "摸鱼",
  "犯困",
  "忙碌",
  "烦躁",
]

const ORIGINS: readonly { value: AiPersonaOrigin; label: string }[] = [
  { value: "both", label: "通用" },
  { value: "wx", label: "微信" },
  { value: "qq", label: "QQ" },
]

const COLOR_PRESETS = [
  "#ef4444",
  "#f59e0b",
  "#f97316",
  "#84cc16",
  "#10b981",
  "#14b8a6",
  "#0ea5e9",
  "#6366f1",
  "#8b5cf6",
  "#ec4899",
]

const splitList = (raw: string): string[] =>
  raw
    .split(/[\n,，、]+/)
    .map((item) => item.trim())
    .filter(Boolean)

const splitLines = (raw: string): string[] =>
  raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)

const formatSourceAccounts = (
  accounts: readonly AiPersonaSourceAccount[]
): string =>
  accounts.map((acc) => `${acc.platform}:${acc.accountId}`).join("\n")

const parseSourceAccounts = (raw: string): AiPersonaSourceAccount[] => {
  const result: AiPersonaSourceAccount[] = []
  for (const line of splitLines(raw)) {
    const match = /^(wx|qq)\s*[:：]\s*(.+)$/i.exec(line)
    if (!match) continue
    const platform = match[1]?.toLowerCase() === "qq" ? "qq" : "wx"
    const accountId = match[2]?.trim() ?? ""
    if (accountId) result.push({ platform, accountId })
  }
  return result
}

type PersonaFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  persona: AiPersona | null
}

type FormState = {
  id: string
  name: string
  shortName: string
  avatarColor: string
  badge: string
  origin: AiPersonaOrigin
  tagline: string
  gender: string
  age: string
  city: string
  occupation: string
  privacyStyle: string
  stylePrompt: string
  antiBaitHint: string
  inlineFaceHint: string
  known: string
  blindSpots: string
  strengths: string
  hobbies: string
  catchphrases: string
  keywords: string
  examples: string
  sourceNames: string
  sourceAccounts: string
  peakHours: string
  medianLen: string
  burstProb: string
  quoteProb: string
  stickerProb: string
  useInlineFaces: boolean
  allowPeriod: boolean
  defaultMood: AiPersonaMood
}

const buildInitialForm = (persona: AiPersona | null): FormState => ({
  id: persona?.id ?? "",
  name: persona?.name ?? "",
  shortName: persona?.shortName ?? "",
  avatarColor: persona?.avatarColor ?? "#3b82f6",
  badge: persona?.badge ?? "",
  origin: persona?.origin ?? "both",
  tagline: persona?.tagline ?? "",
  gender: persona?.gender ?? "男",
  age: String(persona?.age ?? 26),
  city: persona?.city ?? "",
  occupation: persona?.occupation ?? "",
  privacyStyle: persona?.privacyStyle ?? "",
  stylePrompt: persona?.stylePrompt ?? "",
  antiBaitHint: persona?.antiBaitHint ?? "",
  inlineFaceHint: persona?.inlineFaceHint ?? "",
  known: persona?.known.join("\n") ?? "",
  blindSpots: persona?.blindSpots.join("\n") ?? "",
  strengths: persona?.strengths.join("\n") ?? "",
  hobbies: persona?.hobbies.join("\n") ?? "",
  catchphrases: persona?.catchphrases.join("\n") ?? "",
  keywords: persona?.keywords.join("、") ?? "",
  examples: persona?.examples.join("\n") ?? "",
  sourceNames: persona?.sourceNames.join("\n") ?? "",
  sourceAccounts: persona ? formatSourceAccounts(persona.sourceAccounts) : "",
  peakHours: persona?.peakHours ?? "09:00–22:00",
  medianLen: String(persona?.medianLen ?? 10),
  burstProb: String(persona?.burstProb ?? 0.5),
  quoteProb: String(persona?.quoteProb ?? 0.1),
  stickerProb: String(persona?.stickerProb ?? 0.1),
  useInlineFaces: persona?.useInlineFaces ?? true,
  allowPeriod: persona?.allowPeriod ?? false,
  defaultMood: persona?.defaultMood ?? "正常",
})

export const PersonaFormDialog = ({
  open,
  onOpenChange,
  persona,
}: PersonaFormDialogProps) => {
  const isEditing = persona !== null
  const [form, setForm] = useState<FormState>(() => buildInitialForm(persona))
  const [formError, setFormError] = useState<string | null>(null)
  const createMutation = useCreateAiPersona()
  const updateMutation = useUpdateAiPersona()
  const isPending = createMutation.isPending || updateMutation.isPending

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleSubmit = async () => {
    const name = form.name.trim()
    const stylePrompt = form.stylePrompt.trim()
    if (!name) {
      setFormError("请输入角色名称")
      return
    }
    if (!stylePrompt) {
      setFormError("请输入人设提示词")
      return
    }
    const age = Number(form.age)
    const medianLen = Number(form.medianLen)
    const burstProb = Number(form.burstProb)
    const quoteProb = Number(form.quoteProb)
    const stickerProb = Number(form.stickerProb)
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      setFormError("年龄需为 1–120 之间的整数")
      return
    }
    if (!Number.isInteger(medianLen) || medianLen < 1 || medianLen > 500) {
      setFormError("典型句长需为 1–500 之间的整数")
      return
    }
    for (const [label, value] of [
      ["连发倾向", burstProb],
      ["引用倾向", quoteProb],
      ["梗图倾向", stickerProb],
    ] as const) {
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        setFormError(`${label}需在 0 到 1 之间`)
        return
      }
    }

    const basePayload = {
      name,
      shortName: form.shortName.trim() || undefined,
      avatarColor: form.avatarColor.trim() || "#3b82f6",
      badge: form.badge.trim(),
      origin: form.origin,
      tagline: form.tagline.trim(),
      gender: form.gender.trim() || "男",
      age,
      city: form.city.trim(),
      occupation: form.occupation.trim(),
      privacyStyle: form.privacyStyle.trim(),
      stylePrompt,
      antiBaitHint: form.antiBaitHint.trim(),
      inlineFaceHint: form.inlineFaceHint.trim(),
      known: splitList(form.known),
      blindSpots: splitList(form.blindSpots),
      strengths: splitList(form.strengths),
      hobbies: splitList(form.hobbies),
      catchphrases: splitList(form.catchphrases),
      keywords: splitList(form.keywords),
      examples: splitLines(form.examples),
      sourceNames: splitList(form.sourceNames),
      sourceAccounts: parseSourceAccounts(form.sourceAccounts),
      peakHours: form.peakHours.trim(),
      medianLen,
      burstProb,
      quoteProb,
      stickerProb,
      useInlineFaces: form.useInlineFaces,
      allowPeriod: form.allowPeriod,
      defaultMood: form.defaultMood,
    }

    setFormError(null)
    try {
      if (isEditing) {
        await updateMutation.mutateAsync({
          personaId: persona.id,
          input: basePayload,
        })
        toast.success(`已更新角色「${name}」`)
      } else {
        const id = form.id.trim()
        const createPayload: AiPersonaCreate = id
          ? { ...basePayload, id }
          : basePayload
        await createMutation.mutateAsync(createPayload)
        toast.success(`已创建角色「${name}」`)
      }
      onOpenChange(false)
    } catch (error) {
      setFormError(describeError(error))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? `编辑角色 · ${persona.name}` : "新建 AI 角色"}
          </DialogTitle>
          <DialogDescription>
            保存后会在 AI 群聊、AI 助手对话和 QQ 机器人中同步生效（群聊运行态与
            各实例补充提示词各自独立）。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          {formError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="persona-name">角色名称 *</Label>
              <Input
                id="persona-name"
                value={form.name}
                placeholder="例如：阿明"
                onChange={(e) => setField("name", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-id">
                角色 ID{isEditing ? "（不可修改）" : "（留空自动生成）"}
              </Label>
              <Input
                id="persona-id"
                className="font-mono"
                disabled={isEditing}
                value={form.id}
                placeholder="例如：zilv"
                onChange={(e) => setField("id", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-short-name">头像短字</Label>
              <Input
                id="persona-short-name"
                value={form.shortName}
                maxLength={4}
                placeholder="默认取名称首字"
                onChange={(e) => setField("shortName", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-badge">身份标签</Label>
              <Input
                id="persona-badge"
                value={form.badge}
                placeholder="例如：运维 / 群主 / 助手"
                onChange={(e) => setField("badge", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="persona-color">头像颜色</Label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`选择颜色 ${color}`}
                  style={{ backgroundColor: color }}
                  className={`h-6 w-6 rounded-full border-2 transition-transform ${
                    form.avatarColor.toLowerCase() === color
                      ? "scale-110 border-foreground"
                      : "border-transparent"
                  }`}
                  onClick={() => setField("avatarColor", color)}
                />
              ))}
              <Input
                id="persona-color"
                className="w-28 font-mono"
                value={form.avatarColor}
                onChange={(e) => setField("avatarColor", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="persona-tagline">一句话简介</Label>
            <Input
              id="persona-tagline"
              value={form.tagline}
              placeholder="概括这个角色的性格、特长与说话特点"
              onChange={(e) => setField("tagline", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="persona-style-prompt">人设提示词（核心）*</Label>
            <Textarea
              id="persona-style-prompt"
              rows={4}
              value={form.stylePrompt}
              placeholder="描述角色是谁、性格如何、说话节奏和边界习惯…"
              onChange={(e) => setField("stylePrompt", e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="persona-gender">性别</Label>
              <Input
                id="persona-gender"
                value={form.gender}
                onChange={(e) => setField("gender", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-age">年龄</Label>
              <Input
                id="persona-age"
                type="number"
                min={1}
                max={120}
                value={form.age}
                onChange={(e) => setField("age", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-city">城市</Label>
              <Input
                id="persona-city"
                value={form.city}
                onChange={(e) => setField("city", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-occupation">职业</Label>
              <Input
                id="persona-occupation"
                value={form.occupation}
                onChange={(e) => setField("occupation", e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>来源平台</Label>
              <div className="flex flex-wrap gap-1.5">
                {ORIGINS.map((opt) => (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={form.origin === opt.value ? "default" : "outline"}
                    onClick={() => setField("origin", opt.value)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>默认心情</Label>
              <div className="flex flex-wrap gap-1.5">
                {MOODS.map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={form.defaultMood === m ? "default" : "outline"}
                    onClick={() => setField("defaultMood", m)}
                  >
                    {m}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <Separator />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="persona-strengths">特长（换行或逗号分隔）</Label>
              <Textarea
                id="persona-strengths"
                rows={3}
                value={form.strengths}
                onChange={(e) => setField("strengths", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-hobbies">爱好（换行或逗号分隔）</Label>
              <Textarea
                id="persona-hobbies"
                rows={3}
                value={form.hobbies}
                onChange={(e) => setField("hobbies", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-known">稳定擅长（known）</Label>
              <Textarea
                id="persona-known"
                rows={3}
                value={form.known}
                onChange={(e) => setField("known", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-blindspots">固有盲区（blindSpots）</Label>
              <Textarea
                id="persona-blindspots"
                rows={3}
                value={form.blindSpots}
                onChange={(e) => setField("blindSpots", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-catchphrases">常用口头禅</Label>
              <Textarea
                id="persona-catchphrases"
                rows={2}
                value={form.catchphrases}
                onChange={(e) => setField("catchphrases", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-keywords">触发关键词</Label>
              <Textarea
                id="persona-keywords"
                rows={2}
                value={form.keywords}
                onChange={(e) => setField("keywords", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="persona-examples">说话样例（每行一条）</Label>
            <Textarea
              id="persona-examples"
              rows={3}
              value={form.examples}
              onChange={(e) => setField("examples", e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="persona-privacy">隐私习惯</Label>
              <Input
                id="persona-privacy"
                value={form.privacyStyle}
                onChange={(e) => setField("privacyStyle", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-antibait">反钓鱼/挡话风格</Label>
              <Input
                id="persona-antibait"
                value={form.antiBaitHint}
                onChange={(e) => setField("antiBaitHint", e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="persona-face-hint">表情习惯说明</Label>
              <Input
                id="persona-face-hint"
                value={form.inlineFaceHint}
                onChange={(e) => setField("inlineFaceHint", e.target.value)}
              />
            </div>
          </div>

          <Separator />

          <div className="grid gap-3 sm:grid-cols-5">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="persona-peak-hours">活跃峰值时段</Label>
              <Input
                id="persona-peak-hours"
                value={form.peakHours}
                onChange={(e) => setField("peakHours", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-median-len">典型句长</Label>
              <Input
                id="persona-median-len"
                type="number"
                min={1}
                max={500}
                value={form.medianLen}
                onChange={(e) => setField("medianLen", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-burst">连发倾向</Label>
              <Input
                id="persona-burst"
                type="number"
                step="0.05"
                min={0}
                max={1}
                value={form.burstProb}
                onChange={(e) => setField("burstProb", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-sticker">梗图倾向</Label>
              <Input
                id="persona-sticker"
                type="number"
                step="0.05"
                min={0}
                max={1}
                value={form.stickerProb}
                onChange={(e) => setField("stickerProb", e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <Label htmlFor="persona-inline-faces">使用句内小表情</Label>
              <Switch
                id="persona-inline-faces"
                checked={form.useInlineFaces}
                onCheckedChange={(checked) =>
                  setField("useInlineFaces", checked)
                }
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <Label htmlFor="persona-allow-period">允许句末句号</Label>
              <Switch
                id="persona-allow-period"
                checked={form.allowPeriod}
                onCheckedChange={(checked) => setField("allowPeriod", checked)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="persona-source-names">
                真实曾用名（换行或逗号分隔）
              </Label>
              <Textarea
                id="persona-source-names"
                rows={2}
                value={form.sourceNames}
                onChange={(e) => setField("sourceNames", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona-source-accounts">
                平台账号映射（每行 wx:id 或 qq:uin）
              </Label>
              <Textarea
                id="persona-source-accounts"
                rows={2}
                className="font-mono text-xs"
                value={form.sourceAccounts}
                placeholder={"wx:wxid_xxx\nqq:123456"}
                onChange={(e) => setField("sourceAccounts", e.target.value)}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button disabled={isPending} onClick={() => void handleSubmit()}>
            {isPending ? <Loader2 className="animate-spin" /> : null}
            {isEditing ? "保存修改" : "创建角色"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
