import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { fetchDirectory } from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import { ArrowUp, Folder, HardDrive } from "lucide-react"
import { useState } from "react"

type DirectoryPickerDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  hostId: string
  hostName: string
  initialPath: string
  title?: string
  onSelect: (selectedPath: string) => void
}

const getParentPath = (current: string): string => {
  const trimmed = current.trim()
  if (!trimmed || trimmed === "/") return "/"
  const clean = trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed
  const idx = clean.lastIndexOf("/")
  return idx <= 0 ? "/" : clean.slice(0, idx)
}

const DirectoryPickerBody = ({
  hostId,
  hostName,
  initialPath,
  title,
  onClose,
  onSelect,
}: {
  hostId: string
  hostName: string
  initialPath: string
  title: string
  onClose: () => void
  onSelect: (selectedPath: string) => void
}) => {
  const startPath = initialPath.trim() || "/"
  const [currentPath, setCurrentPath] = useState(startPath)
  const [draftPath, setDraftPath] = useState(startPath)

  const dirQuery = useQuery({
    queryKey: ["file-sync", "dir-picker", hostId, currentPath],
    queryFn: () => fetchDirectory(currentPath, hostId),
    enabled: Boolean(hostId),
    retry: false,
  })

  const subDirs = (dirQuery.data?.entries ?? []).filter(
    (entry) => entry.kind === "dir"
  )
  const resolvedPath = dirQuery.data?.path ?? currentPath

  const navigateTo = (target: string): void => {
    const next = target.trim() || "/"
    setCurrentPath(next)
    setDraftPath(next)
  }

  return (
    <DialogContent className="flex max-h-[85dvh] flex-col gap-3 sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          主机：{hostName}。进入目标文件夹后点击「选择此目录」。
        </DialogDescription>
      </DialogHeader>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon-md"
          aria-label="返回上级目录"
          disabled={resolvedPath === "/"}
          onClick={() => navigateTo(getParentPath(resolvedPath))}
        >
          <ArrowUp />
        </Button>
        <Input
          aria-label="目录路径"
          value={draftPath}
          placeholder="/Volumes/..."
          onChange={(event) => setDraftPath(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              navigateTo(draftPath)
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => navigateTo(draftPath)}
        >
          前往
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {["/", "/Volumes", "/mnt", "/data", "/home"].map((preset) => (
          <Button
            key={preset}
            type="button"
            variant={resolvedPath === preset ? "secondary" : "ghost"}
            size="sm"
            onClick={() => navigateTo(preset)}
          >
            <HardDrive />
            {preset}
          </Button>
        ))}
      </div>

      <ScrollArea className="h-72 rounded-md border">
        <div className="p-2">
          {dirQuery.isPending ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Spinner />
              正在读取目录…
            </div>
          ) : dirQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                无法读取目录：{describeError(dirQuery.error)}
              </AlertDescription>
            </Alert>
          ) : subDirs.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              此目录下没有子文件夹，可直接选择当前目录。
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {subDirs.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent"
                  onClick={() => navigateTo(entry.path)}
                >
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{entry.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </ScrollArea>

      <DialogFooter className="gap-2 sm:justify-between">
        <div className="min-w-0 truncate text-xs text-muted-foreground">
          当前：{resolvedPath}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button
            type="button"
            onClick={() => {
              onSelect(resolvedPath)
              onClose()
            }}
          >
            选择此目录
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  )
}

export const DirectoryPickerDialog = ({
  open,
  onOpenChange,
  hostId,
  hostName,
  initialPath,
  title = "选择目录",
  onSelect,
}: DirectoryPickerDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    {open ? (
      <DirectoryPickerBody
        key={`${hostId}:${initialPath}`}
        hostId={hostId}
        hostName={hostName}
        initialPath={initialPath}
        title={title}
        onClose={() => onOpenChange(false)}
        onSelect={onSelect}
      />
    ) : null}
  </Dialog>
)
