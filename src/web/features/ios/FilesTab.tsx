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
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { IosDevice, IosFileEntry } from "@shared/api-contract"
import { buildIosFileDownloadUrl } from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import {
  ArrowUp,
  Download,
  File as FileIcon,
  Folder,
  FolderPlus,
  Link2,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react"
import { useRef, useState } from "react"
import {
  useActOnIosFile,
  useIosFileContent,
  useIosFiles,
  useSaveIosFileContent,
  useUploadIosFile,
} from "./queries"

type FilesTabProps = {
  device: IosDevice
  initialPath: string
  onPathChange: (next: string) => void
}

const joinPosix = (dir: string, name: string): string =>
  dir === "/" ? `/${name}` : `${dir.replace(/\/+$/, "")}/${name}`

export const FilesTab = ({
  device,
  initialPath,
  onPathChange,
}: FilesTabProps) => {
  const [pathDraft, setPathDraft] = useState(initialPath)
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null)
  const [editorDraft, setEditorDraft] = useState<string | null>(null)
  const [mkdirOpen, setMkdirOpen] = useState(false)
  const [mkdirName, setMkdirName] = useState("")
  const [renameTarget, setRenameTarget] = useState<IosFileEntry | null>(null)
  const [renameDraft, setRenameDraft] = useState("")
  const [deleteTarget, setDeleteTarget] = useState<IosFileEntry | null>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)

  const filesQuery = useIosFiles(device.id, initialPath, true)
  const contentQuery = useIosFileContent(device.id, activeFilePath)
  const saveMutation = useSaveIosFileContent(device.id)
  const actionMutation = useActOnIosFile(device.id)
  const uploadMutation = useUploadIosFile(device.id)

  const isRootless = device.jailbreakType === "rootless"
  const shortcuts = [
    { label: "mobile", path: "/var/mobile" },
    { label: "下载", path: "/var/mobile/Downloads" },
    { label: "相册 DCIM", path: "/var/mobile/Media/DCIM" },
    { label: "崩溃日志", path: "/var/mobile/Library/Logs/CrashReporter" },
    ...(isRootless ? [{ label: "/var/jb", path: "/var/jb" }] : []),
    {
      label: "APT 源",
      path: isRootless
        ? "/var/jb/etc/apt/sources.list.d"
        : "/etc/apt/sources.list.d",
    },
    { label: "应用 Bundle", path: "/var/containers/Bundle/Application" },
    { label: "root", path: "/var/root" },
  ]

  const navigateDir = (next: string) => {
    const clean = next.trim() || "/"
    setPathDraft(clean)
    onPathChange(clean)
  }

  const handleUploadChange = async (file: File | undefined) => {
    if (!file) return
    const targetPath = joinPosix(initialPath, file.name)
    await uploadMutation.mutateAsync({ targetPath, file })
    if (uploadInputRef.current) uploadInputRef.current.value = ""
  }

  const fileText =
    editorDraft !== null ? editorDraft : (contentQuery.data?.content ?? "")

  return (
    <div className="space-y-3">
      {/* 快捷路径 */}
      <div className="flex flex-wrap gap-1.5">
        {shortcuts.map((item) => (
          <Button
            key={item.path}
            size="sm"
            variant={initialPath === item.path ? "default" : "outline"}
            onClick={() => navigateDir(item.path)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {/* 地址栏与操作 */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="返回上级目录"
          disabled={!filesQuery.data?.parentPath}
          onClick={() => {
            if (filesQuery.data?.parentPath) {
              navigateDir(filesQuery.data.parentPath)
            }
          }}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <div className="min-w-[200px] flex-1">
          <Input
            size="sm"
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") navigateDir(pathDraft)
            }}
            className="font-mono"
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigateDir(pathDraft)}
        >
          前往
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setMkdirName("")
            setMkdirOpen(true)
          }}
        >
          <FolderPlus aria-hidden="true" />
          新建目录
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={uploadMutation.isPending}
          onClick={() => uploadInputRef.current?.click()}
        >
          <Upload aria-hidden="true" />
          上传
        </Button>
        <input
          ref={uploadInputRef}
          type="file"
          className="hidden"
          onChange={(e) => void handleUploadChange(e.target.files?.[0])}
        />
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="刷新目录"
          disabled={filesQuery.isFetching}
          onClick={() => void filesQuery.refetch()}
        >
          <RefreshCw
            className={filesQuery.isFetching ? "animate-spin" : ""}
            aria-hidden="true"
          />
        </Button>
      </div>

      {/* 主体：左目录，右文件编辑预览 */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card size="sm">
          <CardHeader className="pb-2">
            <CardTitle className="truncate font-mono text-xs">
              {filesQuery.data?.path ?? initialPath}（
              {filesQuery.data?.entries.length ?? 0} 项）
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {filesQuery.isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : filesQuery.isError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden="true" />
                <AlertDescription>
                  {describeError(filesQuery.error)}
                </AlertDescription>
              </Alert>
            ) : (filesQuery.data?.entries ?? []).length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                目录为空。
              </p>
            ) : (
              <div className="max-h-[500px] space-y-1 overflow-y-auto">
                {(filesQuery.data?.entries ?? []).map((entry) => {
                  const selected = activeFilePath === entry.path
                  return (
                    <div
                      key={entry.path}
                      className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs ${
                        selected
                          ? "border-primary bg-muted/60"
                          : "hover:bg-muted/40"
                      }`}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        onClick={() => {
                          if (entry.kind === "directory") {
                            navigateDir(entry.path)
                          } else {
                            setActiveFilePath(entry.path)
                            setEditorDraft(null)
                          }
                        }}
                      >
                        {entry.kind === "directory" ? (
                          <Folder className="size-4 shrink-0 text-amber-500" />
                        ) : entry.kind === "symlink" ? (
                          <Link2 className="size-4 shrink-0 text-sky-500" />
                        ) : (
                          <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate font-mono">{entry.name}</span>
                        <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
                          {entry.sizeBytes !== null
                            ? formatBytes(entry.sizeBytes)
                            : ""}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5">
                        {entry.kind === "file" ? (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`下载 ${entry.name}`}
                            render={
                              <a
                                href={buildIosFileDownloadUrl(
                                  device.id,
                                  entry.path
                                )}
                                download={entry.name}
                              />
                            }
                          >
                            <Download aria-hidden="true" />
                          </Button>
                        ) : null}
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`重命名 ${entry.name}`}
                          onClick={() => {
                            setRenameTarget(entry)
                            setRenameDraft(entry.name)
                          }}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`删除 ${entry.name}`}
                          onClick={() => setDeleteTarget(entry)}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="truncate font-mono text-xs">
                {activeFilePath ?? "选择左侧文件预览或编辑"}
              </CardTitle>
              {activeFilePath &&
              contentQuery.data &&
              !contentQuery.data.isBinary ? (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    render={
                      <a
                        href={buildIosFileDownloadUrl(
                          device.id,
                          activeFilePath
                        )}
                        download
                      />
                    }
                  >
                    <Download aria-hidden="true" />
                    下载
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      saveMutation.isPending ||
                      contentQuery.data.truncated ||
                      editorDraft === null
                    }
                    onClick={() => {
                      if (editorDraft === null) return
                      void saveMutation
                        .mutateAsync({
                          path: activeFilePath,
                          content: editorDraft,
                        })
                        .then(() => setEditorDraft(null))
                    }}
                  >
                    <Save aria-hidden="true" />
                    保存
                  </Button>
                </div>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {contentQuery.isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : contentQuery.isError ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {describeError(contentQuery.error)}
                </AlertDescription>
              </Alert>
            ) : contentQuery.data ? (
              contentQuery.data.isBinary ? (
                <div className="space-y-2 py-8 text-center text-xs text-muted-foreground">
                  <p>
                    二进制文件（{formatBytes(contentQuery.data.sizeBytes)}
                    ），请直接下载查看。
                  </p>
                  {activeFilePath ? (
                    <Button
                      size="sm"
                      variant="outline"
                      render={
                        <a
                          href={buildIosFileDownloadUrl(
                            device.id,
                            activeFilePath
                          )}
                          download
                        />
                      }
                    >
                      <Download aria-hidden="true" />
                      下载文件
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-2">
                  {contentQuery.data.truncated ? (
                    <Alert>
                      <AlertDescription className="text-xs">
                        文件超过 512 KB，仅展示前段内容，暂不支持在线保存。
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  <Textarea
                    value={fileText}
                    onChange={(e) => setEditorDraft(e.target.value)}
                    rows={20}
                    readOnly={contentQuery.data.truncated}
                    className="font-mono text-xs"
                  />
                </div>
              )
            ) : (
              <p className="py-12 text-center text-xs text-muted-foreground">
                点击左侧任意文本文件（如
                plist、sources、conf、log）即可直接编辑保存。
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 新建目录 */}
      <Dialog open={mkdirOpen} onOpenChange={setMkdirOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>新建目录</DialogTitle>
          </DialogHeader>
          <Input
            value={mkdirName}
            onChange={(e) => setMkdirName(e.target.value)}
            placeholder="目录名称"
            className="font-mono"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setMkdirOpen(false)}>
              取消
            </Button>
            <Button
              disabled={actionMutation.isPending || !mkdirName.trim()}
              onClick={() => {
                void actionMutation
                  .mutateAsync({
                    action: "mkdir",
                    path: joinPosix(initialPath, mkdirName.trim()),
                  })
                  .then(() => setMkdirOpen(false))
              }}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 重命名 */}
      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>重命名</DialogTitle>
          </DialogHeader>
          <Input
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            className="font-mono"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              取消
            </Button>
            <Button
              disabled={actionMutation.isPending || !renameDraft.trim()}
              onClick={() => {
                if (!renameTarget) return
                const nextPath = renameDraft.trim().startsWith("/")
                  ? renameDraft.trim()
                  : joinPosix(initialPath, renameDraft.trim())
                void actionMutation
                  .mutateAsync({
                    action: "rename",
                    fromPath: renameTarget.path,
                    toPath: nextPath,
                  })
                  .then(() => setRenameTarget(null))
              }}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              确认删除「{deleteTarget?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription className="font-mono text-xs break-all">
              {deleteTarget?.path}（不可恢复）
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) {
                  void actionMutation.mutateAsync({
                    action: "delete",
                    path: deleteTarget.path,
                  })
                  if (activeFilePath === deleteTarget.path) {
                    setActiveFilePath(null)
                    setEditorDraft(null)
                  }
                }
                setDeleteTarget(null)
              }}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
