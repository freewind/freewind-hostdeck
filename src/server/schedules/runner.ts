import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type {
  ScheduleJobSchema,
  ScheduleRunSummarySchema,
  ScheduleTriggerSourceSchema,
} from "@shared/api-contract/schemas/schedules"
import type { z } from "zod"
import type { ScheduleStore } from "./store"

type ScheduleJob = z.infer<typeof ScheduleJobSchema>
type ScheduleRunSummary = z.infer<typeof ScheduleRunSummarySchema>
type ScheduleTriggerSource = z.infer<typeof ScheduleTriggerSourceSchema>

/** 单次运行 stdout / stderr 各自最多保留 256 KiB，防止命令输出过大撑爆内存与缓存库。 */
const MAX_CAPTURE_BYTES = 256 * 1024

export type ShellExecResult = {
  exitCode: number | null
  timedOut: boolean
  durationMs: number
  stdout: string
  stderr: string
  truncated: boolean
  errorMessage: string | null
}

/** 通用 shell 命令执行器：支持工作目录、超时强杀、输出截断。 */
export const runShellCommand = (options: {
  command: string
  workingDirectory?: string
  timeoutSeconds: number
  onSpawn?: (child: ChildProcess) => void
  onClose?: (child: ChildProcess) => void
}): Promise<ShellExecResult> => {
  const startedAt = Date.now()
  const cwdRaw = options.workingDirectory?.trim()
  const cwd = cwdRaw && cwdRaw.length > 0 ? cwdRaw : homedir()

  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    return Promise.resolve({
      exitCode: null,
      timedOut: false,
      durationMs: Date.now() - startedAt,
      stdout: "",
      stderr: "",
      truncated: false,
      errorMessage: `工作目录不存在或不是目录：${cwd}`,
    })
  }

  return new Promise((resolve) => {
    let stdoutBytes = 0
    let stderrBytes = 0
    let truncated = false
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let timedOut = false
    let settled = false
    let spawnError: string | null = null
    let killTimer: NodeJS.Timeout | null = null

    const child = spawn("/bin/sh", ["-c", options.command], {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    })
    options.onSpawn?.(child)

    const timeoutMs = Math.max(1000, Math.round(options.timeoutSeconds * 1000))
    const timer = setTimeout(() => {
      timedOut = true
      child.kill("SIGTERM")
      killTimer = setTimeout(() => {
        if (!settled) child.kill("SIGKILL")
      }, 3000)
      killTimer.unref()
    }, timeoutMs)
    timer.unref()

    const appendChunk = (
      chunks: Buffer[],
      currentBytes: number,
      chunk: Buffer
    ): number => {
      if (currentBytes >= MAX_CAPTURE_BYTES) {
        truncated = true
        return currentBytes
      }
      const remaining = MAX_CAPTURE_BYTES - currentBytes
      if (chunk.length > remaining) {
        chunks.push(chunk.subarray(0, remaining))
        truncated = true
        return MAX_CAPTURE_BYTES
      }
      chunks.push(chunk)
      return currentBytes + chunk.length
    }

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBytes = appendChunk(stdoutChunks, stdoutBytes, chunk)
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrBytes = appendChunk(stderrChunks, stderrBytes, chunk)
    })
    child.on("error", (error) => {
      spawnError = error.message
    })
    child.on("close", (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
      options.onClose?.(child)
      const durationMs = Date.now() - startedAt
      const stdout = Buffer.concat(stdoutChunks).toString("utf8")
      const stderr = Buffer.concat(stderrChunks).toString("utf8")
      resolve({
        exitCode: code,
        timedOut,
        durationMs,
        stdout,
        stderr,
        truncated,
        errorMessage: timedOut
          ? `执行超时（超过 ${options.timeoutSeconds} 秒），已终止进程`
          : spawnError,
      })
    })
  })
}

export class ScheduleRunner {
  private readonly activeChildren = new Set<ChildProcess>()
  private readonly runningJobIds = new Set<string>()

  constructor(private readonly store: ScheduleStore) {}

  isJobRunning(jobId: string): boolean {
    return this.runningJobIds.has(jobId)
  }

  /** 启动一次任务执行：立即写入 running 记录并异步执行子进程。 */
  triggerJob(
    job: ScheduleJob,
    source: ScheduleTriggerSource
  ): ScheduleRunSummary {
    const now = Date.now()
    if (!job.allowOverlap && this.runningJobIds.has(job.id)) {
      if (source === "manual") {
        throw new PublicOperationError(
          409,
          `任务「${job.name}」正在运行中，且未开启允许并发重叠`
        )
      }
      return this.store.createRunRecord({
        jobId: job.id,
        jobName: job.name,
        triggerSource: source,
        status: "skipped",
        startedAt: now,
        finishedAt: now,
        durationMs: 0,
        errorMessage: "上一轮执行尚未结束，本次已跳过",
      })
    }

    const run = this.store.createRunRecord({
      jobId: job.id,
      jobName: job.name,
      triggerSource: source,
      status: "running",
      startedAt: now,
    })

    this.runningJobIds.add(job.id)
    void runShellCommand({
      command: job.command,
      workingDirectory: job.workingDirectory,
      timeoutSeconds: job.timeoutSeconds,
      onSpawn: (child) => {
        this.activeChildren.add(child)
      },
      onClose: (child) => {
        this.activeChildren.delete(child)
      },
    })
      .then((result) => {
        const status = result.timedOut
          ? "timed_out"
          : result.errorMessage === null && result.exitCode === 0
            ? "succeeded"
            : "failed"
        this.store.finishRunRecord({
          runId: run.id,
          jobId: job.id,
          status,
          finishedAt: Date.now(),
          durationMs: result.durationMs,
          exitCode: result.exitCode,
          stdout: result.stdout,
          stderr: result.stderr,
          errorMessage: result.errorMessage,
          truncated: result.truncated,
        })
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error)
        logduck.error(`定时任务执行异常（${job.name}）：${message}`, {
          tag: "schedules",
        })
        this.store.finishRunRecord({
          runId: run.id,
          jobId: job.id,
          status: "failed",
          finishedAt: Date.now(),
          durationMs: Date.now() - now,
          exitCode: null,
          stdout: "",
          stderr: "",
          errorMessage: message,
          truncated: false,
        })
      })
      .finally(() => {
        this.runningJobIds.delete(job.id)
      })

    return run
  }

  /** 服务停止时尝试终止仍在运行中的子进程。 */
  shutdown(): void {
    for (const child of this.activeChildren) {
      child.kill("SIGTERM")
    }
    this.activeChildren.clear()
  }
}
