import { Button } from "@web/components/ui/button"
import { cn } from "@web/lib/utils"
import { RefreshCw } from "lucide-react"
import {
  type ComponentProps,
  type ReactNode,
  useRef,
  useSyncExternalStore,
} from "react"

const RING_SIZE = 14
const RING_STROKE = 1.75
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const TICK_INTERVAL_MS = 100

/**
 * 共享倒计时时钟：仅在至少有一个自动刷新按钮订阅时运行定时器，
 * 全部卸载或全部处于手动/暂停态时自动停表。
 */
const clockListeners = new Set<() => void>()
let clockTimer: number | null = null

const subscribeClock = (listener: () => void): (() => void) => {
  clockListeners.add(listener)
  if (clockTimer === null) {
    clockTimer = window.setInterval(() => {
      for (const item of clockListeners) item()
    }, TICK_INTERVAL_MS)
  }
  return () => {
    clockListeners.delete(listener)
    if (clockListeners.size === 0 && clockTimer !== null) {
      window.clearInterval(clockTimer)
      clockTimer = null
    }
  }
}

const subscribeNoop = (): (() => void) => () => {}

const getClockNow = (): number => Date.now()
const getServerNow = (): number => 0

export type RefreshCountdown = {
  remainingMs: number
  remainingSeconds: number
  /** 剩余比例，范围 [0, 1]：1 表示刚刷新完，0 表示即将触发下次刷新。 */
  progress: number
}

/** 计算距离下次自动刷新的倒计时与进度比例。 */
export const computeRefreshCountdown = (
  nowMs: number,
  anchorMs: number,
  intervalMs: number
): RefreshCountdown => {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    return { remainingMs: 0, remainingSeconds: 0, progress: 0 }
  }
  const elapsed = Math.max(0, nowMs - anchorMs)
  const remainingMs = Math.max(0, intervalMs - elapsed)
  const progress = Math.max(0, Math.min(1, remainingMs / intervalMs))
  const remainingSeconds = remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000)
  return { remainingMs, remainingSeconds, progress }
}

const isIconOnlySize = (size: ComponentProps<typeof Button>["size"]): boolean =>
  size === "icon" ||
  size === "icon-xs" ||
  size === "icon-sm" ||
  size === "icon-lg"

export type RefreshButtonProps = Omit<
  ComponentProps<typeof Button>,
  "onClick" | "children"
> & {
  /** 点击触发手动刷新。 */
  onRefresh: () => void
  /** 是否正在刷新中。 */
  refreshing?: boolean
  /** 按钮文字；传 null 或 icon 尺寸时仅显示图标/进度圈。默认 "刷新"。 */
  label?: ReactNode | null
  /**
   * 自动刷新周期（毫秒）。
   * 传正数且未暂停时，刷新完成后显示圆形进度圈和剩余秒数。
   */
  autoRefreshIntervalMs?: number | null
  /** 最近一次刷新完成的时间戳（毫秒，如 TanStack Query 的 dataUpdatedAt）。 */
  lastUpdatedAt?: number | null
  /** 是否暂停自动刷新。 */
  paused?: boolean
}

const CountdownRing = (props: { progress: number }) => {
  const dashOffset = RING_CIRCUMFERENCE * (1 - props.progress)
  return (
    <svg
      width={RING_SIZE}
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.22}
        strokeWidth={RING_STROKE}
      />
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={RING_STROKE}
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * 统一刷新按钮：
 * - 纯手动模式：显示刷新图标与文案，刷新中旋转。
 * - 自动模式：传入 `autoRefreshIntervalMs`（未暂停）后，每次刷新完成会显示倒计时进度圈和剩余秒数。
 */
export const RefreshButton = ({
  onRefresh,
  refreshing = false,
  label = "刷新",
  autoRefreshIntervalMs = null,
  lastUpdatedAt = null,
  paused = false,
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
  const autoActive = intervalMs !== null && !paused && !refreshing

  // 仅在自动模式且未处于刷新中时订阅共享时钟。
  const nowMs = useSyncExternalStore(
    autoActive ? subscribeClock : subscribeNoop,
    getClockNow,
    getServerNow
  )

  const wasRefreshingRef = useRef(refreshing)
  const fallbackAnchorRef = useRef<number>(nowMs)
  if (wasRefreshingRef.current && !refreshing) {
    fallbackAnchorRef.current = nowMs
  }
  wasRefreshingRef.current = refreshing

  const hasExternalAnchor =
    typeof lastUpdatedAt === "number" &&
    Number.isFinite(lastUpdatedAt) &&
    lastUpdatedAt > 0
  const anchorMs = hasExternalAnchor ? lastUpdatedAt : fallbackAnchorRef.current

  const countdown =
    autoActive && intervalMs !== null
      ? computeRefreshCountdown(nowMs, anchorMs, intervalMs)
      : null

  const iconOnly = isIconOnlySize(size) || label === null
  const computedTitle =
    title ??
    (countdown !== null
      ? `${countdown.remainingSeconds} 秒后自动刷新，点击立即刷新`
      : iconOnly
        ? "刷新"
        : undefined)
  const computedAriaLabel =
    ariaLabel ??
    (countdown !== null
      ? `刷新（${countdown.remainingSeconds} 秒后自动刷新）`
      : iconOnly
        ? "刷新"
        : undefined)

  return (
    <Button
      {...props}
      type={props.type ?? "button"}
      size={size}
      variant={variant}
      disabled={disabled}
      aria-busy={refreshing || undefined}
      title={computedTitle}
      aria-label={computedAriaLabel}
      className={cn(className)}
      onClick={onRefresh}
    >
      {countdown !== null ? (
        <CountdownRing progress={countdown.progress} />
      ) : (
        <RefreshCw
          aria-hidden="true"
          className={cn(refreshing && "animate-spin")}
        />
      )}
      {iconOnly ? null : (
        <>
          <span>{label}</span>
          {countdown !== null ? (
            <span
              data-slot="refresh-countdown"
              className="min-w-[2.2ch] text-left text-[0.6875rem] font-normal text-muted-foreground tabular-nums"
            >
              {countdown.remainingSeconds}s
            </span>
          ) : null}
        </>
      )}
    </Button>
  )
}
