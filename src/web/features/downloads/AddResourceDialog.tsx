import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { DownloadGroup } from "@shared/api-contract/schemas/downloads"
import { parseDownloadTagsText } from "@shared/downloads"
import { describeError } from "@shared/format"
import { Link2, Upload } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useDownloadMutations } from "./queries"

type AddResourceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  groups: DownloadGroup[]
  defaultGroupId?: string | null
}

export const AddResourceDialog = ({
  open,
  onOpenChange,
  groups,
  defaultGroupId,
}: AddResourceDialogProps) => {
  const { addResources, uploadTorrents } = useDownloadMutations()
  const [tab, setTab] = useState<"links" | "torrent">("links")
  const [urlsText, setUrlsText] = useState("")
  const [groupOverride, setGroupOverride] = useState<string | null>(null)
  const [tagsText, setTagsText] = useState("")
  const [notes, setNotes] = useState("")
  const [autoDownload, setAutoDownload] = useState(false)
  const [files, setFiles] = useState<File[]>([])

  const groupId = groupOverride ?? defaultGroupId ?? "none"

  const submitting = addResources.isPending || uploadTorrents.isPending

  const reset = () => {
    setUrlsText("")
    setTagsText("")
    setNotes("")
    setAutoDownload(false)
    setFiles([])
    setGroupOverride(null)
  }

  const handleSubmitLinks = async () => {
    const urls = urlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
    if (urls.length === 0) {
      toast.error("请输入至少一条链接或磁力 URI")
      return
    }
    try {
      const res = await addResources.mutateAsync({
        urls,
        groupId: groupId === "none" ? null : groupId,
        tags: parseDownloadTagsText(tagsText),
        notes,
        autoDownload,
      })
      if (res.created.length > 0) {
        toast.success(
          `已索引 ${res.created.length} 条资源${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 条` : ""}`
        )
      } else {
        const firstReason = res.skipped[0]?.reason ?? "未新增资源"
        toast.warning(`未新增资源：${firstReason}`)
      }
      reset()
      onOpenChange(false)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleSubmitTorrents = async () => {
    if (files.length === 0) {
      toast.error("请先选择至少一个 .torrent 文件")
      return
    }
    try {
      const form = new FormData()
      for (const file of files) {
        form.append("files", file)
      }
      if (groupId !== "none") form.append("groupId", groupId)
      if (tagsText.trim()) form.append("tags", tagsText.trim())
      if (notes.trim()) form.append("notes", notes.trim())

      const res = await uploadTorrents.mutateAsync(form)
      if (res.created.length > 0) {
        toast.success(
          `已零占用索引 ${res.created.length} 个种子${res.duplicates.length > 0 ? `，重复 ${res.duplicates.length} 个` : ""}${res.failed.length > 0 ? `，失败 ${res.failed.length} 个` : ""}`
        )
      } else if (res.duplicates.length > 0) {
        toast.warning(`${res.duplicates.length} 个种子已存在于索引库中`)
      } else {
        toast.error(res.failed[0]?.reason ?? "种子解析失败")
      }
      reset()
      onOpenChange(false)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next)
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>添加资源到索引库</DialogTitle>
          <DialogDescription>
            支持抖音、B 站、YouTube、磁力链接（magnet:）、HTTP/HTTPS 直链与本地
            .torrent 种子，默认仅保存索引不下载。
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as "links" | "torrent")}
          >
            <TabsList>
              <TabsTrigger value="links">
                <Link2 className="size-3.5" aria-hidden="true" />
                链接 / 磁力
              </TabsTrigger>
              <TabsTrigger value="torrent">
                <Upload className="size-3.5" aria-hidden="true" />
                上传 .torrent
              </TabsTrigger>
            </TabsList>

            <TabsContent value="links" className="mt-3 flex flex-col gap-3">
              <Field>
                <FieldLabel htmlFor="dl-add-urls">
                  资源链接（每行一条）
                </FieldLabel>
                <Textarea
                  id="dl-add-urls"
                  rows={5}
                  placeholder={`https://www.bilibili.com/video/BV...\nhttps://www.youtube.com/watch?v=...\nmagnet:?xt=urn:btih:...\nhttps://example.com/archive.zip`}
                  value={urlsText}
                  onChange={(e) => setUrlsText(e.currentTarget.value)}
                />
                <FieldDescription>
                  自动识别平台与类型；磁力链接会解析 infohash、名称与
                  trackers，仅存索引不占空间。
                </FieldDescription>
              </Field>

              <div className="flex items-center gap-2 text-[length:var(--fw-font-sm)] text-foreground">
                <Checkbox
                  id="dl-add-auto-download"
                  checked={autoDownload}
                  onCheckedChange={(checked) =>
                    setAutoDownload(checked === true)
                  }
                />
                <FieldLabel
                  htmlFor="dl-add-auto-download"
                  className="cursor-pointer font-normal"
                >
                  入库后立即开始下载（BT/磁力需本机已装 aria2c）
                </FieldLabel>
              </div>
            </TabsContent>

            <TabsContent value="torrent" className="mt-3 flex flex-col gap-3">
              <Field>
                <FieldLabel htmlFor="dl-add-torrent-files">
                  选择种子文件（支持多选）
                </FieldLabel>
                <Input
                  id="dl-add-torrent-files"
                  type="file"
                  accept=".torrent,application/x-bittorrent"
                  multiple
                  onChange={(e) => {
                    setFiles(Array.from(e.currentTarget.files ?? []))
                  }}
                />
                <FieldDescription>
                  纯本地解析 infohash、文件清单、总大小与
                  trackers，原文件随数据同步共享，不会触发下载。
                </FieldDescription>
              </Field>
              {files.length > 0 ? (
                <div className="rounded-[var(--radius-md)] border border-border bg-subtle/40 p-2 text-[length:var(--fw-font-sm)] text-muted-foreground">
                  已选 {files.length} 个文件：
                  {files.map((f) => f.name).join("、")}
                </div>
              ) : null}
            </TabsContent>
          </Tabs>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel>归入分组</FieldLabel>
              <Select
                value={groupId}
                onValueChange={(value) => setGroupOverride(value ?? "none")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="未分组">
                    {groupId === "none"
                      ? "未分组"
                      : (groups.find((g) => g.id === groupId)?.name ??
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
              <FieldLabel htmlFor="dl-add-tags">标签（逗号分隔）</FieldLabel>
              <Input
                id="dl-add-tags"
                placeholder="例如：教程, 收藏, 待看"
                value={tagsText}
                onChange={(e) => setTagsText(e.currentTarget.value)}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="dl-add-notes">
              备注（可选，参与全文检索）
            </FieldLabel>
            <Input
              id="dl-add-notes"
              placeholder="记录来源、内容亮点或为什么要留着"
              value={notes}
              onChange={(e) => setNotes(e.currentTarget.value)}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            loading={submitting}
            onClick={() =>
              void (tab === "links"
                ? handleSubmitLinks()
                : handleSubmitTorrents())
            }
          >
            {tab === "links"
              ? autoDownload
                ? "索引并下载"
                : "仅保存到索引"
              : "解析并存种子"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
