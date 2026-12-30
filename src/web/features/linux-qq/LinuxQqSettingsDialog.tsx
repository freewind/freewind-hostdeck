import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Field, FieldGroup, FieldLabel } from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { LinuxQqInstance } from "@shared/api-contract"
import { AI_ASSISTANT_THINKING_LEVELS } from "@shared/api-contract/schemas/ai-assistant"
import { useState } from "react"
import {
  useLinuxQqModels,
  useLinuxQqPersonas,
  useUpdateLinuxQqMeta,
} from "./queries"

export const LinuxQqSettingsDialog = ({
  instance,
  open,
  onOpenChange,
}: {
  instance: LinuxQqInstance
  open: boolean
  onOpenChange: (open: boolean) => void
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      {open ? (
        <LinuxQqSettingsForm
          key={`${instance.name}-${instance.displayName ?? ""}-${instance.aiPersonaId}-${instance.aiProviderId}-${instance.aiModelId}`}
          instance={instance}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)

const LinuxQqSettingsForm = ({
  instance,
  onClose,
}: {
  instance: LinuxQqInstance
  onClose: () => void
}) => {
  const saveMutation = useUpdateLinuxQqMeta(instance.name)
  const personasQuery = useLinuxQqPersonas(true)
  const modelsQuery = useLinuxQqModels(true)

  const [displayName, setDisplayName] = useState(instance.displayName ?? "")
  const [aiPersonaId, setAiPersonaId] = useState(instance.aiPersonaId)
  const [aiProviderId, setAiProviderId] = useState(instance.aiProviderId)
  const [aiModelId, setAiModelId] = useState(instance.aiModelId)
  const [aiThinkingLevel, setAiThinkingLevel] = useState(
    instance.aiThinkingLevel
  )
  const [notes, setNotes] = useState(instance.notes)

  const providers = modelsQuery.data?.providers ?? []
  const selectedProvider = providers.find((p) => p.id === aiProviderId)
  const models = selectedProvider?.provider.models ?? []
  const personas = personasQuery.data?.personas ?? []

  const handleSave = async () => {
    await saveMutation.mutateAsync({
      displayName: displayName.trim(),
      aiPersonaId: aiPersonaId === "__none__" ? "" : aiPersonaId,
      aiProviderId: aiProviderId === "__none__" ? "" : aiProviderId,
      aiModelId: aiModelId === "__none__" ? "" : aiModelId,
      aiThinkingLevel: aiThinkingLevel === "__default__" ? "" : aiThinkingLevel,
      notes: notes.trim(),
    })
    onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>实例设置 · {instance.name}</DialogTitle>
        <DialogDescription>
          配置显示名、备注与 AI 候选回复关联角色。AI
          仅草拟候选文本，不会自动发送到 QQ。
        </DialogDescription>
      </DialogHeader>

      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="lqq-meta-display">显示名</FieldLabel>
          <Input
            id="lqq-meta-display"
            value={displayName}
            placeholder="例如 常用小号"
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field>
            <FieldLabel>关联角色</FieldLabel>
            <Select
              value={aiPersonaId || "__none__"}
              onValueChange={(v) => setAiPersonaId(v ?? "__none__")}
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">不关联</SelectItem>
                {personas.map((persona) => (
                  <SelectItem key={persona.id} value={persona.id}>
                    {persona.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>模型供应商</FieldLabel>
            <Select
              value={aiProviderId || "__none__"}
              onValueChange={(v) => {
                const next = v ?? "__none__"
                setAiProviderId(next)
                setAiModelId("")
              }}
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">未选择</SelectItem>
                {providers.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.provider.name || entry.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>模型</FieldLabel>
            <Select
              value={aiModelId || "__none__"}
              onValueChange={(v) => setAiModelId(v ?? "__none__")}
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">未选择</SelectItem>
                {models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name || m.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Field>
          <FieldLabel>Thinking 等级</FieldLabel>
          <Select
            value={aiThinkingLevel || "__default__"}
            onValueChange={(v) => setAiThinkingLevel(v ?? "__default__")}
          >
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">默认</SelectItem>
              {AI_ASSISTANT_THINKING_LEVELS.map((level) => (
                <SelectItem key={level} value={level}>
                  {level}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel htmlFor="lqq-meta-notes">补充提示词 / 备注</FieldLabel>
          <Textarea
            id="lqq-meta-notes"
            rows={3}
            value={notes}
            placeholder="例如：语气放松简短，或记录该账号用途"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </FieldGroup>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button
          disabled={saveMutation.isPending}
          onClick={() => void handleSave()}
        >
          {saveMutation.isPending ? "保存中..." : "保存"}
        </Button>
      </DialogFooter>
    </>
  )
}
