import type { FlClashProxyGroup } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { ActionButton } from "@web/components/custom/ActionButton"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Button } from "@web/components/ui/button"
import { Card, CardContent } from "@web/components/ui/card"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { ProxyGroupFormDialog } from "./BuilderDialogs"
import { useDeleteFlClashProxyGroup, useFlClashBuilderQuery } from "./queries"

export const ProxyGroupsPanel = () => {
  const query = useFlClashBuilderQuery()
  const deleteGroup = useDeleteFlClashProxyGroup()

  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<FlClashProxyGroup | null>(
    null
  )
  const [confirmDeleteGroup, setConfirmDeleteGroup] =
    useState<FlClashProxyGroup | null>(null)

  const deleteGroupSubmit = useDialogSubmit(
    () => setConfirmDeleteGroup(null),
    deleteGroup.isPending
  )

  if (query.isLoading) {
    return <p className="text-sm text-muted-foreground">正在加载代理组…</p>
  }

  if (query.isError || !query.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>无法加载代理组数据</AlertTitle>
        <AlertDescription>
          {query.error ? describeError(query.error) : "未知错误"}
        </AlertDescription>
      </Alert>
    )
  }

  const { subscriptions, proxyGroups } = query.data

  return (
    <section className="space-y-3" aria-label="代理组管理">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          集中管理 url-test / select / fallback / load-balance
          代理组，按地区或用途筛选订阅与静态成员；配置组装中仅选择已定义的代理组。
        </p>
        <Button
          size="sm"
          onClick={() => {
            setEditingGroup(null)
            setGroupDialogOpen(true)
          }}
        >
          <Plus aria-hidden="true" />
          新增代理组
        </Button>
      </div>

      {proxyGroups.length === 0 ? (
        <Card size="sm">
          <CardContent className="py-6 text-center text-sm text-muted-foreground">
            暂无代理组，请点击「新增代理组」或前往「配置组装」从运行配置导入。
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {proxyGroups.map((group) => (
            <Card key={group.name} size="sm">
              <CardContent className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{group.name}</span>
                    <Badge variant="outline">{group.type}</Badge>
                    {group.type !== "select" ? (
                      <span className="text-xs text-muted-foreground">
                        {`每 ${group.interval}s${group.tolerance !== null ? ` · 容差 ${group.tolerance}ms` : ""}`}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {group.use.map((u) => (
                      <Badge key={u} variant="secondary" className="text-xs">
                        {u}
                      </Badge>
                    ))}{" "}
                    {group.proxies.map((p) => (
                      <Badge key={p} variant="outline" className="text-xs">
                        {p}
                      </Badge>
                    ))}
                  </div>
                  {group.filter ? (
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {`filter: ${group.filter}`}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingGroup(group)
                      setGroupDialogOpen(true)
                    }}
                  >
                    <Pencil aria-hidden="true" />
                    编辑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`删除代理组 ${group.name}`}
                    onClick={() => setConfirmDeleteGroup(group)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ProxyGroupFormDialog
        open={groupDialogOpen}
        initial={editingGroup}
        subscriptions={subscriptions}
        otherGroupNames={proxyGroups.map((g) => g.name)}
        onOpenChange={setGroupDialogOpen}
      />

      <AlertDialog
        open={confirmDeleteGroup !== null}
        onOpenChange={(open) => {
          if (!open && !deleteGroupSubmit.busy) setConfirmDeleteGroup(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDeleteGroup
                ? `删除代理组「${confirmDeleteGroup.name}」？`
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              会同时从方案列表与引用它的代理组中清理该组名。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteGroupSubmit.busy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={deleteGroupSubmit.busy}
              busyLabel="删除中…"
              onClick={() =>
                void deleteGroupSubmit.submit(async () => {
                  if (!confirmDeleteGroup) return false
                  const res = await deleteGroup.mutateAsync(
                    confirmDeleteGroup.name
                  )
                  toast.success(res.message)
                  return true
                })
              }
            >
              确认删除代理组
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
