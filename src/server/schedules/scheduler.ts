import { logduck } from "@server/common/logduck/client"
import type { ScheduleRunner } from "./runner"
import type { ScheduleStore } from "./store"

const DEFAULT_TICK_INTERVAL_MS = 5_000

export class ScheduleScheduler {
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(
    private readonly store: ScheduleStore,
    private readonly runner: ScheduleRunner,
    private readonly tickIntervalMs = DEFAULT_TICK_INTERVAL_MS
  ) {}

  isRunning(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return
    const recovered = this.store.recoverStaleRuns()
    if (recovered > 0) {
      logduck.info(`定时任务启动恢复：已将 ${recovered} 条中断记录标为失败`, {
        tag: "schedules",
      })
    }
    this.timer = setInterval(() => {
      this.tick()
    }, this.tickIntervalMs)
    this.timer.unref()
  }

  tick(nowMs = Date.now()): number {
    if (this.ticking) return 0
    this.ticking = true
    try {
      const dueJobs = this.store.claimDueJobs(nowMs)
      for (const job of dueJobs) {
        this.runner.triggerJob(job, "scheduled")
      }
      return dueJobs.length
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logduck.error(`定时任务调度循环异常：${message}`, { tag: "schedules" })
      return 0
    } finally {
      this.ticking = false
    }
  }

  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
  }
}
