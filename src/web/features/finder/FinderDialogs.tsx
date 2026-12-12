import { Button } from "@web/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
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
        <Label htmlFor="finder-name-input">名称</Label>
        <Input
          id="finder-name-input"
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

export const FinderNameDialog = ({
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
        <Label htmlFor="finder-dest-input">目标目录路径</Label>
        <Input
          id="finder-dest-input"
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

export const FinderTransferDialog = ({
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

type DeleteDialogProps = {
  open: boolean
  names: string[]
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}

export const FinderDeleteDialog = ({
  open,
  names,
  busy,
  onClose,
  onConfirm,
}: DeleteDialogProps) => (
  <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>永久删除 {names.length} 项？</DialogTitle>
        <DialogDescription>
          将从磁盘永久删除以下项目，此操作无法撤销：
        </DialogDescription>
      </DialogHeader>
      <ul className="max-h-40 space-y-1 overflow-y-auto rounded-md border bg-muted/40 p-2.5 text-xs">
        {names.map((name) => (
          <li key={name} className="truncate font-mono">
            {name}
          </li>
        ))}
      </ul>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "删除中…" : "永久删除"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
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
            size="xs"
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

export const FinderGoToFolderDialog = ({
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
