import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import {
  computeNextCronRuns,
  describeCronZh,
  describeLaunchdCalendarInterval,
  describeScheduleZh,
  formatIntervalZh,
  parseCronExpression,
} from "@shared/schedule"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createSchedulesRuntime } from "./handlers"
import { runShellCommand } from "./runner"
import { ScheduleStore } from "./store"
import { parseCrontabText } from "./system"

const makeTempDir = (): string =>
  mkdtempSync(path.join(tmpdir(), "hostdeck-schedules-test-"))

describe("shared/schedule", () => {
  it("解析标准 5 段 cron 并支持简写与别名", () => {
    expect(parseCronExpression("*/15 9-17 * * MON-FRI").ok).toBe(true)
    expect(parseCronExpression("@daily").ok).toBe(true)
    expect(parseCronExpression("0 0 1 JAN 7").ok).toBe(true)
    expect(parseCronExpression("60 * * * *").ok).toBe(false)
    expect(parseCronExpression("* * *").ok).toBe(false)
    expect(parseCronExpression("0 0 32 * *").ok).toBe(false)
    expect(parseCronExpression("0 0 * * 8").ok).toBe(false)
  })

  it("生成简洁可读的中文描述", () => {
    expect(describeCronZh("* * * * *")).toBe("每分钟")
    expect(describeCronZh("*/5 * * * *")).toBe("每 5 分钟")
    expect(describeCronZh("0 * * * *")).toBe("每小时第 0 分")
    expect(describeCronZh("30 9 * * *")).toBe("每天 09:30")
    expect(describeCronZh("0 9 * * 1-5")).toBe("工作日 09:00")
    expect(describeCronZh("0 4 1 * *")).toBe("每月 1 日 04:00")
    expect(formatIntervalZh(300)).toBe("每 5 分钟")
    expect(
      describeScheduleZh({ triggerType: "interval", intervalSeconds: 3600 })
    ).toBe("每 1 小时（固定间隔）")
    expect(describeLaunchdCalendarInterval({ Hour: 3, Minute: 15 })).toBe(
      "每天 03:15"
    )
    expect(
      describeLaunchdCalendarInterval([
        { Weekday: 1, Hour: 9, Minute: 0 },
        { Weekday: 5, Hour: 18, Minute: 30 },
      ])
    ).toBe("每周一 09:00；每周五 18:30")
  })

  it("按本地时间准确计算未来触发时间", () => {
    const base = new Date(2026, 0, 1, 8, 55, 0, 0).getTime()
    const runs = computeNextCronRuns("0 9 * * *", 3, base)
    expect(runs).toHaveLength(3)
    expect(new Date(runs[0] ?? 0).getDate()).toBe(1)
    expect(new Date(runs[0] ?? 0).getHours()).toBe(9)
    expect(new Date(runs[0] ?? 0).getMinutes()).toBe(0)
    expect(new Date(runs[1] ?? 0).getDate()).toBe(2)
    expect(new Date(runs[2] ?? 0).getDate()).toBe(3)
  })
})

describe("parseCrontabText", () => {
  it("区分环境变量、普通注释、已禁用条目与有效任务", () => {
    const text = [
      "SHELL=/bin/sh",
      "PATH=/usr/local/bin:/usr/bin:/bin",
      "# 这是一条普通注释",
      "0 3 * * * /usr/local/bin/backup.sh",
      "# 30 9 * * 1-5 /usr/local/bin/disabled.sh",
      "@reboot /usr/local/bin/init.sh",
    ].join("\n")
    const parsed = parseCrontabText(
      text,
      new Date(2026, 0, 1, 0, 0, 0).getTime()
    )
    expect(parsed.envLines).toEqual([
      "SHELL=/bin/sh",
      "PATH=/usr/local/bin:/usr/bin:/bin",
    ])
    expect(parsed.entries).toHaveLength(3)
    expect(parsed.entries[0]?.enabled).toBe(true)
    expect(parsed.entries[0]?.schedule).toBe("0 3 * * *")
    expect(parsed.entries[0]?.nextRuns).toHaveLength(3)
    expect(parsed.entries[1]?.enabled).toBe(false)
    expect(parsed.entries[1]?.command).toBe("/usr/local/bin/disabled.sh")
    expect(parsed.entries[2]?.description).toBe("系统启动时执行")
  })
})

describe("ScheduleStore & Runner & API", () => {
  let tempDir: string
  let store: ScheduleStore

  beforeEach(() => {
    tempDir = makeTempDir()
    store = new ScheduleStore(
      path.join(tempDir, "settings.sqlite3"),
      path.join(tempDir, "cache.sqlite3")
    )
  })

  afterEach(() => {
    store.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("支持任务 CRUD、到期认领推进与启动恢复", () => {
    const now = new Date(2026, 5, 1, 10, 0, 0, 0).getTime()
    const created = store.createJob(
      {
        name: "打印心跳",
        description: "测试",
        enabled: true,
        triggerType: "interval",
        cronExpr: null,
        intervalSeconds: 60,
        command: "echo ok",
        workingDirectory: "",
        timeoutSeconds: 30,
        allowOverlap: false,
      },
      now
    )
    expect(created.nextRunAt).toBe(now + 60_000)
    expect(store.listJobs()).toHaveLength(1)

    const due = store.claimDueJobs(now + 61_000)
    expect(due).toHaveLength(1)
    expect(due[0]?.nextRunAt).toBe(now + 121_000)

    const run = store.createRunRecord({
      jobId: created.id,
      jobName: created.name,
      triggerSource: "scheduled",
      status: "running",
      startedAt: now,
    })
    expect(store.recoverStaleRuns(now + 5_000)).toBe(1)
    expect(store.getRunDetail(run.id)?.status).toBe("failed")
    expect(store.getJob(created.id)?.lastStatus).toBe("failed")

    const disabled = store.updateJob(created.id, { enabled: false }, now)
    expect(disabled?.nextRunAt).toBeNull()

    expect(store.deleteJob(created.id)).toBe(true)
    expect(store.listJobs()).toHaveLength(0)
    expect(store.listRecentRuns()).toHaveLength(0)
  })

  it("执行命令并支持超时终止", async () => {
    const okResult = await runShellCommand({
      command: "echo hello && echo warn >&2",
      timeoutSeconds: 5,
    })
    expect(okResult.exitCode).toBe(0)
    expect(okResult.timedOut).toBe(false)
    expect(okResult.stdout.trim()).toBe("hello")
    expect(okResult.stderr.trim()).toBe("warn")

    const timeoutResult = await runShellCommand({
      command: "sleep 10",
      timeoutSeconds: 1,
    })
    expect(timeoutResult.timedOut).toBe(true)
    expect(timeoutResult.errorMessage).toContain("超时")
  })

  it("HTTP 接口支持新建、预览、立即执行与运行详情查询", async () => {
    const runtime = createSchedulesRuntime(store)
    const app = createApp({ initializeBusiness: false, schedules: runtime })

    const previewRes = await app.request("/api/schedules/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        triggerType: "cron",
        cronExpr: "*/10 * * * *",
        count: 3,
      }),
    })
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as {
      valid: boolean
      nextRuns: number[]
    }
    expect(preview.valid).toBe(true)
    expect(preview.nextRuns).toHaveLength(3)

    const createRes = await app.request("/api/schedules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "API 测试任务",
        triggerType: "interval",
        intervalSeconds: 120,
        command: "echo api-ok",
      }),
    })
    expect(createRes.status).toBe(201)
    const job = (await createRes.json()) as { id: string }

    const runRes = await app.request(`/api/schedules/${job.id}/run`, {
      method: "POST",
    })
    expect(runRes.status).toBe(202)
    const accepted = (await runRes.json()) as { run: { id: string } }

    // 等待短命令完成
    let detailStatus = "running"
    let stdout = ""
    for (let i = 0; i < 40; i += 1) {
      await new Promise((r) => setTimeout(r, 50))
      const detailRes = await app.request(
        `/api/schedules/runs/${accepted.run.id}`
      )
      const detail = (await detailRes.json()) as {
        status: string
        stdout: string
      }
      detailStatus = detail.status
      stdout = detail.stdout
      if (detailStatus !== "running") break
    }
    expect(detailStatus).toBe("succeeded")
    expect(stdout.trim()).toBe("api-ok")

    const deleteRes = await app.request(`/api/schedules/${job.id}`, {
      method: "DELETE",
    })
    expect(deleteRes.status).toBe(204)
  })
})
