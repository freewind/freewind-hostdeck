import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type { HostStore } from "@server/hosts/store"
import type {
  FileSyncRunRecord,
  FileSyncSpace,
  FileSyncTriggerSource,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { executeFileSyncSpace } from "./engine"
import { type FileSyncStore, getFileSyncStore } from "./store"

type ActiveRunEntry = {
  record: FileSyncRunRecord
  controller: AbortController
}

const DEFAULT_TICK_INTERVAL_MS = 15_000

export class FileSyncRuntime {
  private readonly activeRuns = new Map<string, ActiveRunEntry>()
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(
    readonly store: FileSyncStore,
    private readonly hostStore: HostStore,
    private readonly tickIntervalMs = DEFAULT_TICK_INTERVAL_MS
  ) {}

  isRunning(spaceId: string): boolean {
    return this.activeRuns.has(spaceId)
  }

  getActiveRun(spaceId: string): FileSyncRunRecord | null {
    return this.activeRuns.get(spaceId)?.record ?? null
  }

  triggerRun(options: {
    space: FileSyncSpace
    trigger: FileSyncTriggerSource
    targetId?: string
  }): FileSyncRunRecord {
    const { space, trigger, targetId } = options
    if (this.activeRuns.has(space.id)) {
      throw new PublicOperationError(409, `空间「${space.name}」正在同步中`)
    }
    if (targetId && !space.targets.some((item) => item.id === targetId)) {
      throw new PublicOperationError(404, "未找到指定的目标目录")
    }

    const record = this.store.createRun({
      space,
      trigger,
      targetId: targetId ?? null,
    })
    const controller = new AbortController()
    const entry: ActiveRunEntry = { record, controller }
    this.activeRuns.set(space.id, entry)

    void (async () => {
      try {
        const outcome = await executeFileSyncSpace({
          hostStore: this.hostStore,
          space,
          targetId,
          signal: controller.signal,
          onProgress: (counts, progress) => {
            entry.record = {
              ...entry.record,
              counts,
              progress,
            }
            this.store.updateRunProgress(record.id, counts, progress)
          },
        })
        const finishedAt = Date.now()
        this.store.finishRun({
          runId: record.id,
          spaceId: space.id,
          status: outcome.status,
          finishedAt,
          counts: outcome.counts,
          targetResults: outcome.targetResults,
          message: outcome.message,
          error: outcome.error,
        })
        this.store.markSpaceRunFinished(space.id, finishedAt)
      } catch (error) {
        const finishedAt = Date.now()
        const message = describeError(error)
        this.store.finishRun({
          runId: record.id,
          spaceId: space.id,
          status: controller.signal.aborted ? "cancelled" : "failed",
          finishedAt,
          counts: entry.record.counts,
          targetResults: [],
          message: controller.signal.aborted ? "同步已停止" : message,
          error: controller.signal.aborted ? null : message,
        })
        this.store.markSpaceRunFinished(space.id, finishedAt)
        logduck.error(`重要资料同步异常（${space.name}）：${message}`, {
          tag: "file-sync",
        })
      } finally {
        this.activeRuns.delete(space.id)
      }
    })()

    return record
  }

  cancelRun(spaceId: string): boolean {
    const entry = this.activeRuns.get(spaceId)
    if (!entry) return false
    entry.controller.abort()
    return true
  }

  startScheduler(): void {
    if (this.timer) return
    const recovered = this.store.recoverStaleRuns()
    if (recovered > 0) {
      logduck.info(
        `重要资料同步启动恢复：${recovered} 条中断记录标为结果未知`,
        {
          tag: "file-sync",
        }
      )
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
      const dueSpaces = this.store.claimDueAutoSpaces(nowMs)
      let started = 0
      for (const space of dueSpaces) {
        if (this.activeRuns.has(space.id)) continue
        try {
          this.triggerRun({ space, trigger: "auto" })
          started += 1
        } catch (error) {
          logduck.error(
            `自动同步触发失败（${space.name}）：${describeError(error)}`,
            { tag: "file-sync" }
          )
        }
      }
      return started
    } finally {
      this.ticking = false
    }
  }

  shutdown(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    for (const entry of this.activeRuns.values()) {
      entry.controller.abort()
    }
  }
}

export const createFileSyncRuntime = (
  hostStore: HostStore,
  store?: FileSyncStore
): FileSyncRuntime =>
  new FileSyncRuntime(store ?? getFileSyncStore(), hostStore)
