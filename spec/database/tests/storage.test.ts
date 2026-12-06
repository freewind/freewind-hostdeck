import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildBackupFileName,
  canTransitionRestoreStatus,
  type DatabaseFilter,
  type DatabaseRestoreStatus,
  isValidDatabaseFilter,
  isValidRestoreStateSnapshot,
  isValidSqliteIntegerString,
  mapInternalRestoreStatusToContract,
  parseBackupFileName,
  parseDatabaseNavigation,
} from "../src/protocol"
import { requiredBytesForBackup, sameBackupFileIdentity } from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)

describe("Database storage & protocol contract fixtures", () => {
  it("校验备份文件名往返、路径穿越拒止与空间预估公式", () => {
    const sample = JSON.parse(
      readFileSync(
        path.join(fixturesDir, "backup-manifest-sample.json"),
        "utf8"
      )
    ) as {
      readonly validFileNames: readonly {
        readonly fileName: string
        readonly expectedId: string
      }[]
      readonly invalidFileNames: readonly string[]
      readonly spaceChecks: readonly {
        readonly sourceBytes: number
        readonly expectedRequired: number
      }[]
    }

    for (const item of sample.validFileNames) {
      const parsed = parseBackupFileName(item.fileName)
      expect(parsed).not.toBeNull()
      if (parsed) {
        expect(parsed.id).toBe(item.expectedId)
        expect(buildBackupFileName(parsed.createdAt, parsed.id)).toBe(
          item.fileName
        )
      }
    }

    for (const bad of sample.invalidFileNames) {
      expect(parseBackupFileName(bad)).toBeNull()
    }

    for (const check of sample.spaceChecks) {
      expect(requiredBytesForBackup(check.sourceBytes)).toBe(
        check.expectedRequired
      )
    }

    expect(
      sameBackupFileIdentity(
        { ino: 1, size: 100, mtimeMs: 10 },
        { ino: 1, size: 100, mtimeMs: 10 }
      )
    ).toBe(true)
    expect(
      sameBackupFileIdentity(
        { ino: 1, size: 100, mtimeMs: 10 },
        { ino: 2, size: 100, mtimeMs: 10 }
      )
    ).toBe(false)
  })

  it("校验 int64 整数字符串、filter 规则与恢复状态迁移", () => {
    const sample = JSON.parse(
      readFileSync(path.join(fixturesDir, "sqlite-values-sample.json"), "utf8")
    ) as {
      readonly validIntegers: readonly string[]
      readonly invalidIntegers: readonly string[]
      readonly validFilters: readonly DatabaseFilter[]
      readonly invalidFilters: readonly DatabaseFilter[]
      readonly restoreTransitions: readonly {
        readonly from: DatabaseRestoreStatus
        readonly to: DatabaseRestoreStatus
        readonly allowed: boolean
      }[]
    }

    for (const valid of sample.validIntegers) {
      expect(isValidSqliteIntegerString(valid)).toBe(true)
    }
    for (const invalid of sample.invalidIntegers) {
      expect(isValidSqliteIntegerString(invalid)).toBe(false)
    }
    for (const filter of sample.validFilters) {
      expect(isValidDatabaseFilter(filter)).toBe(true)
    }
    for (const filter of sample.invalidFilters) {
      expect(isValidDatabaseFilter(filter)).toBe(false)
    }
    for (const item of sample.restoreTransitions) {
      expect(canTransitionRestoreStatus(item.from, item.to)).toBe(item.allowed)
    }

    expect(mapInternalRestoreStatusToContract("planning")).toBe("planned")
    expect(mapInternalRestoreStatusToContract("pending")).toBe("planned")
    expect(mapInternalRestoreStatusToContract("applied")).toBe("applied")

    expect(
      isValidRestoreStateSnapshot({
        plan: null,
        verified: true,
      })
    ).toBe(false)
    expect(
      isValidRestoreStateSnapshot({
        plan: {
          id: "plan-1",
          backupId: "bk_00001",
          backupFileName: "snapshots-20261012T093405123Z-bk_00001.sqlite3",
          status: "applied",
          createdAt: 1,
          updatedAt: 2,
          message: "ok",
          unknownReason: null,
        },
        verified: true,
      })
    ).toBe(true)
  })

  it("URL 导航解析对非法值安全回退", () => {
    const parsed = parseDatabaseNavigation({
      dbDatabase: "cache",
      dbTable: "disk_scans",
      dbPage: "3",
      dbPageSize: "999",
      dbFilters: "{bad json",
      dbSorts: JSON.stringify([{ column: "id", direction: "desc" }]),
    })
    expect(parsed).toEqual({
      database: "cache",
      table: "disk_scans",
      page: 3,
      pageSize: 50,
      filters: [],
      sorts: [{ column: "id", direction: "desc" }],
    })
  })
})
