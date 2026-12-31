import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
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
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Separator } from "@freewind-ui/primitives/separator"
import { Switch } from "@freewind-ui/primitives/switch"
import { Textarea } from "@freewind-ui/primitives/textarea"
import {
  FILE_SYNC_INTERVAL_PRESETS,
  type FileSyncSourceDir,
  type FileSyncSpace,
  type FileSyncTarget,
  type UpsertFileSyncSpaceBody,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { FolderOpen, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { DirectoryPickerDialog } from "./DirectoryPickerDialog"

export type SyncHostOption = {
  id: string
  name: string
  subtitle: string
  isLocal: boolean
}

type SpaceFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  hosts: SyncHostOption[]
  editingSpace: FileSyncSpace | null
  submitting: boolean
  onSubmit: (body: UpsertFileSyncSpaceBody) => Promise<void>
}

type PickerTarget =
  | { kind: "source"; index: number; hostId: string; path: string }
  | { kind: "target"; index: number; hostId: string; path: string }

const makeId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const deriveDirName = (dirPath: string): string => {
  const clean = dirPath.trim().replace(/\/+$/, "")
  if (!clean || clean === "/") return ""
  const parts = clean.split("/").filter(Boolean)
  return parts[parts.length - 1] ?? ""
}

const makeEmptySource = (): FileSyncSourceDir => ({
  id: makeId(),
  name: "",
  path: "",
})

const makeEmptyTarget = (defaultHostId: string): FileSyncTarget => ({
  id: makeId(),
  hostId: defaultHostId,
  path: "",
  sourceDirIds: [],
  flat: false,
  deleteExtra: false,
})

const SpaceFormBody = ({
  hosts,
  editingSpace,
  submitting,
  onClose,
  onSubmit,
}: {
  hosts: SyncHostOption[]
  editingSpace: FileSyncSpace | null
  submitting: boolean
  onClose: () => void
  onSubmit: (body: UpsertFileSyncSpaceBody) => Promise<void>
}) => {
  const defaultTargetHost =
    hosts.find((item) => !item.isLocal)?.id ?? hosts[0]?.id ?? LOCAL_HOST_ID

  const [name, setName] = useState(editingSpace?.name ?? "")
  const [note, setNote] = useState(editingSpace?.note ?? "")
  const [sourceHostId, setSourceHostId] = useState<string>(
    editingSpace?.sourceHostId ?? LOCAL_HOST_ID
  )
  const [sourceDirs, setSourceDirs] = useState<FileSyncSourceDir[]>(() =>
    editingSpace
      ? editingSpace.sourceDirs.map((item) => ({ ...item }))
      : [makeEmptySource()]
  )
  const [targets, setTargets] = useState<FileSyncTarget[]>(() =>
    editingSpace
      ? editingSpace.targets.map((item) => ({
          ...item,
          sourceDirIds: [...item.sourceDirIds],
        }))
      : [makeEmptyTarget(defaultTargetHost)]
  )
  const [autoEnabled, setAutoEnabled] = useState(
    editingSpace?.autoEnabled ?? false
  )
  const [intervalMinutes, setIntervalMinutes] = useState(
    String(editingSpace?.intervalMinutes ?? 60)
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [picker, setPicker] = useState<PickerTarget | null>(null)

  const hostNameOf = (id: string): string =>
    hosts.find((item) => item.id === id)?.name ?? id

  const updateSource = (
    index: number,
    patch: Partial<FileSyncSourceDir>
  ): void => {
    setSourceDirs((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    )
  }

  const removeSource = (index: number): void => {
    const removedId = sourceDirs[index]?.id
    setSourceDirs((prev) => prev.filter((_, idx) => idx !== index))
    if (removedId) {
      setTargets((prev) =>
        prev.map((target) => ({
          ...target,
          sourceDirIds: target.sourceDirIds.filter((id) => id !== removedId),
        }))
      )
    }
  }

  const updateTarget = (
    index: number,
    patch: Partial<FileSyncTarget>
  ): void => {
    setTargets((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    )
  }

  const toggleTargetSource = (targetIndex: number, sourceId: string): void => {
    setTargets((prev) =>
      prev.map((target, idx) => {
        if (idx !== targetIndex) return target
        const exists = target.sourceDirIds.includes(sourceId)
        const nextIds = exists
          ? target.sourceDirIds.filter((id) => id !== sourceId)
          : [...target.sourceDirIds, sourceId]
        return {
          ...target,
          sourceDirIds: nextIds,
          flat: nextIds.length === 1 ? target.flat : false,
        }
      })
    )
  }

  const handleSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault()
    setFormError(null)

    const trimmedName = name.trim()
    if (!trimmedName) {
      setFormError("请输入同步空间名称")
      return
    }
    const normalizedSources = sourceDirs.map((dir) => ({
      id: dir.id,
      name: dir.name.trim() || deriveDirName(dir.path),
      path: dir.path.trim(),
    }))
    if (
      normalizedSources.length === 0 ||
      normalizedSources.some((d) => !d.path)
    ) {
      setFormError("请至少填写一个主电脑源目录路径")
      return
    }
    if (normalizedSources.some((d) => !d.name)) {
      setFormError("请为每个源目录填写名称（不能直接用根目录 /）")
      return
    }
    const normalizedTargets = targets.map((target) => ({
      ...target,
      path: target.path.trim(),
      sourceDirIds: target.sourceDirIds.filter((id) =>
        normalizedSources.some((src) => src.id === id)
      ),
    }))
    if (
      normalizedTargets.length === 0 ||
      normalizedTargets.some((t) => !t.path)
    ) {
      setFormError("请至少填写一个目标备份目录路径")
      return
    }
    const parsedInterval = Number.parseInt(intervalMinutes, 10)
    if (
      !Number.isFinite(parsedInterval) ||
      parsedInterval < 5 ||
      parsedInterval > 10080
    ) {
      setFormError("自动同步间隔需在 5 到 10080 分钟之间")
      return
    }

    try {
      await onSubmit({
        name: trimmedName,
        note: note.trim(),
        sourceHostId,
        sourceDirs: normalizedSources,
        targets: normalizedTargets,
        autoEnabled,
        intervalMinutes: parsedInterval,
      })
      onClose()
    } catch (error) {
      setFormError(describeError(error))
    }
  }

  return (
    <>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle>
            {editingSpace ? "编辑同步空间" : "新建同步空间"}
          </DialogTitle>
          <DialogDescription>
            单向备份：以主电脑的源目录为准，只往选定电脑的一个或多个目录（多块硬盘）推送，绝不反向覆盖主电脑。
          </DialogDescription>
        </DialogHeader>

        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <ScrollArea className="min-h-0 flex-1 px-5">
            <div className="flex flex-col gap-5 pb-5">
              {formError ? (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sync-space-name">空间名称</Label>
                  <Input
                    id="sync-space-name"
                    placeholder="例如：家庭照片与视频"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sync-source-host">主电脑（源端）</Label>
                  <Select
                    value={sourceHostId}
                    onValueChange={(value) => {
                      if (value) setSourceHostId(value)
                    }}
                  >
                    <SelectTrigger id="sync-source-host">
                      <SelectValue>
                        <HostDisplay
                          hostId={sourceHostId}
                          name={hostNameOf(sourceHostId)}
                        />
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {hosts.map((host) => (
                        <SelectItem key={host.id} value={host.id}>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <HostDisplay
                              hostId={host.id}
                              name={host.name}
                              isLocal={host.isLocal}
                              className="contents"
                            />
                            <span className="truncate text-muted-foreground">
                              （{host.subtitle}）
                            </span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sync-space-note">备注（可选）</Label>
                <Textarea
                  id="sync-space-note"
                  rows={2}
                  placeholder="记录硬盘用途、备份说明等"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">
                      主电脑源目录（可多个，适配多块硬盘）
                    </div>
                    <div className="text-xs text-muted-foreground">
                      每个目录的名称会用作目标端默认子目录名，避免多盘同名文件混淆。
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSourceDirs((prev) => [...prev, makeEmptySource()])
                    }
                  >
                    <Plus />
                    添加源目录
                  </Button>
                </div>

                <div className="flex flex-col gap-2.5">
                  {sourceDirs.map((dir, index) => (
                    <div
                      key={dir.id}
                      className="flex flex-col gap-2 rounded-lg border p-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          aria-label={`源目录 ${index + 1} 名称`}
                          className="sm:w-36"
                          placeholder="名称（如：照片）"
                          value={dir.name}
                          onChange={(event) =>
                            updateSource(index, { name: event.target.value })
                          }
                        />
                        <div className="flex min-w-0 flex-1 gap-2">
                          <Input
                            aria-label={`源目录 ${index + 1} 路径`}
                            className="min-w-0 flex-1 font-mono text-xs"
                            placeholder="/Volumes/Disk1/Photos"
                            value={dir.path}
                            onChange={(event) => {
                              const nextPath = event.target.value
                              const patch: Partial<FileSyncSourceDir> = {
                                path: nextPath,
                              }
                              if (!dir.name.trim()) {
                                patch.name = deriveDirName(nextPath)
                              }
                              updateSource(index, patch)
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-md"
                            aria-label={`浏览源目录 ${index + 1}`}
                            onClick={() =>
                              setPicker({
                                kind: "source",
                                index,
                                hostId: sourceHostId,
                                path: dir.path || "/",
                              })
                            }
                          >
                            <FolderOpen />
                          </Button>
                          {sourceDirs.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-md"
                              aria-label={`删除源目录 ${index + 1}`}
                              onClick={() => removeSource(index)}
                            >
                              <Trash2 />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">
                      备份目标目录（可指定多台电脑或多块硬盘）
                    </div>
                    <div className="text-xs text-muted-foreground">
                      同一台电脑可添加多个目录（例如硬盘 1 存照片、硬盘 2
                      存视频）。
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setTargets((prev) => [
                        ...prev,
                        makeEmptyTarget(defaultTargetHost),
                      ])
                    }
                  >
                    <Plus />
                    添加目标目录
                  </Button>
                </div>

                <div className="flex flex-col gap-3">
                  {targets.map((target, index) => {
                    const effectiveCount =
                      target.sourceDirIds.length === 0
                        ? sourceDirs.length
                        : target.sourceDirIds.length
                    const deleteExtraId = `target-delete-extra-${target.id}`
                    const flatId = `target-flat-${target.id}`
                    return (
                      <div
                        key={target.id}
                        className="flex flex-col gap-3 rounded-lg border p-3"
                      >
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <div className="sm:w-44">
                            <Select
                              value={target.hostId}
                              onValueChange={(value) => {
                                if (value) {
                                  updateTarget(index, { hostId: value })
                                }
                              }}
                            >
                              <SelectTrigger
                                aria-label={`目标目录 ${index + 1} 主机`}
                              >
                                <SelectValue>
                                  <HostDisplay
                                    hostId={target.hostId}
                                    name={hostNameOf(target.hostId)}
                                  />
                                </SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {hosts.map((host) => (
                                  <SelectItem key={host.id} value={host.id}>
                                    <HostDisplay
                                      hostId={host.id}
                                      name={host.name}
                                      isLocal={host.isLocal}
                                      className="contents"
                                    />
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="flex min-w-0 flex-1 gap-2">
                            <Input
                              aria-label={`目标目录 ${index + 1} 路径`}
                              className="min-w-0 flex-1 font-mono text-xs"
                              placeholder="/mnt/disk1/backup"
                              value={target.path}
                              onChange={(event) =>
                                updateTarget(index, {
                                  path: event.target.value,
                                })
                              }
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-md"
                              aria-label={`浏览目标目录 ${index + 1}`}
                              onClick={() =>
                                setPicker({
                                  kind: "target",
                                  index,
                                  hostId: target.hostId,
                                  path: target.path || "/",
                                })
                              }
                            >
                              <FolderOpen />
                            </Button>
                            {targets.length > 1 ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-md"
                                aria-label={`删除目标目录 ${index + 1}`}
                                onClick={() =>
                                  setTargets((prev) =>
                                    prev.filter((_, idx) => idx !== index)
                                  )
                                }
                              >
                                <Trash2 />
                              </Button>
                            ) : null}
                          </div>
                        </div>

                        {sourceDirs.length > 1 ? (
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span className="text-muted-foreground">
                              接收源目录（不选则全部）：
                            </span>
                            {sourceDirs.map((src, srcIdx) => {
                              const label =
                                src.name.trim() ||
                                deriveDirName(src.path) ||
                                `源 ${srcIdx + 1}`
                              const checked = target.sourceDirIds.includes(
                                src.id
                              )
                              const checkboxId = `target-${target.id}-src-${src.id}`
                              return (
                                <div
                                  key={src.id}
                                  className="flex items-center gap-1.5"
                                >
                                  <Checkbox
                                    id={checkboxId}
                                    checked={checked}
                                    onCheckedChange={() =>
                                      toggleTargetSource(index, src.id)
                                    }
                                  />
                                  <Label
                                    htmlFor={checkboxId}
                                    className="cursor-pointer text-xs font-normal"
                                  >
                                    {label}
                                  </Label>
                                </div>
                              )
                            })}
                          </div>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-4 text-xs">
                          <div className="flex items-center gap-2">
                            <Switch
                              id={deleteExtraId}
                              checked={target.deleteExtra}
                              onCheckedChange={(checked) =>
                                updateTarget(index, { deleteExtra: checked })
                              }
                            />
                            <Label
                              htmlFor={deleteExtraId}
                              className="cursor-pointer text-xs font-normal"
                            >
                              回收多余文件（移入 .hostdeck-deleted，不永久删除）
                            </Label>
                          </div>
                          {effectiveCount === 1 ? (
                            <div className="flex items-center gap-2">
                              <Switch
                                id={flatId}
                                checked={target.flat}
                                onCheckedChange={(checked) =>
                                  updateTarget(index, { flat: checked })
                                }
                              />
                              <Label
                                htmlFor={flatId}
                                className="cursor-pointer text-xs font-normal"
                              >
                                单源直接平铺到目标目录
                              </Label>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">自动定时同步</div>
                    <div className="text-xs text-muted-foreground">
                      由后台服务定时执行单向增量备份，关闭浏览器或手机网页后照常运行。
                    </div>
                  </div>
                  <Switch
                    checked={autoEnabled}
                    onCheckedChange={setAutoEnabled}
                    aria-label="启用自动同步"
                  />
                </div>

                {autoEnabled ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {FILE_SYNC_INTERVAL_PRESETS.map((preset) => (
                      <Button
                        key={preset.minutes}
                        type="button"
                        size="sm"
                        variant={
                          intervalMinutes === String(preset.minutes)
                            ? "secondary"
                            : "outline"
                        }
                        onClick={() =>
                          setIntervalMinutes(String(preset.minutes))
                        }
                      >
                        {preset.label}
                      </Button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <Input
                        aria-label="自定义同步间隔分钟数"
                        className="w-20"
                        type="number"
                        min={5}
                        max={10080}
                        value={intervalMinutes}
                        onChange={(event) =>
                          setIntervalMinutes(event.target.value)
                        }
                      />
                      <span className="text-xs text-muted-foreground">
                        分钟
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </ScrollArea>

          <DialogFooter className="border-t px-5 py-3">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "保存中…" : editingSpace ? "保存修改" : "创建空间"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>

      <DirectoryPickerDialog
        open={picker !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPicker(null)
        }}
        hostId={picker?.hostId ?? LOCAL_HOST_ID}
        hostName={hostNameOf(picker?.hostId ?? LOCAL_HOST_ID)}
        initialPath={picker?.path ?? "/"}
        title={
          picker?.kind === "source" ? "选择主电脑源目录" : "选择备份目标目录"
        }
        onSelect={(selectedPath) => {
          if (!picker) return
          if (picker.kind === "source") {
            const current = sourceDirs[picker.index]
            const patch: Partial<FileSyncSourceDir> = { path: selectedPath }
            if (current && !current.name.trim()) {
              patch.name = deriveDirName(selectedPath)
            }
            updateSource(picker.index, patch)
          } else {
            updateTarget(picker.index, { path: selectedPath })
          }
        }}
      />
    </>
  )
}

export const SpaceFormDialog = ({
  open,
  onOpenChange,
  hosts,
  editingSpace,
  submitting,
  onSubmit,
}: SpaceFormDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    {open ? (
      <SpaceFormBody
        key={editingSpace?.id ?? "new"}
        hosts={hosts}
        editingSpace={editingSpace}
        submitting={submitting}
        onClose={() => onOpenChange(false)}
        onSubmit={onSubmit}
      />
    ) : null}
  </Dialog>
)
