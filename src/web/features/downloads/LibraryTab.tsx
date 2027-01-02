import { PopConfirm } from "@freewind-ui/components/pop-confirm"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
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
import { Field, FieldLabel } from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { Textarea } from "@freewind-ui/primitives/textarea"
import {
  DOWNLOAD_PLATFORMS,
  DOWNLOAD_RESOURCE_STATUSES,
  type DownloadGroup,
  type DownloadPlatform,
  type DownloadResource,
  type DownloadResourceStatus,
} from "@shared/api-contract/schemas/downloads"
import { getDownloadTorrentUrl } from "@shared/client-api"
import {
  DOWNLOAD_PLATFORM_LABELS,
  DOWNLOAD_RESOURCE_STATUS_LABELS,
  formatDownloadDuration,
  parseDownloadTagsText,
} from "@shared/downloads"
import { describeError, formatBytes } from "@shared/format"
import {
  Copy,
  Database,
  Download,
  ExternalLink,
  FileArchive,
  Info,
  Plus,
  Search,
  Trash2,
} from "lucide-react"
import { useDeferredValue, useState } from "react"
import { toast } from "sonner"
import { PlatformBadge, ResourceStatusBadge } from "./badges"
import { useDownloadMutations, useDownloadResources } from "./queries"

type LibraryTabProps = {
  groups: DownloadGroup[]
  groupId: string
  onGroupIdChange: (groupId: string) => void
  onOpenAdd: (groupId?: string | null) => void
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

export const LibraryTab = ({
  groups,
  groupId,
  onGroupIdChange,
  onOpenAdd,
}: LibraryTabProps) => {
  const { updateResource, deleteResource, downloadResource } =
    useDownloadMutations()
  const [queryInput, setQueryInput] = useState("")
  const deferredQuery = useDeferredValue(queryInput)
  const [platform, setPlatform] = useState<DownloadPlatform | "all">("all")
  const [status, setStatus] = useState<DownloadResourceStatus | "all">("all")

  const [selected, setSelected] = useState<DownloadResource | null>(null)
  const [editTitle, setEditTitle] = useState("")
  const [editAuthor, setEditAuthor] = useState("")
  const [editGroupId, setEditGroupId] = useState("none")
  const [editTags, setEditTags] = useState("")
  const [editNotes, setEditNotes] = useState("")

  const resourcesQuery = useDownloadResources({
    q: deferredQuery || undefined,
    platform,
    status,
    groupId,
    limit: 200,
  })
  const items = resourcesQuery.data?.items ?? []
  const total = resourcesQuery.data?.total ?? 0

  const openDetail = (item: DownloadResource) => {
    setSelected(item)
    setEditTitle(item.title)
    setEditAuthor(item.author)
    setEditGroupId(item.groupId ?? "none")
    setEditTags(item.tags.join(", "))
    setEditNotes(item.notes)
  }

  const handleSaveDetail = async () => {
    if (!selected) return
    try {
      const updated = await updateResource.mutateAsync({
        id: selected.id,
        body: {
          title: editTitle.trim(),
          author: editAuthor.trim(),
          groupId: editGroupId === "none" ? null : editGroupId,
          tags: parseDownloadTagsText(editTags),
          notes: editNotes,
        },
      })
      setSelected(updated)
      toast.success("资源索引信息已更新")
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleDownload = async (item: DownloadResource) => {
    try {
      await downloadResource.mutateAsync(item.id)
      toast.success(`已加入下载队列：${item.title}`)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`已复制${label}`)
    } catch {
      toast.error("复制失败，请手动选中文本复制")
    }
  }

  const handleDelete = async (item: DownloadResource, deleteFile: boolean) => {
    try {
      const res = await deleteResource.mutateAsync({
        id: item.id,
        deleteFile,
      })
      toast.success(res.message)
      if (selected?.id === item.id) setSelected(null)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const selectedGroupLabel =
    groupId === "all"
      ? "全部分组"
      : groupId === "none"
        ? "未分组"
        : (groups.find((g) => g.id === groupId)?.name ?? "全部分组")

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={queryInput}
          onChange={(e) => setQueryInput(e.currentTarget.value)}
          onClear={() => setQueryInput("")}
          clearable
          startAddon={<Search />}
          placeholder="搜索标题、作者、标签、infohash、种子文件名…"
          className="min-w-56 flex-1"
        />

        <Select
          value={platform}
          onValueChange={(v) => v && setPlatform(v as DownloadPlatform | "all")}
        >
          <SelectTrigger className="w-32">
            <SelectValue>
              {platform === "all"
                ? "全部平台"
                : DOWNLOAD_PLATFORM_LABELS[platform]}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部平台</SelectItem>
            {DOWNLOAD_PLATFORMS.map((p) => (
              <SelectItem key={p} value={p}>
                {DOWNLOAD_PLATFORM_LABELS[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={status}
          onValueChange={(v) =>
            v && setStatus(v as DownloadResourceStatus | "all")
          }
        >
          <SelectTrigger className="w-32">
            <SelectValue>
              {status === "all"
                ? "全部状态"
                : DOWNLOAD_RESOURCE_STATUS_LABELS[status]}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            {DOWNLOAD_RESOURCE_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {DOWNLOAD_RESOURCE_STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={groupId} onValueChange={(v) => v && onGroupIdChange(v)}>
          <SelectTrigger className="w-40">
            <SelectValue>{selectedGroupLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部分组</SelectItem>
            <SelectItem value="none">未分组</SelectItem>
            {groups.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                {g.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          size="sm"
          onClick={() =>
            onOpenAdd(groupId !== "all" && groupId !== "none" ? groupId : null)
          }
        >
          <Plus className="size-3.5" aria-hidden="true" />
          添加
        </Button>
      </div>

      <div className="text-[length:var(--fw-font-sm)] text-muted-foreground tabular-nums">
        共检索到 {total} 条记录（支持 SQLite FTS5 全文检索；索引与 .torrent
        原文件可在全局「数据同步」中多机同步）
      </div>

      {items.length === 0 ? (
        <Empty className="rounded-[var(--radius-lg)] border border-border py-12">
          <Database
            className="size-8 text-muted-foreground"
            aria-hidden="true"
          />
          <EmptyTitle>
            {deferredQuery ? "未找到匹配的资源" : "资料库暂无记录"}
          </EmptyTitle>
          <EmptyDescription>
            {deferredQuery
              ? "可以尝试更换关键词或清除平台/分组筛选条件。"
              : "点击添加按钮录入链接、磁力 URI 或上传 .torrent 种子文件，也可以去来源分组同步主页/合集。"}
          </EmptyDescription>
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-border bg-surface">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-64">标题与摘要</TableHead>
                <TableHead className="w-24">平台</TableHead>
                <TableHead className="w-24">状态</TableHead>
                <TableHead className="w-28">分组</TableHead>
                <TableHead className="w-24 text-right">大小</TableHead>
                <TableHead className="w-20 text-right">时长</TableHead>
                <TableHead className="w-44 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => openDetail(item)}
                        className="truncate text-left font-medium text-foreground hover:underline"
                      >
                        {item.title}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--fw-font-sm)] text-muted-foreground">
                        {item.author ? <span>{item.author}</span> : null}
                        {item.infoHash ? (
                          <span className="font-mono">
                            BT:{item.infoHash.slice(0, 8)}
                          </span>
                        ) : null}
                        {item.torrentFiles.length > 0 ? (
                          <span>{item.torrentFiles.length} 个文件</span>
                        ) : null}
                        {item.tags.map((tag) => (
                          <Badge key={tag} variant="muted" size="sm">
                            #{tag}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <PlatformBadge platform={item.platform} />
                  </TableCell>
                  <TableCell>
                    <ResourceStatusBadge status={item.status} />
                  </TableCell>
                  <TableCell className="truncate text-[length:var(--fw-font-sm)] text-muted-foreground">
                    {item.groupName ?? "未分组"}
                  </TableCell>
                  <TableCell className="text-right text-[length:var(--fw-font-sm)] tabular-nums text-muted-foreground">
                    {item.sizeBytes !== null
                      ? formatBytes(item.sizeBytes)
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right text-[length:var(--fw-font-sm)] tabular-nums text-muted-foreground">
                    {formatDownloadDuration(item.durationSec)}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`查看详情 ${item.title}`}
                        onClick={() => openDetail(item)}
                      >
                        <Info aria-hidden="true" />
                      </Button>
                      {item.magnetUri ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`复制磁力 ${item.title}`}
                          onClick={() =>
                            void handleCopy(item.magnetUri ?? "", "磁力链接")
                          }
                        >
                          <Copy aria-hidden="true" />
                        </Button>
                      ) : null}
                      {item.hasTorrentFile ? (
                        <a
                          href={getDownloadTorrentUrl(item.id)}
                          className="inline-flex size-[var(--fw-ctrl-h-sm)] items-center justify-center rounded-[var(--radius-md)] text-foreground hover:bg-accent"
                          aria-label={`导出种子 ${item.title}`}
                        >
                          <FileArchive
                            className="size-3.5"
                            aria-hidden="true"
                          />
                        </a>
                      ) : null}
                      {item.status !== "downloaded" &&
                      item.status !== "downloading" ? (
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label={`下载 ${item.title}`}
                          onClick={() => void handleDownload(item)}
                        >
                          <Download aria-hidden="true" />
                        </Button>
                      ) : null}
                      <PopConfirm
                        title="移除这条资源索引？"
                        description={
                          item.localPath
                            ? "将只移除数据库索引（如需删除本地文件请在详情弹窗操作）。"
                            : "仅从索引库删除记录。"
                        }
                        actionLabel="移除"
                        variant="destructive"
                        onConfirm={() => handleDelete(item, false)}
                      >
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`删除 ${item.title}`}
                        >
                          <Trash2
                            className="text-destructive"
                            aria-hidden="true"
                          />
                        </Button>
                      </PopConfirm>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !updateResource.isPending) setSelected(null)
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              {selected ? <PlatformBadge platform={selected.platform} /> : null}
              {selected ? (
                <ResourceStatusBadge status={selected.status} />
              ) : null}
              <DialogTitle className="truncate">{selected?.title}</DialogTitle>
            </div>
            <DialogDescription>
              {selected
                ? `创建于 ${formatTime(selected.createdAt)} · 更新于 ${formatTime(selected.updatedAt)}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {selected ? (
            <DialogBody className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {selected.status !== "downloaded" &&
                selected.status !== "downloading" ? (
                  <Button
                    size="sm"
                    onClick={() => void handleDownload(selected)}
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    立即下载到本机
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void handleCopy(selected.magnetUri ?? selected.url, "链接")
                  }
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  {selected.magnetUri ? "复制磁力链接" : "复制原始链接"}
                </Button>
                {selected.hasTorrentFile ? (
                  <a
                    href={getDownloadTorrentUrl(selected.id)}
                    className="inline-flex h-[var(--fw-ctrl-h-sm)] items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface px-[var(--fw-space-2)] text-[length:var(--fw-font-sm)] font-medium hover:bg-accent"
                  >
                    <FileArchive className="size-3.5" aria-hidden="true" />
                    导出 .torrent
                  </a>
                ) : null}
                {/^https?:\/\//i.test(selected.url) ? (
                  <a
                    href={selected.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-[var(--fw-ctrl-h-sm)] items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface px-[var(--fw-space-2)] text-[length:var(--fw-font-sm)] font-medium hover:bg-accent"
                  >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    打开源页面
                  </a>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="dl-detail-title">标题</FieldLabel>
                  <Input
                    id="dl-detail-title"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.currentTarget.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="dl-detail-author">
                    作者 / UP 主
                  </FieldLabel>
                  <Input
                    id="dl-detail-author"
                    value={editAuthor}
                    onChange={(e) => setEditAuthor(e.currentTarget.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>所属分组</FieldLabel>
                  <Select
                    value={editGroupId}
                    onValueChange={(v) => setEditGroupId(v ?? "none")}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {editGroupId === "none"
                          ? "未分组"
                          : (groups.find((g) => g.id === editGroupId)?.name ??
                            "未分组")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">未分组</SelectItem>
                      {groups.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="dl-detail-tags">
                    标签（逗号分隔）
                  </FieldLabel>
                  <Input
                    id="dl-detail-tags"
                    value={editTags}
                    onChange={(e) => setEditTags(e.currentTarget.value)}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="dl-detail-notes">
                  备注（参与全文检索）
                </FieldLabel>
                <Textarea
                  id="dl-detail-notes"
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.currentTarget.value)}
                />
              </Field>

              <div className="rounded-[var(--radius-md)] border border-border bg-subtle/30 p-3 text-[length:var(--fw-font-sm)]">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">
                      预估/实际大小：
                    </span>
                    <span className="tabular-nums">
                      {selected.sizeBytes !== null
                        ? formatBytes(selected.sizeBytes)
                        : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">时长：</span>
                    <span className="tabular-nums">
                      {formatDownloadDuration(selected.durationSec)}
                    </span>
                  </div>
                  {selected.infoHash ? (
                    <div className="sm:col-span-2">
                      <span className="text-muted-foreground">InfoHash：</span>
                      <span className="break-all font-mono">
                        {selected.infoHash}
                      </span>
                    </div>
                  ) : null}
                  {selected.localPath ? (
                    <div className="sm:col-span-2">
                      <span className="text-muted-foreground">本地文件：</span>
                      <span className="break-all font-mono">
                        {selected.localPath}
                      </span>
                    </div>
                  ) : null}
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground">源链接：</span>
                    <span className="break-all font-mono">{selected.url}</span>
                  </div>
                </div>
              </div>

              {selected.torrentFiles.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <div className="text-[length:var(--fw-font-sm)] font-medium">
                    种子内文件清单（共 {selected.torrentFiles.length} 个）
                  </div>
                  <div className="max-h-52 overflow-y-auto rounded-[var(--radius-md)] border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>文件路径</TableHead>
                          <TableHead className="w-24 text-right">
                            大小
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selected.torrentFiles.map((file) => (
                          <TableRow key={`${file.path}:${file.size}`}>
                            <TableCell className="break-all font-mono text-[length:var(--fw-font-sm)]">
                              {file.path}
                            </TableCell>
                            <TableCell className="text-right text-[length:var(--fw-font-sm)] tabular-nums text-muted-foreground">
                              {formatBytes(file.size)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}

              {selected.trackers.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <div className="text-[length:var(--fw-font-sm)] font-medium">
                    Trackers（{selected.trackers.length}）
                  </div>
                  <div className="max-h-28 overflow-y-auto rounded-[var(--radius-md)] border border-border bg-subtle/20 p-2 font-mono text-[11px] text-muted-foreground">
                    {selected.trackers.map((tr) => (
                      <div key={tr} className="break-all">
                        {tr}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </DialogBody>
          ) : null}
          <DialogFooter className="flex flex-wrap items-center justify-between gap-2">
            {selected ? (
              <div className="flex items-center gap-2">
                {selected.localPath ? (
                  <PopConfirm
                    title="同时删除索引与本地文件？"
                    description={selected.localPath}
                    actionLabel="彻底删除"
                    variant="destructive"
                    onConfirm={() => handleDelete(selected, true)}
                  >
                    <Button variant="destructive-soft" size="sm">
                      删除索引+文件
                    </Button>
                  </PopConfirm>
                ) : (
                  <PopConfirm
                    title="从索引库移除？"
                    actionLabel="移除"
                    variant="destructive"
                    onConfirm={() => handleDelete(selected, false)}
                  >
                    <Button variant="destructive-soft" size="sm">
                      移除索引
                    </Button>
                  </PopConfirm>
                )}
              </div>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                disabled={updateResource.isPending}
                onClick={() => setSelected(null)}
              >
                关闭
              </Button>
              <Button
                loading={updateResource.isPending}
                onClick={() => void handleSaveDetail()}
              >
                保存修改
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
