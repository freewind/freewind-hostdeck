import { PopConfirm } from "@freewind-ui/components/pop-confirm"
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
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Textarea } from "@freewind-ui/primitives/textarea"
import {
  DOWNLOAD_GROUP_KINDS,
  DOWNLOAD_PLATFORMS,
  type DownloadGroup,
  type DownloadGroupKind,
  type DownloadPlatform,
} from "@shared/api-contract/schemas/downloads"
import {
  DOWNLOAD_GROUP_KIND_LABELS,
  DOWNLOAD_PLATFORM_LABELS,
  parseDownloadTagsText,
} from "@shared/downloads"
import { describeError } from "@shared/format"
import {
  ExternalLink,
  FolderGit2,
  FolderOpen,
  Import,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { PlatformBadge } from "./badges"
import { useDownloadMutations } from "./queries"

type SourcesTabProps = {
  groups: DownloadGroup[]
  onOpenGroupLibrary: (groupId: string) => void
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })

export const SourcesTab = ({ groups, onOpenGroupLibrary }: SourcesTabProps) => {
  const { createGroup, updateGroup, deleteGroup, syncGroup, importManifest } =
    useDownloadMutations()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<DownloadGroup | null>(null)
  const [name, setName] = useState("")
  const [platform, setPlatform] = useState<DownloadPlatform>("bilibili")
  const [kind, setKind] = useState<DownloadGroupKind>("collection")
  const [url, setUrl] = useState("")
  const [saveSubdir, setSaveSubdir] = useState("")
  const [tagsText, setTagsText] = useState("")
  const [description, setDescription] = useState("")

  const saving = createGroup.isPending || updateGroup.isPending

  const openCreate = () => {
    setEditing(null)
    setName("")
    setPlatform("bilibili")
    setKind("collection")
    setUrl("")
    setSaveSubdir("")
    setTagsText("")
    setDescription("")
    setDialogOpen(true)
  }

  const openEdit = (g: DownloadGroup) => {
    setEditing(g)
    setName(g.name)
    setPlatform(g.platform)
    setKind(g.kind)
    setUrl(g.url ?? "")
    setSaveSubdir(g.saveSubdir)
    setTagsText(g.tags.join(", "))
    setDescription(g.description)
    setDialogOpen(true)
  }

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error("请输入分组名称")
      return
    }
    try {
      const payload = {
        name: name.trim(),
        platform,
        kind,
        url: url.trim() || null,
        saveSubdir: saveSubdir.trim() || name.trim(),
        tags: parseDownloadTagsText(tagsText),
        description: description.trim(),
      }
      if (editing) {
        await updateGroup.mutateAsync({ id: editing.id, body: payload })
        toast.success("分组已更新")
      } else {
        await createGroup.mutateAsync(payload)
        toast.success("分组已创建")
      }
      setDialogOpen(false)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleSync = async (g: DownloadGroup) => {
    try {
      await syncGroup.mutateAsync(g.id)
      toast.success(
        g.platform === "douyin"
          ? "已启动抖音采集任务，请在弹出的 Chromium 窗口扫码登录"
          : `已开始索引「${g.name}」，可到下载队列查看进度`
      )
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleDelete = async (g: DownloadGroup) => {
    try {
      await deleteGroup.mutateAsync(g.id)
      toast.success("分组已删除（组内资源已保留为未分组）")
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleImportDouyin = async () => {
    try {
      const res = await importManifest.mutateAsync(null)
      toast.success(
        `已导入抖音清单：新增 ${res.inserted} 条，更新 ${res.updated} 条`
      )
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          loading={importManifest.isPending}
          onClick={() => void handleImportDouyin()}
        >
          <Import className="size-3.5" aria-hidden="true" />
          导入抖音清单
        </Button>
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-3.5" aria-hidden="true" />
          新建分组
        </Button>
      </div>

      {groups.length === 0 ? (
        <Empty className="rounded-[var(--radius-lg)] border border-border py-12">
          <FolderGit2
            className="size-8 text-muted-foreground"
            aria-hidden="true"
          />
          <EmptyTitle>还没有来源分组</EmptyTitle>
          <EmptyDescription>
            添加一个 B 站合集、YouTube 播放列表、抖音博主主页或 BT
            收藏夹，把想收集的资料归类管理。
          </EmptyDescription>
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-3.5" aria-hidden="true" />
            新建第一个分组
          </Button>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <Card key={g.id} className="min-w-0">
              <CardHeader className="gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <PlatformBadge platform={g.platform} />
                    <Badge variant="outline" size="sm">
                      {DOWNLOAD_GROUP_KIND_LABELS[g.kind]}
                    </Badge>
                    <CardTitle className="truncate text-base">
                      {g.name}
                    </CardTitle>
                  </div>
                  <StatusDot
                    tone={
                      g.syncStatus === "syncing"
                        ? "info"
                        : g.syncStatus === "ok"
                          ? "success"
                          : g.syncStatus === "error"
                            ? "destructive"
                            : "neutral"
                    }
                    pulse={g.syncStatus === "syncing"}
                    label={
                      g.syncStatus === "syncing"
                        ? "同步中"
                        : g.syncStatus === "ok"
                          ? "已同步"
                          : g.syncStatus === "error"
                            ? "同步失败"
                            : "未同步"
                    }
                  />
                </div>
                {g.url ? (
                  <CardDescription className="flex items-center gap-1 truncate font-mono text-[length:var(--fw-font-sm)]">
                    <a
                      href={g.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-w-0 items-center gap-1 hover:text-foreground hover:underline"
                    >
                      <span className="truncate">{g.url}</span>
                      <ExternalLink
                        className="size-3 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {g.description ? (
                  <p className="text-[length:var(--fw-font-sm)] text-muted-foreground">
                    {g.description}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 text-[length:var(--fw-font-sm)] text-muted-foreground tabular-nums">
                  <span>共 {g.itemCount} 条索引</span>
                  <span>· 本机已下 {g.downloadedCount} 条</span>
                  <span>· 子目录：{g.saveSubdir || "默认"}</span>
                  {g.lastSyncedAt ? (
                    <span>· 上次同步：{formatTime(g.lastSyncedAt)}</span>
                  ) : null}
                </div>

                {g.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {g.tags.map((tag) => (
                      <Badge key={tag} variant="muted" size="sm">
                        #{tag}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                {g.syncError ? (
                  <p className="rounded-[var(--radius-sm)] bg-destructive/10 px-2 py-1 text-[length:var(--fw-font-sm)] text-destructive">
                    {g.syncError}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button size="sm" onClick={() => onOpenGroupLibrary(g.id)}>
                    <FolderOpen className="size-3.5" aria-hidden="true" />
                    查看资源
                  </Button>
                  {g.url &&
                  (g.platform === "bilibili" ||
                    g.platform === "youtube" ||
                    g.platform === "douyin" ||
                    g.platform === "direct") ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={g.syncStatus === "syncing"}
                      onClick={() => void handleSync(g)}
                    >
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                      {g.platform === "douyin" ? "启动扫码采集" : "同步索引"}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`编辑分组 ${g.name}`}
                    onClick={() => openEdit(g)}
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                  <PopConfirm
                    title={`删除分组「${g.name}」？`}
                    description="组内已索引的资源不会被删除，会变为未分组。"
                    actionLabel="删除"
                    variant="destructive"
                    onConfirm={() => handleDelete(g)}
                  >
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`删除分组 ${g.name}`}
                    >
                      <Trash2 className="text-destructive" aria-hidden="true" />
                    </Button>
                  </PopConfirm>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => !saving && setDialogOpen(next)}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "编辑来源分组" : "新建来源分组"}
            </DialogTitle>
            <DialogDescription>
              填写平台主页、合集、频道或播放列表地址；BT/磁力收藏夹可留空链接直接作为归档分组。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor="dl-group-name">分组名称</FieldLabel>
              <Input
                id="dl-group-name"
                placeholder="例如：影视飓风 B 站合集 / 某抖音博主 / 4K 电影种子"
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>平台</FieldLabel>
                <Select
                  value={platform}
                  onValueChange={(v) => v && setPlatform(v as DownloadPlatform)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {DOWNLOAD_PLATFORM_LABELS[platform]}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {DOWNLOAD_PLATFORMS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {DOWNLOAD_PLATFORM_LABELS[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel>类型</FieldLabel>
                <Select
                  value={kind}
                  onValueChange={(v) => v && setKind(v as DownloadGroupKind)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {DOWNLOAD_GROUP_KIND_LABELS[kind]}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {DOWNLOAD_GROUP_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {DOWNLOAD_GROUP_KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="dl-group-url">
                主页 / 播放列表 / 合集链接（可选）
              </FieldLabel>
              <Input
                id="dl-group-url"
                placeholder="https://space.bilibili.com/... 或 https://www.youtube.com/@..."
                value={url}
                onChange={(e) => setUrl(e.currentTarget.value)}
              />
              <FieldDescription>
                B 站与 YouTube 支持通过 yt-dlp 拉取列表元数据；抖音将调用本机
                douyin-downloader（需扫码）。
              </FieldDescription>
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dl-group-subdir">
                  下载保存子目录
                </FieldLabel>
                <Input
                  id="dl-group-subdir"
                  placeholder="留空则使用分组名称"
                  value={saveSubdir}
                  onChange={(e) => setSaveSubdir(e.currentTarget.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dl-group-tags">
                  标签（逗号分隔）
                </FieldLabel>
                <Input
                  id="dl-group-tags"
                  placeholder="纪录片, 学习, 长期保存"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.currentTarget.value)}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="dl-group-desc">说明（可选）</FieldLabel>
              <Textarea
                id="dl-group-desc"
                rows={2}
                placeholder="记录这个分组想收藏的内容范围"
                value={description}
                onChange={(e) => setDescription(e.currentTarget.value)}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setDialogOpen(false)}
            >
              取消
            </Button>
            <Button loading={saving} onClick={() => void handleSave()}>
              {editing ? "保存修改" : "创建分组"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
