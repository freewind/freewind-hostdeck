import { readFileSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  classifyKillOutcome,
  collectGroupRunningPids,
  computeGroupPorts,
  computeGroupRunning,
  computeTrafficTotals,
  filterIgnoredProxyGroups,
  isValidTaskRequestId,
  parseLocalPort,
  parseNettopLine,
  processLabel,
  scriptName,
  statusPollMs,
  type TrafficGroup,
  type TrafficSnapshot,
  type TrafficStatus,
} from "../src/protocol"
import {
  resolveNextSnapshotFromAt,
  shouldAttemptLegacyMigration,
  TRAFFIC_MIGRATION_TABLE_DDL,
  TRAFFIC_SQLITE_DDL,
  TRAFFIC_SQLITE_PRAGMAS,
  TRAFFIC_STORAGE_LIMITS,
  TRAFFIC_STORAGE_PATHS,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/traffic-sample.json"
)

type TrafficFixture = {
  readonly status: TrafficStatus
  readonly nettopSampleLines: readonly string[]
  readonly snapshots: readonly TrafficSnapshot[]
  readonly groups: readonly TrafficGroup[]
}

describe("Traffic storage DDL & protocol pure rules", () => {
  it("SQLite DDL 与迁移表可在内存库中正常创建并写入采样与快照", () => {
    const db = new DatabaseSync(":memory:")
    db.exec(TRAFFIC_MIGRATION_TABLE_DDL)
    for (const statement of TRAFFIC_SQLITE_DDL) {
      db.exec(statement)
    }

    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
      )
      .all() as Array<{ name: string }>
    expect(tables.map((row) => row.name)).toContain("traffic_samples")
    expect(tables.map((row) => row.name)).toContain("traffic_snapshots")
    expect(tables.map((row) => row.name)).toContain("traffic_snapshot_entries")
    expect(tables.map((row) => row.name)).toContain("mac_manager_migrations")

    db.prepare(
      `INSERT INTO traffic_samples (ts, name, label, parent, command, pid, bytes_in, bytes_out)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      1765000000,
      "node",
      "node · vite.js",
      "zsh",
      "node vite",
      1234,
      100,
      200
    )

    const sampleCount = db
      .prepare("SELECT COUNT(*) AS count FROM traffic_samples")
      .get() as { count: number }
    expect(sampleCount.count).toBe(1)
    db.close()

    expect(TRAFFIC_SQLITE_PRAGMAS.busyTimeoutMs).toBe(5000)
    expect(TRAFFIC_STORAGE_PATHS.migrationName).toBe("traffic.sqlite3-to-main")
    expect(TRAFFIC_STORAGE_LIMITS.maxPidsPerChild).toBe(64)
  })

  it("增量快照起始时间与旧库迁移前置判定准确", () => {
    expect(resolveNextSnapshotFromAt(1000, 900, 1200)).toBe(1000)
    expect(resolveNextSnapshotFromAt(null, 900, 1200)).toBe(900)
    expect(resolveNextSnapshotFromAt(null, null, 1200)).toBe(1200)

    expect(
      shouldAttemptLegacyMigration(
        "/app/data/cache.sqlite3",
        "/app/data/traffic.sqlite3",
        true
      )
    ).toBe(true)
    expect(
      shouldAttemptLegacyMigration(
        "/app/data/cache.sqlite3",
        "/app/data/cache.sqlite3",
        true
      )
    ).toBe(false)
    expect(
      shouldAttemptLegacyMigration(
        "/app/data/cache.sqlite3",
        "/app/data/traffic.sqlite3",
        false
      )
    ).toBe(false)
  })

  it("解析 nettop、lsof 端口与解释器脚本标识", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as TrafficFixture

    expect(parseNettopLine(fixture.nettopSampleLines[0] ?? "")).toEqual({
      pid: 98773,
      name: "Paseo Helper",
      bytesIn: 3602184,
      bytesOut: 256291,
    })
    expect(parseNettopLine("invalid line")).toBeNull()

    expect(parseLocalPort("127.0.0.1:5173")).toBe(5173)
    expect(parseLocalPort("192.168.1.5:52344->1.1.1.1:443")).toBe(52344)
    expect(parseLocalPort("*:*")).toBeNull()

    expect(processLabel("node", "node ./packages/app/dist/index.js")).toBe(
      "node · app"
    )
    expect(scriptName("node · vite.js", "node")).toBe("vite.js")
    expect(processLabel("curl", "curl https://example.com")).toBe("curl")
  })

  it("代理过滤、分组状态推导、轮询推导与终止结果三分法正确", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as TrafficFixture

    const visible = filterIgnoredProxyGroups(fixture.groups, true)
    expect(visible.map((g) => g.name)).toEqual(["node", "curl"])
    expect(computeTrafficTotals(visible)).toEqual({
      bytesIn: 210000,
      bytesOut: 890000,
      total: 1100000,
      processCount: 2,
    })

    const nodeGroup = visible[0]
    expect(nodeGroup).toBeDefined()
    if (nodeGroup) {
      expect(computeGroupRunning(nodeGroup.children)).toBe(true)
      expect(computeGroupPorts(nodeGroup.children)).toEqual([51509])
      expect(collectGroupRunningPids(nodeGroup.children)).toEqual([1234])
    }

    expect(
      computeGroupRunning([
        {
          label: "a",
          scriptName: "a",
          parent: "",
          pids: [1],
          ports: [],
          running: null,
          bytesIn: 0,
          bytesOut: 0,
          command: "a",
        },
        {
          label: "b",
          scriptName: "b",
          parent: "",
          pids: [2],
          ports: [],
          running: false,
          bytesIn: 0,
          bytesOut: 0,
          command: "b",
        },
      ])
    ).toBeNull()

    expect(statusPollMs(undefined)).toBe(1000)
    expect(statusPollMs(3)).toBe(3000)
    expect(isValidTaskRequestId("req_1234567890abcdef")).toBe(true)
    expect(isValidTaskRequestId("bad")).toBe(false)

    expect(
      classifyKillOutcome([
        { pid: 1, succeeded: true, message: "ok" },
        { pid: 2, succeeded: false, message: "denied" },
      ]).severity
    ).toBe("partial")
  })
})
