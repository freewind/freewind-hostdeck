import { Button } from "@web/components/ui/button"
import { ButtonGroup } from "@web/components/ui/button-group"
import { cn } from "@web/lib/utils"
import { Check, Pause, Play, RefreshCw } from "lucide-react"
import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useRef,
  useSyncExternalStore,
} from "react"

const SHORT_DONE_MS = 500
const LONG_DONE_MS = 800
// r = 15.9155 时周长正好等于 100，便于直接用百分比驱动 stroke-dashoffset。
const RING_PATH =
  "M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"

const getServerNow = (): number => 0

export type RefreshPhase =
  | "manual"
  | "idle"
  | "refreshing"
  | "done"
  | "waiting"
  | "due"

export type RefreshCountdown = {
  elapsedMs: number
  remainingMs: number
  remainingSeconds: number
  /** 已过周期比例，范围 [0, 1]：0 表示刚刷新完，1 表示已走完一圈。 */
  progress: number
}

/** 计算距离下次自动刷新的倒计时与进度比例。 */
export const computeRefreshCountdown = (
  nowMs: number,
  anchorMs: number,
  intervalMs: number
): RefreshCountdown => {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    return { elapsedMs: 0, remainingMs: 0, remainingSeconds: 0, progress: 0 }
  }
  const elapsedMs = Math.max(0, nowMs - anchorMs)
  const remainingMs = Math.max(0, intervalMs - elapsedMs)
  const progress = Math.max(0, Math.min(1, elapsedMs / intervalMs))
  const remainingSeconds = remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000)
  return { elapsedMs, remainingMs, remainingSeconds, progress }
}

export const doneFlashDurationMs = (intervalMs: number | null): number =>
  intervalMs !== null && intervalMs <= 3000 ? SHORT_DONE_MS : LONG_DONE_MS

/** 纯函数：推导刷新按钮当前所处的生命周期阶段。 */
export const deriveRefreshPhase = (input: {
  nowMs: number
  refreshing: boolean
  autoEnabled: boolean
  intervalMs: number | null
  anchorMs: number | null
  completedAtMs: number | null
}): { phase: RefreshPhase; countdown: RefreshCountdown | null } => {
  if (input.refreshing) {
    return { phase: "refreshing", countdown: null }
  }
  const doneMs = doneFlashDurationMs(input.intervalMs)
  if (
    input.completedAtMs !== null &&
    input.nowMs - input.completedAtMs < doneMs
  ) {
    return { phase: "done", countdown: null }
  }
  if (!input.autoEnabled || input.intervalMs === null) {
    return { phase: "manual", countdown: null }
  }
  if (input.anchorMs === null) {
    return { phase: "idle", countdown: null }
  }
  const countdown = computeRefreshCountdown(
    input.nowMs,
    input.anchorMs,
    input.intervalMs
  )
  return countdown.remainingMs > 0
    ? { phase: "waiting", countdown }
    : { phase: "due", countdown }
}

const isIconOnlySize = (size: ComponentProps<typeof Button>["size"]): boolean =>
  size === "icon" ||
  size === "icon-xs" ||
  size === "icon-sm" ||
  size === "icon-lg"

/** 副动作按钮用同高度的 icon 尺寸，保证两段在 ButtonGroup 里对齐。 */
const pairedIconSize = (
  size: ComponentProps<typeof Button>["size"]
): ComponentProps<typeof Button>["size"] => {
  switch (size) {
    case "xs":
      return "icon-xs"
    case "sm":
      return "icon-sm"
    case "lg":
      return "icon-lg"
    case "icon-xs":
    case "icon-sm":
    case "icon-lg":
    case "icon":
      return size
    default:
      return "icon"
  }
}

/**
 * 紧凑型进度环：外圈用纯 CSS `@keyframes` 连续绘制（零 rAF / 零逐帧重渲染），
 * 环内不再叠加小号刷新图标，避免双图形叠在一起显得杂乱。
 */
const ProgressRingIcon = (props: {
  anchorMs: number | null
  intervalMs: number | null
  elapsedMs: number
  full?: boolean
  animate?: boolean
}) => (
  <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
    <svg viewBox="0 0 36 36" className="size-4 -rotate-90" aria-hidden="true">
      <path
        d={RING_PATH}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.18}
        strokeWidth={3.5}
      />
      {props.full ? (
        <path
          d={RING_PATH}
          fill="none"
          stroke="currentColor"
          strokeWidth={3.5}
          strokeDasharray="100"
          strokeDashoffset="0"
          className="text-primary"
        />
      ) : props.animate && props.intervalMs !== null ? (
        <path
          key={props.anchorMs ?? "ring"}
          d={RING_PATH}
          fill="none"
          stroke="currentColor"
          strokeWidth={3.5}
          strokeDasharray="100"
          strokeDashoffset="100"
          strokeLinecap="round"
          className="animate-refresh-ring text-primary"
          style={{
            animationDuration: `${props.intervalMs}ms`,
            animationDelay: `-${Math.min(props.elapsedMs, props.intervalMs)}ms`,
          }}
        />
      ) : null}
    </svg>
  </span>
)

export type RefreshButtonProps = Omit<
  ComponentProps<typeof Button>,
  "onClick" | "children"
> & {
  /** 点击触发手动刷新。 */
  onRefresh: () => void
  /** 是否正在刷新中。 */
  refreshing?: boolean
  /** 手动/默认按钮文字；传 null 或 icon 尺寸时仅显示图标/进度环。默认 "刷新"。 */
  label?: ReactNode | null
  /**
   * 自动刷新周期（毫秒）。
   * 传正数且未暂停时，用紧凑单一状态展示：`3s 后` / `刷新中` / `已更新` / `待刷新`。
   */
  autoRefreshIntervalMs?: number | null
  /** 最近一次刷新完成的时间戳（毫秒，如 TanStack Query 的 dataUpdatedAt）。 */
  lastUpdatedAt?: number | null
  /** 是否暂停自动刷新。 */
  paused?: boolean
  /**
   * 自动刷新的暂停/继续开关回调。
   * 传入且启用了自动刷新周期时，与主刷新按钮合并为左右双段合体按钮。
   */
  onTogglePaused?: () => void
}

/**
 * 统一刷新按钮：
 * - 去掉冗余双文案与竖线分隔，每个阶段只展示一个清晰状态；
 * - 进度环由纯 CSS `@keyframes` 驱动，主线程繁忙时依然顺滑；
 * - 文本倒计时只在整秒边界触发一次 `setTimeout` 更新。
 */
export const RefreshButton = ({
  onRefresh,
  refreshing = false,
  label = "刷新",
  autoRefreshIntervalMs = null,
  lastUpdatedAt,
  paused = false,
  onTogglePaused,
  size = "sm",
  variant = "outline",
  disabled,
  title,
  "aria-label": ariaLabel,
  className,
  ...props
}: RefreshButtonProps) => {
  const intervalMs =
    typeof autoRefreshIntervalMs === "number" &&
    Number.isFinite(autoRefreshIntervalMs) &&
    autoRefreshIntervalMs > 0
      ? autoRefreshIntervalMs
      : null
  const autoEnabled = intervalMs !== null && !paused

  const initialNowRef = useRef<number | null>(null)
  if (initialNowRef.current === null) {
    initialNowRef.current = Date.now()
  }

  const prevRefreshingRef = useRef(refreshing)
  const prevUpdatedAtRef = useRef<number | null>(
    typeof lastUpdatedAt === "number" && lastUpdatedAt > 0
      ? lastUpdatedAt
      : null
  )
  const completedAtRef = useRef<number | null>(null)
  const fallbackAnchorRef = useRef<number>(initialNowRef.current)

  const currentUpdatedAt =
    typeof lastUpdatedAt === "number" &&
    Number.isFinite(lastUpdatedAt) &&
    lastUpdatedAt > 0
      ? lastUpdatedAt
      : null

  const snapshotNow = Date.now()
  if (lastUpdatedAt !== undefined) {
    if (
      currentUpdatedAt !== null &&
      currentUpdatedAt !== prevUpdatedAtRef.current
    ) {
      prevUpdatedAtRef.current = currentUpdatedAt
      completedAtRef.current = snapshotNow
    }
  } else if (prevRefreshingRef.current && !refreshing) {
    completedAtRef.current = snapshotNow
    fallbackAnchorRef.current = snapshotNow
  }
  prevRefreshingRef.current = refreshing

  const anchorMs =
    lastUpdatedAt === undefined ? fallbackAnchorRef.current : currentUpdatedAt

  // 先用当前时间算一次阶段与下一次边界延迟，再精确注册单次 setTimeout。
  const preview = deriveRefreshPhase({
    nowMs: snapshotNow,
    refreshing,
    autoEnabled,
    intervalMs,
    anchorMs,
    completedAtMs: completedAtRef.current,
  })
  const doneMs = doneFlashDurationMs(intervalMs)
  const nextDelayMs =
    preview.phase === "done" && completedAtRef.current !== null
      ? Math.max(0, doneMs - (snapshotNow - completedAtRef.current))
      : preview.phase === "waiting" && preview.countdown !== null
        ? preview.countdown.remainingMs -
          (preview.countdown.remainingSeconds - 1) * 1000
        : null

  const tickNowRef = useRef<number>(snapshotNow)
  tickNowRef.current = snapshotNow

  // 只在下一个整秒边界或 done 窗口结束时触发一次更新，且 getSnapshot 在同一次 render 内保持稳定。
  const subscribeBoundary = useCallback(
    (onChange: () => void): (() => void) => {
      if (nextDelayMs === null) return () => {}
      const timer = window.setTimeout(
        () => {
          tickNowRef.current = Date.now()
          onChange()
        },
        Math.max(16, nextDelayMs)
      )
      return () => window.clearTimeout(timer)
    },
    [nextDelayMs]
  )
  const getTickSnapshot = useCallback(() => tickNowRef.current, [])

  const nowMs = useSyncExternalStore(
    subscribeBoundary,
    getTickSnapshot,
    getServerNow
  )

  const { phase, countdown } = deriveRefreshPhase({
    nowMs,
    refreshing,
    autoEnabled,
    intervalMs,
    anchorMs,
    completedAtMs: completedAtRef.current,
  })

  const iconOnly = isIconOnlySize(size) || label === null
  const displayLabel: ReactNode =
    phase === "refreshing" && autoEnabled
      ? "刷新中"
      : phase === "done" && autoEnabled
        ? "已更新"
        : phase === "waiting" && countdown !== null
          ? `${countdown.remainingSeconds}s 后`
          : phase === "due"
            ? "待刷新"
            : label

  const computedTitle =
    title ??
    (phase === "waiting" && countdown !== null
      ? `${countdown.remainingSeconds} 秒后自动刷新，点击立即刷新`
      : phase === "refreshing"
        ? "正在刷新…"
        : phase === "done"
          ? "已更新"
          : phase === "due"
            ? "等待发起下一次自动刷新，点击立即刷新"
            : iconOnly
              ? "刷新"
              : undefined)

  const computedAriaLabel =
    ariaLabel ??
    (phase === "waiting" && countdown !== null
      ? `立即刷新（${countdown.remainingSeconds} 秒后自动刷新）`
      : phase === "refreshing"
        ? "刷新中"
        : phase === "done"
          ? "已更新"
          : phase === "due"
            ? "待刷新，点击立即刷新"
            : iconOnly
              ? "刷新"
              : undefined)

  const mainButton = (
    <Button
      {...props}
      type={props.type ?? "button"}
      size={size}
      variant={variant}
      disabled={disabled}
      aria-busy={refreshing || undefined}
      title={computedTitle}
      aria-label={computedAriaLabel}
      data-phase={phase}
      className={cn(
        !iconOnly &&
          autoEnabled &&
          phase !== "idle" &&
          "min-w-[5rem] tabular-nums",
        className
      )}
      onClick={() => {
        // 刷新请求还在进行时忽略重复点击，避免叠发请求。
        if (phase === "refreshing") return
        onRefresh()
      }}
    >
      {phase === "waiting" || phase === "due" ? (
        <ProgressRingIcon
          anchorMs={anchorMs}
          intervalMs={intervalMs}
          elapsedMs={countdown?.elapsedMs ?? 0}
          full={phase === "due"}
          animate={phase === "waiting"}
        />
      ) : phase === "done" ? (
        <Check
          aria-hidden="true"
          className="text-emerald-600 dark:text-emerald-400"
        />
      ) : (
        <RefreshCw
          aria-hidden="true"
          className={cn(
            phase === "refreshing" &&
              "animate-spin text-primary motion-reduce:animate-none"
          )}
        />
      )}
      {iconOnly ? null : (
        <span
          className={cn(
            phase === "done" && "text-emerald-600 dark:text-emerald-400"
          )}
        >
          {displayLabel}
        </span>
      )}
    </Button>
  )

  if (intervalMs === null || onTogglePaused === undefined) {
    return mainButton
  }

  const pauseLabel = paused ? "继续自动刷新" : "暂停自动刷新"

  return (
    <ButtonGroup>
      {mainButton}
      <Button
        type="button"
        variant={variant}
        size={pairedIconSize(size)}
        aria-label={pauseLabel}
        title={pauseLabel}
        aria-pressed={paused}
        className={cn(paused && "bg-muted text-amber-600 dark:text-amber-400")}
        onClick={onTogglePaused}
      >
        {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      </Button>
    </ButtonGroup>
  )
}
