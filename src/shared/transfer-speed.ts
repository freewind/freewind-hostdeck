import { formatBytes } from "./format"

/**
 * 传输速率格式化：0 或无效值固定返回 `0 B/s`，避免复用 `formatBytes(0)`
 * 得到没有单位的 `0/s`。
 */
export const formatTransferSpeed = (bytesPerSecond: number): string => {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    return "0 B/s"
  }
  return `${formatBytes(bytesPerSecond)}/s`
}

export type SpeedMeter = {
  /**
   * 喂入累计真实传输字节数，返回滑动窗口内的实时速率（B/s）。
   * 样本不足（首帧或窗口过短）时返回 null，避免局域网缓冲导致的假尖峰。
   */
  record: (transferredBytes: number, nowMs?: number) => number | null
  /** 清空采样窗口（例如切换阶段或重新开始一次拷贝）。 */
  reset: () => void
}

type SpeedSample = {
  timeMs: number
  bytes: number
}

/**
 * 滑动时间窗口速率测算器（前后端复用，纯函数零 IO）。
 *
 * - 仅接收「真实传输过的字节数」，调用方不要把跳过已存在文件的体积喂进来。
 * - 当传输停滞（字节数不再增长）超过窗口时长时，最老采样点会推进到平稳段，
 *   速率自然回落到 `0 B/s`，不会长期停留在历史峰值。
 */
export const createSpeedMeter = (options?: {
  windowMs?: number
  minSampleMs?: number
}): SpeedMeter => {
  const windowMs = options?.windowMs ?? 2000
  const minSampleMs = options?.minSampleMs ?? 150
  let samples: SpeedSample[] = []

  const reset = (): void => {
    samples = []
  }

  const record = (
    transferredBytes: number,
    nowMs = Date.now()
  ): number | null => {
    const safeBytes = Math.max(0, transferredBytes)
    const last = samples[samples.length - 1]
    if (!last || safeBytes < last.bytes || nowMs < last.timeMs) {
      samples = [{ timeMs: nowMs, bytes: safeBytes }]
      return null
    }
    if (nowMs === last.timeMs) {
      last.bytes = safeBytes
    } else {
      samples.push({ timeMs: nowMs, bytes: safeBytes })
    }

    // 保留窗口起点之前紧邻的一个基准点，避免窗口频繁收缩造成抖动
    while (samples.length > 2) {
      const nextOldest = samples[1]
      if (!nextOldest || nowMs - nextOldest.timeMs < windowMs) break
      samples.shift()
    }

    const oldest = samples[0]
    if (!oldest) return null
    const elapsedMs = nowMs - oldest.timeMs
    if (elapsedMs < minSampleMs) return null
    const deltaBytes = safeBytes - oldest.bytes
    return Math.max(0, (deltaBytes / elapsedMs) * 1000)
  }

  return { record, reset }
}

/**
 * 任务进度条上的新鲜度判断：如果后台任务超过阈值没有上报新进度，
 * 对字节传输阶段展示 `0 B/s`，避免界面一直停在停滞前的速度。
 */
export const resolveTaskSpeedText = (options: {
  status: string
  stage: string
  bytesPerSecond: number | null | undefined
  updatedAtSeconds: number
  nowSeconds?: number
  staleAfterSeconds?: number
}): string | null => {
  if (options.status !== "running") return null
  if (
    options.stage === "清点文件" ||
    options.stage === "完成" ||
    options.stage === "删除中" ||
    options.stage === "回收中"
  ) {
    return null
  }
  const speed = options.bytesPerSecond
  if (speed === null || speed === undefined || !Number.isFinite(speed)) {
    return null
  }
  const nowSeconds = options.nowSeconds ?? Date.now() / 1000
  const staleAfter = options.staleAfterSeconds ?? 4
  if (nowSeconds - options.updatedAtSeconds > staleAfter) {
    return "0 B/s"
  }
  return formatTransferSpeed(speed)
}
