import { Button } from "@web/components/ui/button"
import { cn } from "@web/lib/utils"
import { Check, RefreshCw } from "lucide-react"
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react"

const DIAL_SIZE = 16
const DIAL_CENTER = DIAL_SIZE / 2
const DIAL_STROKE = 1.6
const DIAL_RADIUS = (DIAL_SIZE - DIAL_STROKE) / 2 - 0.3
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS
const HAND_LENGTH = 4.3
const TICK_INTERVAL_MS = 100
const SHORT_DONE_MS = 500
const LONG_DONE_MS = 800

const DIAL_TICKS = [0, 90, 180, 270]

/**
 * 共享低频状态时钟：仅驱动文案秒数和 `done` 态自动收尾。
 * 连续表盘动画由 ClockDial 内的 `requestAnimationFrame` 直接改 DOM ref 完成，不走 React 重渲染。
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

export type RefreshPhase =
  | "manual"
  | "idle"
  | "refreshing"
  | "done"
  | "waiting"
  | "due"

export type RefreshCountdown = {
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
    return { remainingMs: 0, remainingSeconds: 0, progress: 0 }
  }
  const elapsed = Math.max(0, nowMs - anchorMs)
  const remainingMs = Math.max(0, intervalMs - elapsed)
  const progress = Math.max(0, Math.min(1, elapsed / intervalMs))
  const remainingSeconds = remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000)
  return { remainingMs, remainingSeconds, progress }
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

const handEndpoint = (progress: number): { x: number; y: number } => {
  const angle = Math.max(0, Math.min(1, progress)) * Math.PI * 2
  return {
    x: DIAL_CENTER + Math.sin(angle) * HAND_LENGTH,
    y: DIAL_CENTER - Math.cos(angle) * HAND_LENGTH,
  }
}

type ClockDialProps = {
  /** 初始进度，用于首帧与静止状态（如 due 满圈）。 */
  progress: number
  /** 为 null 时静止渲染；传入有效值时使用 rAF 按 60fps 顺滑推进。 */
  anchorMs: number | null
  intervalMs: number | null
}

const applyDialElements = (
  arc: SVGCircleElement | null,
  hand: SVGLineElement | null,
  value: number
) => {
  const clamped = Math.max(0, Math.min(1, value))
  const offset = DIAL_CIRCUMFERENCE * (1 - clamped)
  if (arc) {
    arc.style.strokeDashoffset = String(offset)
  }
  if (hand) {
    const end = handEndpoint(clamped)
    hand.setAttribute("x2", String(end.x))
    hand.setAttribute("y2", String(end.y))
  }
}

const bindClockDialLoop = (
  arc: SVGCircleElement | null,
  hand: SVGLineElement | null,
  anchorMs: number | null,
  intervalMs: number | null,
  progress: number
): (() => void) => {
  if (anchorMs === null || intervalMs === null || intervalMs <= 0) {
    applyDialElements(arc, hand, progress)
    return () => {}
  }
  let rafId = 0
  const frame = () => {
    const elapsed = Math.max(0, Date.now() - anchorMs)
    const next = Math.min(1, elapsed / intervalMs)
    applyDialElements(arc, hand, next)
    if (next < 1) {
      rafId = window.requestAnimationFrame(frame)
    }
  }
  frame()
  return () => window.cancelAnimationFrame(rafId)
}

/**
 * 迷你时钟/仪表盘进度指示器：
 * - 带 12/3/6/9 点刻度、顺时针填充弧线与旋转表针；
 * - 通过 `requestAnimationFrame` 直接更新 SVG 属性，不引发 React 逐帧重渲染。
 */
const ClockDial = ({ progress, anchorMs, intervalMs }: ClockDialProps) => {
  const arcRef = useRef<SVGCircleElement | null>(null)
  const handRef = useRef<SVGLineElement | null>(null)

  useEffect(
    () =>
      bindClockDialLoop(
        arcRef.current,
        handRef.current,
        anchorMs,
        intervalMs,
        progress
      ),
    [anchorMs, intervalMs, progress]
  )

  const initialEnd = handEndpoint(progress)
  const initialOffset = DIAL_CIRCUMFERENCE * (1 - progress)

  return (
    <svg
      width={DIAL_SIZE}
      height={DIAL_SIZE}
      viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
      className="shrink-0 text-primary"
      aria-hidden="true"
    >
      <circle
        cx={DIAL_CENTER}
        cy={DIAL_CENTER}
        r={DIAL_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.18}
        strokeWidth={DIAL_STROKE}
      />
      {DIAL_TICKS.map((deg) => {
        const rad = (deg * Math.PI) / 180
        const outer = DIAL_RADIUS - 0.9
        const inner = DIAL_RADIUS - 2.1
        return (
          <line
            key={deg}
            x1={DIAL_CENTER + Math.sin(rad) * inner}
            y1={DIAL_CENTER - Math.cos(rad) * inner}
            x2={DIAL_CENTER + Math.sin(rad) * outer}
            y2={DIAL_CENTER - Math.cos(rad) * outer}
            stroke="currentColor"
            strokeOpacity={0.35}
            strokeWidth={0.9}
            strokeLinecap="round"
          />
        )
      })}
      <circle
        ref={arcRef}
        cx={DIAL_CENTER}
        cy={DIAL_CENTER}
        r={DIAL_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={DIAL_STROKE}
        strokeDasharray={DIAL_CIRCUMFERENCE}
        strokeDashoffset={initialOffset}
        strokeLinecap="round"
        transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}
      />
      <line
        ref={handRef}
        x1={DIAL_CENTER}
        y1={DIAL_CENTER}
        x2={initialEnd.x}
        y2={initialEnd.y}
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinecap="round"
      />
      <circle cx={DIAL_CENTER} cy={DIAL_CENTER} r={1.1} fill="currentColor" />
    </svg>
  )
}

export type RefreshButtonProps = Omit<
  ComponentProps<typeof Button>,
  "onClick" | "children"
> & {
  /** 点击触发手动刷新。 */
  onRefresh: () => void
  /** 是否正在刷新中。 */
  refreshing?: boolean
  /** 按钮文字；传 null 或 icon 尺寸时仅显示图标/表盘。默认 "刷新"。 */
  label?: ReactNode | null
  /**
   * 自动刷新周期（毫秒）。
   * 传正数且未暂停时，右侧展示平滑表盘倒计时、刷新中与已更新三个状态。
   */
  autoRefreshIntervalMs?: number | null
  /** 最近一次刷新完成的时间戳（毫秒，如 TanStack Query 的 dataUpdatedAt）。 */
  lastUpdatedAt?: number | null
  /** 是否暂停自动刷新。 */
  paused?: boolean
}

/**
 * 统一刷新按钮：
 * - 等待态（waiting）：60fps 时钟表盘顺时针走完一圈 + `Ns后`；
 * - 刷新态（refreshing）：旋转刷新图标 + `刷新中`；
 * - 完成态（done）：仅在刷新真正成功后短暂显示绿色 `✓` + `已更新`；
 * - 到点态（due）：满格表盘 + `待刷新`，不卡在空圈 `0s`。
 */
export const RefreshButton = ({
  onRefresh,
  refreshing = false,
  label = "刷新",
  autoRefreshIntervalMs = null,
  lastUpdatedAt,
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
  const autoEnabled = intervalMs !== null && !paused
  const needsClock = autoEnabled || refreshing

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

  // 判断“刚刷新完成”：传入了 lastUpdatedAt 时仅在其真正前进为新时间戳时触发，避免失败也误闪成功。
  const currentUpdatedAt =
    typeof lastUpdatedAt === "number" &&
    Number.isFinite(lastUpdatedAt) &&
    lastUpdatedAt > 0
      ? lastUpdatedAt
      : null

  const currentNowSnapshot = Date.now()
  if (lastUpdatedAt !== undefined) {
    if (
      currentUpdatedAt !== null &&
      currentUpdatedAt !== prevUpdatedAtRef.current
    ) {
      prevUpdatedAtRef.current = currentUpdatedAt
      completedAtRef.current = currentNowSnapshot
    }
  } else if (prevRefreshingRef.current && !refreshing) {
    completedAtRef.current = currentNowSnapshot
    fallbackAnchorRef.current = currentNowSnapshot
  }
  prevRefreshingRef.current = refreshing

  const doneWindowMs = doneFlashDurationMs(intervalMs)
  const inDoneWindow =
    completedAtRef.current !== null &&
    currentNowSnapshot - completedAtRef.current < doneWindowMs

  const nowMs = useSyncExternalStore(
    needsClock || inDoneWindow ? subscribeClock : subscribeNoop,
    getClockNow,
    getServerNow
  )

  const anchorMs =
    lastUpdatedAt === undefined ? fallbackAnchorRef.current : currentUpdatedAt

  const { phase, countdown } = deriveRefreshPhase({
    nowMs,
    refreshing,
    autoEnabled,
    intervalMs,
    anchorMs,
    completedAtMs: completedAtRef.current,
  })

  const iconOnly = isIconOnlySize(size) || label === null
  const baseLabelText = typeof label === "string" ? label : "刷新"
  const computedTitle =
    title ??
    (phase === "waiting" && countdown !== null
      ? `${countdown.remainingSeconds} 秒后自动刷新，点击立即刷新`
      : phase === "refreshing"
        ? "正在刷新数据…"
        : phase === "done"
          ? "已刷新"
          : phase === "due"
            ? "即将自动刷新，点击立即刷新"
            : iconOnly
              ? "刷新"
              : undefined)
  const computedAriaLabel =
    ariaLabel ??
    (phase === "waiting" && countdown !== null
      ? `${baseLabelText}（${countdown.remainingSeconds} 秒后自动刷新）`
      : phase === "refreshing"
        ? `${baseLabelText}（刷新中）`
        : phase === "done"
          ? `${baseLabelText}（已更新）`
          : phase === "due"
            ? `${baseLabelText}（待刷新）`
            : iconOnly
              ? "刷新"
              : undefined)

  const showAutoStatus = !iconOnly && autoEnabled && phase !== "idle"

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
      {iconOnly && (phase === "waiting" || phase === "due") ? (
        <ClockDial
          progress={phase === "due" ? 1 : (countdown?.progress ?? 0)}
          anchorMs={phase === "waiting" ? anchorMs : null}
          intervalMs={phase === "waiting" ? intervalMs : null}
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
        <>
          <span>{label}</span>
          {showAutoStatus ? (
            <span
              data-slot="refresh-status"
              data-phase={phase}
              className="ml-0.5 inline-flex min-w-[4.75rem] items-center justify-center gap-1 border-l border-border pl-1.5 text-[0.6875rem] font-normal text-muted-foreground tabular-nums"
            >
              {phase === "refreshing" ? (
                <span className="text-primary">刷新中</span>
              ) : phase === "done" ? (
                <span className="text-emerald-600 dark:text-emerald-400">
                  已更新
                </span>
              ) : phase === "due" ? (
                <>
                  <ClockDial progress={1} anchorMs={null} intervalMs={null} />
                  <span>待刷新</span>
                </>
              ) : (
                <>
                  <ClockDial
                    progress={countdown?.progress ?? 0}
                    anchorMs={anchorMs}
                    intervalMs={intervalMs}
                  />
                  <span>{countdown?.remainingSeconds ?? 0}s后</span>
                </>
              )}
            </span>
          ) : null}
        </>
      )}
    </Button>
  )
}
