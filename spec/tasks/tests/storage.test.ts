import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  computeProgressRatio,
  fileMutationLockTarget,
  fileTaskTarget,
  formatProgressText,
  isRejectedBeforeExecution,
  isSameTaskRequest,
  isTaskTerminal,
  isValidTaskRequestId,
  parseKindFilter,
  parseWorkerMessageLine,
  scanTaskTarget,
  stableStringify,
  TASK_KIND_LABELS,
  TASK_KINDS,
  type TaskExecutionErrorStatus,
  taskKindLabel,
  taskStatusLabel,
  toTaskHttpResponse,
} from "../src/protocol"
import {
  type DbTaskRecordRow,
  parsePendingRequestsJson,
  removePendingRequest,
  TASK_DB_DDL,
  TASK_DB_MIGRATION_POLICY,
  TASK_POLICY,
  TASK_STORAGE_LAYOUT,
  upsertPendingRequest,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/task-records.json"
)

type TaskRecordsFixture = {
  readonly dbRows: readonly DbTaskRecordRow[]
  readonly pendingRequestsRaw: string
  readonly workerMessagesRaw: readonly {
    readonly line: string
    readonly valid: boolean
    readonly expectedType: string | null
  }[]
  readonly kindFilterCases: readonly {
    readonly raw: string | null
    readonly expectedMode: string
    readonly expectedKinds: readonly string[]
  }[]
  readonly rejectionCases: readonly {
    readonly label: string
    readonly input: {
      readonly requestSent: boolean
      readonly resultUnknown: boolean
      readonly httpStatus: number | null
      readonly executionStatus: TaskExecutionErrorStatus | null
    }
    readonly expected: boolean
  }[]
}

describe("Tasks storage & protocol contracts", () => {
  it("校验数据库 DDL、策略常量与 localStorage 待核实记录解析/增删", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as TaskRecordsFixture

    expect(TASK_STORAGE_LAYOUT.tableName).toBe("task_record")
    expect(TASK_POLICY.responseThresholdMs).toBe(5000)
    expect(TASK_POLICY.maxConcurrency).toBe(4)
    expect(TASK_POLICY.historyKeep).toBe(200)
    expect(
      TASK_DB_MIGRATION_POLICY.requireNoActiveRowsWhenAddingLockTarget
    ).toBe(true)

    const ddlJoined = TASK_DB_DDL.join("\n")
    expect(ddlJoined).toContain("PRAGMA journal_mode = WAL;")
    expect(ddlJoined).toContain("PRAGMA synchronous = NORMAL;")
    expect(ddlJoined).toContain(
      "idx_task_record_lock_target\n    ON task_record (lock_target) WHERE status = 'running';"
    )

    expect(fixture.dbRows.map((row) => row.status)).toEqual([
      "running",
      "done",
      "unknown",
    ])
    expect(isTaskTerminal("running")).toBe(false)
    expect(isTaskTerminal("unknown")).toBe(true)

    const parsedPending = parsePendingRequestsJson(fixture.pendingRequestsRaw)
    expect(parsedPending).toEqual([
      {
        requestId: "req_scan_0123456789abcdef",
        kind: "disk_scan",
        target: "scan:/",
        startedAt: 1735689600000,
        taskId: "task_disk_scan_01",
      },
      {
        requestId: "req_no_task_123456",
        kind: "frp_config_save",
        target: "frp:config",
        startedAt: 0,
        taskId: null,
      },
    ])
    expect(parsePendingRequestsJson("{broken json")).toEqual([])
    expect(parsePendingRequestsJson(null)).toEqual([])

    const upserted = upsertPendingRequest(parsedPending, {
      requestId: "req_no_task_123456",
      kind: "frp_config_save",
      target: "frp:config",
      startedAt: 100,
      taskId: "task_frp_9",
    })
    expect(upserted.length).toBe(2)
    expect(
      removePendingRequest(upserted, { taskId: "task_frp_9" }).length
    ).toBe(1)
  })

  it("校验 21 种任务标签、作用域锁定与同构载荷指纹/过滤规则", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as TaskRecordsFixture

    const allKinds = Object.values(TASK_KINDS)
    expect(allKinds.length).toBe(21)
    for (const kind of allKinds) {
      expect(TASK_KIND_LABELS[kind].length).toBeGreaterThan(0)
      expect(taskKindLabel(kind)).toBe(TASK_KIND_LABELS[kind])
    }
    expect(taskKindLabel("unregistered_kind")).toBe("unregistered_kind")
    expect(taskStatusLabel("unknown")).toBe("结果未知")

    expect(scanTaskTarget("/")).toBe("scan:/")
    expect(fileMutationLockTarget()).toBe("files:mutations")
    expect(fileTaskTarget(["/b", "/a"])).toBe(fileTaskTarget(["/a", "/b"]))

    expect(isValidTaskRequestId("req_scan_0123456789abcdef")).toBe(true)
    expect(isValidTaskRequestId("short")).toBe(false)

    expect(stableStringify({ b: 2, a: 1 })).toBe('{"a":1,"b":2}')
    expect(
      isSameTaskRequest(
        {
          kind: "file_copy",
          target: "files:%2Fa",
          lockTarget: "files:mutations",
          requestFingerprint: "abc",
        },
        {
          kind: "file_copy",
          target: "files:%2Fa",
          lockTarget: "files:mutations",
          requestFingerprint: "abc",
        }
      )
    ).toBe(true)
    expect(
      isSameTaskRequest(
        {
          kind: "file_copy",
          target: "files:%2Fa",
          lockTarget: "files:mutations",
          requestFingerprint: "abc",
        },
        {
          kind: "file_copy",
          target: "files:%2Fa",
          lockTarget: "files:mutations",
          requestFingerprint: "def",
        }
      )
    ).toBe(false)

    for (const item of fixture.kindFilterCases) {
      const parsed = parseKindFilter(item.raw ?? undefined)
      expect(parsed.mode).toBe(item.expectedMode)
      if (parsed.mode === "filtered") {
        expect(parsed.kinds).toEqual(item.expectedKinds)
      }
    }
  })

  it("校验 HTTP 映射、执行前拒止、真实进度与 Worker JSONL 解析", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as TaskRecordsFixture

    expect(
      toTaskHttpResponse(
        { kind: "completed", status: 201, body: { id: 1 } },
        201
      )
    ).toEqual({ status: 201, body: { id: 1 } })
    expect(
      toTaskHttpResponse({ kind: "conflict", message: "busy" }, 200)
    ).toEqual({
      status: 409,
      body: { message: "busy", executionStatus: "not_started" },
    })
    expect(
      toTaskHttpResponse({ kind: "unknown", message: "lost" }, 200)
    ).toEqual({
      status: 409,
      body: { message: "lost", executionStatus: "unknown" },
    })
    expect(
      toTaskHttpResponse(
        { kind: "failed", message: "denied", httpStatus: 403 },
        200
      )
    ).toEqual({
      status: 403,
      body: { message: "denied", executionStatus: "failed" },
    })

    for (const item of fixture.rejectionCases) {
      expect(isRejectedBeforeExecution(item.input), item.label).toBe(
        item.expected
      )
    }

    expect(
      computeProgressRatio({
        done: 50,
        total: null,
        bytesDone: 1024,
        bytesTotal: null,
        stage: "统计文件",
        currentTarget: null,
      })
    ).toBeNull()
    expect(
      computeProgressRatio({
        done: 15,
        total: 10,
        bytesDone: null,
        bytesTotal: null,
        stage: "复制中",
        currentTarget: null,
      })
    ).toBe(100)
    expect(
      formatProgressText(TASK_KINDS.diskScan, {
        done: 12,
        total: null,
        bytesDone: 2048,
        bytesTotal: null,
        stage: "统计文件",
        currentTarget: "/Users/demo",
      })
    ).toBe("统计文件：已处理 12，已统计 2.0 KB")

    for (const item of fixture.workerMessagesRaw) {
      const parsed = parseWorkerMessageLine(item.line)
      if (item.valid) {
        expect(parsed).not.toBeNull()
        expect(parsed?.type).toBe(item.expectedType)
      } else {
        expect(parsed).toBeNull()
      }
    }
  })
})
