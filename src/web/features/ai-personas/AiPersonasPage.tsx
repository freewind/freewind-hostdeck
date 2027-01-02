import { PageHeader } from "@freewind-ui/components/page-header"
import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { AiPersona } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { AlertCircle, Pencil, Plus, Search, Trash2 } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { PersonaFormDialog } from "./PersonaFormDialog"
import { useAiPersonasQuery, useDeleteAiPersona } from "./queries"

const ORIGIN_LABEL: Record<AiPersona["origin"], string> = {
  wx: "微信",
  qq: "QQ",
  both: "通用",
}

const SKELETON_KEYS = ["a", "b", "c", "d", "e", "f"] as const

export const AiPersonasPage = () => {
  const personasQuery = useAiPersonasQuery()
  const deleteMutation = useDeleteAiPersona()
  const [search, setSearch] = useState("")
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingPersona, setEditingPersona] = useState<AiPersona | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AiPersona | null>(null)

  useHistoryOverlay(editorOpen, () => setEditorOpen(false))
  useHistoryOverlay(Boolean(deleteTarget), () => setDeleteTarget(null))

  const personas = personasQuery.data?.personas ?? []
  const filteredPersonas = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return personas
    return personas.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.id.toLowerCase().includes(query) ||
        p.badge.toLowerCase().includes(query) ||
        p.tagline.toLowerCase().includes(query) ||
        p.occupation.toLowerCase().includes(query) ||
        p.city.toLowerCase().includes(query) ||
        p.stylePrompt.toLowerCase().includes(query)
    )
  }, [personas, search])

  const openCreate = () => {
    setEditingPersona(null)
    setEditorOpen(true)
  }

  const openEdit = (persona: AiPersona) => {
    setEditingPersona(persona)
    setEditorOpen(true)
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    try {
      await deleteMutation.mutateAsync(target.id)
      toast.success(`已删除角色「${target.name}」`)
      setDeleteTarget(null)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:p-4">
      <PageHeader
        title="AI 角色定义"
        description={`共 ${personas.length} 个角色，统一供 AI 群聊、AI 助手对话与 QQ 机器人引用`}
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus />
            新建角色
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="搜索角色"
            className="pl-8"
            value={search}
            placeholder="搜索名称、ID、标签或提示词…"
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {personasQuery.isError ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            读取角色列表失败：{describeError(personasQuery.error)}
          </AlertDescription>
        </Alert>
      ) : personasQuery.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-48 w-full rounded-lg" />
          ))}
        </div>
      ) : filteredPersonas.length === 0 ? (
        <Empty className="border bg-surface py-12">
          <EmptyHeader>
            <EmptyTitle>
              {personas.length === 0 ? "还没有 AI 角色" : "没有匹配的角色"}
            </EmptyTitle>
            <EmptyDescription>
              {personas.length === 0
                ? "点击右上角「新建角色」创建第一个可复用角色。"
                : "换个关键词试试，或清空搜索查看全部角色。"}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredPersonas.map((persona) => (
            <Card key={persona.id} size="sm" className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-start gap-2.5">
                  <span
                    style={{ backgroundColor: persona.avatarColor }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
                  >
                    {persona.shortName}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CardTitle className="truncate text-sm">
                        {persona.name}
                      </CardTitle>
                      {persona.badge ? (
                        <Badge variant="secondary">{persona.badge}</Badge>
                      ) : null}
                      <Badge variant="outline">
                        {ORIGIN_LABEL[persona.origin]}
                      </Badge>
                    </div>
                    <CardDescription className="truncate font-mono text-[11px]">
                      {persona.id} · {persona.gender} · {persona.age}岁
                      {persona.city ? ` · ${persona.city}` : ""}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-2.5 text-xs">
                {persona.tagline ? (
                  <p className="line-clamp-2 text-muted-foreground">
                    {persona.tagline}
                  </p>
                ) : null}
                <p className="line-clamp-3 rounded-md bg-subtle/60 px-2.5 py-2 leading-relaxed">
                  {persona.stylePrompt}
                </p>
                {persona.strengths.length > 0 || persona.hobbies.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {persona.strengths.slice(0, 2).map((item) => (
                      <Badge key={`s:${item}`} variant="secondary">
                        {item}
                      </Badge>
                    ))}
                    {persona.hobbies.slice(0, 1).map((item) => (
                      <Badge key={`h:${item}`} variant="outline">
                        {item}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                <div className="mt-auto flex items-center justify-end gap-1.5 border-t pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(persona)}
                  >
                    <Pencil />
                    编辑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`删除 ${persona.name}`}
                    onClick={() => setDeleteTarget(persona)}
                  >
                    <Trash2 />
                    删除
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <PersonaFormDialog
        key={`${editorOpen ? "open" : "closed"}:${editingPersona?.id ?? "new"}`}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        persona={editingPersona}
      />

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除角色「{deleteTarget?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              删除后，AI
              群聊中将不再包含该角色（历史聊天记录会保留）；已引用该角色的 QQ
              机器人或 AI 助手对话需要重新选择或清除角色引用。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault()
                void confirmDelete()
              }}
            >
              删除角色
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
