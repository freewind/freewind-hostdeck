import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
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
import { useState } from "react"

type NameDialogProps = {
  open: boolean
  title: string
  description: string
  initialValue: string
  confirmLabel: string
  busy: boolean
  onClose: () => void
  onConfirm: (value: string) => void
}

const NameForm = ({
  initialValue,
  confirmLabel,
  busy,
  onClose,
  onConfirm,
}: Pick<
  NameDialogProps,
  "initialValue" | "confirmLabel" | "busy" | "onClose" | "onConfirm"
>) => {
  const [value, setValue] = useState(initialValue)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = value.trim()
        if (trimmed) onConfirm(trimmed)
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="files-name-input">名称</Label>
        <Input
          id="files-name-input"
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="请输入名称"
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={busy || !value.trim()}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

export const FilesNameDialog = ({
  open,
  title,
  description,
  initialValue,
  confirmLabel,
  busy,
  onClose,
  onConfirm,
}: NameDialogProps) => (
  <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {open ? (
        <NameForm
          key={`${title}:${initialValue}`}
          initialValue={initialValue}
          confirmLabel={confirmLabel}
          busy={busy}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)

type TransferDialogProps = {
  open: boolean
  mode: "copy" | "move"
  names: string[]
  defaultDest: string
  busy: boolean
  onClose: () => void
  onConfirm: (destPath: string) => void
}

const TransferForm = ({
  label,
  defaultDest,
  busy,
  onClose,
  onConfirm,
}: {
  label: string
  defaultDest: string
  busy: boolean
  onClose: () => void
  onConfirm: (destPath: string) => void
}) => {
  const [dest, setDest] = useState(defaultDest)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (dest.trim()) onConfirm(dest.trim())
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="files-dest-input">目标目录路径</Label>
        <Input
          id="files-dest-input"
          autoFocus
          value={dest}
          onChange={(event) => setDest(event.target.value)}
          placeholder="/Users/..."
          className="font-mono text-xs"
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={busy || !dest.trim()}>
          确认{label}
        </Button>
      </DialogFooter>
    </form>
  )
}

export const FilesTransferDialog = ({
  open,
  mode,
  names,
  defaultDest,
  busy,
  onClose,
  onConfirm,
}: TransferDialogProps) => {
  const label = mode === "copy" ? "复制" : "移动"

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {label} {names.length} 项到目标目录
          </DialogTitle>
          <DialogDescription className="truncate">
            {names.slice(0, 3).join("、")}
            {names.length > 3 ? ` 等 ${names.length} 项` : ""}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <TransferForm
            key={`${mode}:${defaultDest}`}
            label={label}
            defaultDest={defaultDest}
            busy={busy}
            onClose={onClose}
            onConfirm={onConfirm}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

export type DeleteDialogState = {
  title: string
  description: string
  confirmLabel: string
  /** 默认 false（回收至废纸篓）；true 表示真实永久删除。 */
  permanent: boolean
  paths: string[]
  displayItems: { path: string; kind: "dir" | "file" }[]
}

type DeleteDialogProps = {
  state: DeleteDialogState | null
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}

/** 危险操作确认：按规范使用 AlertDialog，完整展示路径与类型，采用动作化按钮文案。 */
export const FilesDeleteDialog = ({
  state,
  busy,
  onClose,
  onConfirm,
}: DeleteDialogProps) => (
  <ConfirmMenu
    open={state !== null}
    onOpenChange={(next) => !next && onClose()}
    actionLabel={(
      state?.confirmLabel ?? (state?.permanent ? "永久删除" : "回收")
    ).replace(/^确认/, "")}
    variant="destructive"
    busy={busy}
    onConfirm={onConfirm}
  />
)

type GoToFolderDialogProps = {
  open: boolean
  currentPath: string
  homePath: string
  onClose: () => void
  onNavigate: (path: string) => void
}

const GoToFolderForm = ({
  currentPath,
  homePath,
  onClose,
  onNavigate,
}: Omit<GoToFolderDialogProps, "open">) => {
  const [input, setInput] = useState(currentPath)

  const quickPaths = [
    homePath,
    `${homePath}/Desktop`,
    `${homePath}/Documents`,
    `${homePath}/Downloads`,
    `${homePath}/workspace`,
    "/Applications",
    "/tmp",
    "/",
  ]

  const resolveHome = (raw: string): string => {
    const trimmed = raw.trim()
    if (trimmed === "~") return homePath
    if (trimmed.startsWith("~/")) return `${homePath}${trimmed.slice(1)}`
    return trimmed
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const target = resolveHome(input)
        if (target) {
          onNavigate(target)
          onClose()
        }
      }}
      className="flex flex-col gap-3"
    >
      <Input
        autoFocus
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder="~/workspace 或 /Applications"
        className="font-mono text-xs"
      />
      <div className="flex flex-wrap gap-1.5">
        {quickPaths.map((p) => (
          <Button
            key={p}
            type="button"
            variant="secondary"
            size="sm"
            className="font-mono text-[11px]"
            onClick={() => {
              onNavigate(p)
              onClose()
            }}
          >
            {p}
          </Button>
        ))}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={!input.trim()}>
          前往
        </Button>
      </DialogFooter>
    </form>
  )
}

export const FilesGoToFolderDialog = ({
  open,
  currentPath,
  homePath,
  onClose,
  onNavigate,
}: GoToFolderDialogProps) => (
  <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>前往文件夹</DialogTitle>
        <DialogDescription>
          输入绝对路径或以 ~ 开头的路径（快捷键 ⌘⇧G）
        </DialogDescription>
      </DialogHeader>
      {open ? (
        <GoToFolderForm
          key={currentPath}
          currentPath={currentPath}
          homePath={homePath}
          onClose={onClose}
          onNavigate={onNavigate}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
