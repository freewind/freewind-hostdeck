import { Progress } from "@freewind-ui/primitives/progress"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { formatBytes } from "@shared/format"
import { createSpeedMeter, formatTransferSpeed } from "@shared/transfer-speed"

export type UploadProgressState = {
  /** 当前正在上传的文件名。 */
  fileName: string
  /** 当前文件序号（1-based）。 */
  fileIndex: number
  /** 本批次文件总数。 */
  fileCount: number
  /** 本批次累计已上传字节数。 */
  loaded: number
  /** 本批次总字节数；无法确定时为 null。 */
  total: number | null
  /** 实时传输速率（B/s）；样本不足时为 null。 */
  bytesPerSecond: number | null
  /** 可选的目标说明（例如主机名）。 */
  label?: string
}

/**
 * 批量上传进度与实时速率跟踪器。
 * 多个文件共享同一滑动窗口，避免每切换一个文件速率都掉回 0。
 */
export const createBatchUploadTracker = (
  files: readonly File[],
  onUpdate: (state: UploadProgressState) => void,
  options?: { label?: string; throttleMs?: number }
) => {
  const throttleMs = options?.throttleMs ?? 120
  const speedMeter = createSpeedMeter()
  const totalBytes = files.reduce(
    (sum, file) => sum + Math.max(0, file.size),
    0
  )
  const total = totalBytes > 0 ? totalBytes : null
  let completedBytes = 0
  let lastEmitMs = 0
  let lastSpeed: number | null = null

  const startFile = (file: File, index: number) => {
    lastEmitMs = Date.now()
    onUpdate({
      fileName: file.name,
      fileIndex: index + 1,
      fileCount: files.length,
      loaded: completedBytes,
      total,
      bytesPerSecond: lastSpeed,
      label: options?.label,
    })

    return {
      onProgress: (progress: { loaded: number; total: number }) => {
        const now = Date.now()
        const loaded = completedBytes + progress.loaded
        const measured = speedMeter.record(loaded, now)
        if (measured !== null) lastSpeed = measured
        const finished = progress.total > 0 && progress.loaded >= progress.total
        if (!finished && now - lastEmitMs < throttleMs) return
        lastEmitMs = now
        onUpdate({
          fileName: file.name,
          fileIndex: index + 1,
          fileCount: files.length,
          loaded,
          total,
          bytesPerSecond: lastSpeed,
          label: options?.label,
        })
      },
      finishFile: () => {
        completedBytes += Math.max(0, file.size)
        const now = Date.now()
        const measured = speedMeter.record(completedBytes, now)
        if (measured !== null) lastSpeed = measured
        lastEmitMs = now
        onUpdate({
          fileName: file.name,
          fileIndex: index + 1,
          fileCount: files.length,
          loaded: completedBytes,
          total,
          bytesPerSecond: lastSpeed,
          label: options?.label,
        })
      },
    }
  }

  return { startFile }
}

/**
 * 统一的上传进度条（桌面与手机共用）：展示文件名、进度、已传体积与实时速度。
 */
export const UploadProgressBar = ({
  progress,
  className = "",
}: {
  progress: UploadProgressState
  className?: string
}) => {
  const ratio =
    progress.total !== null && progress.total > 0
      ? Math.min(100, (progress.loaded / progress.total) * 100)
      : null
  const speedText =
    progress.bytesPerSecond !== null
      ? formatTransferSpeed(progress.bytesPerSecond)
      : null

  return (
    <div
      data-slot="upload-progress-bar"
      className={`flex shrink-0 flex-col gap-1 border-b bg-primary/5 px-3 py-2 text-xs ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <Spinner decorative className="size-3.5 shrink-0 text-primary" />
          <span className="shrink-0 font-medium">
            {progress.label ? `上传到 ${progress.label}` : "正在上传"}
          </span>
          {progress.fileCount > 1 ? (
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {progress.fileIndex}/{progress.fileCount}
            </span>
          ) : null}
          <span
            className="truncate font-mono text-[11px] text-muted-foreground"
            title={progress.fileName}
          >
            {progress.fileName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2 tabular-nums">
          <span className="text-muted-foreground">
            {progress.total !== null
              ? `${formatBytes(progress.loaded)} / ${formatBytes(progress.total)}`
              : formatBytes(progress.loaded)}
          </span>
          {speedText ? (
            <span className="font-medium text-primary">{speedText}</span>
          ) : null}
        </div>
      </div>
      <Progress value={ratio} className="h-1.5" />
    </div>
  )
}
