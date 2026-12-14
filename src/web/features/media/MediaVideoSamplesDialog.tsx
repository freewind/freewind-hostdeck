import { ActionButton } from "@web/components/custom/ActionButton"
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
import { Switch } from "@web/components/ui/switch"
import { useState } from "react"

export type MediaVideoSamplesFormValues = {
  count: number
  maxWidth: number | null
  overwrite: boolean
}

type MediaVideoSamplesDialogProps = {
  open: boolean
  title: string
  dirPath: string
  busy?: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (values: MediaVideoSamplesFormValues) => Promise<void>
}

export const MediaVideoSamplesDialog = ({
  open,
  title,
  dirPath,
  busy = false,
  onOpenChange,
  onConfirm,
}: MediaVideoSamplesDialogProps) => {
  const [countInput, setCountInput] = useState("12")
  const [maxWidthInput, setMaxWidthInput] = useState("")
  const [overwrite, setOverwrite] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const handleOpenChange = (nextOpen: boolean) => {
    setErrorText(null)
    onOpenChange(nextOpen)
  }

  const handleSubmit = async () => {
    const count = Number(countInput.trim())
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      setErrorText("样图张数必须为 1~100 的整数")
      return
    }
    const trimmedWidth = maxWidthInput.trim()
    let maxWidth: number | null = null
    if (trimmedWidth.length > 0) {
      const parsed = Number(trimmedWidth)
      if (!Number.isInteger(parsed) || parsed < 64 || parsed > 7680) {
        setErrorText("最大宽度必须为 64~7680 的整数，或留空保持原分辨率")
        return
      }
      maxWidth = parsed
    }
    setErrorText(null)
    await onConfirm({ count, maxWidth, overwrite })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>生成视频样图</DialogTitle>
          <DialogDescription>
            递归扫描目录内的视频并按等分时间点生成 PNG 样图：单视频目录直接生成{" "}
            <code className="font-mono text-[11px]">Sample-1.png</code>…；
            多视频目录会先新建同名子目录并移入视频后再生成。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1 rounded-md border bg-muted/40 p-2.5 text-xs">
            <div className="font-medium break-all">{title}</div>
            <div className="font-mono text-[11px] text-muted-foreground break-all">
              {dirPath}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="video-samples-count">每个视频样图张数</Label>
              <Input
                id="video-samples-count"
                type="number"
                min={1}
                max={100}
                value={countInput}
                disabled={busy}
                onChange={(e) => {
                  setErrorText(null)
                  setCountInput(e.target.value)
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="video-samples-max-width">最大宽度（像素）</Label>
              <Input
                id="video-samples-max-width"
                type="number"
                min={64}
                max={7680}
                placeholder="保持原分辨率"
                value={maxWidthInput}
                disabled={busy}
                onChange={(e) => {
                  setErrorText(null)
                  setMaxWidthInput(e.target.value)
                }}
              />
            </div>
          </div>

          <label
            htmlFor="video-samples-overwrite"
            className="flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs select-none"
          >
            <div className="space-y-0.5">
              <div className="font-medium">覆盖已有样图</div>
              <div className="text-muted-foreground">
                默认跳过已存在的非空 Sample-*.png
              </div>
            </div>
            <Switch
              id="video-samples-overwrite"
              checked={overwrite}
              disabled={busy}
              onCheckedChange={setOverwrite}
            />
          </label>

          {errorText ? (
            <p role="alert" className="text-xs text-destructive">
              {errorText}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => handleOpenChange(false)}
          >
            取消
          </Button>
          <ActionButton
            type="button"
            busy={busy}
            busyLabel="提交中…"
            onClick={() => void handleSubmit()}
          >
            开始生成
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
