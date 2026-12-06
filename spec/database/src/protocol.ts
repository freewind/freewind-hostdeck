/**
 * Database 模块前后端契约 DTO、错误码与同构纯校验/规整函数（SSOT）。
 *
 * 事实依据：
 * - `src/shared/api-contract/schemas/database.ts`
 * - `src/shared/api-contract/schemas/database-backups.ts`
 * - `src/shared/api-contract/routes/database.ts`
 * - `src/shared/api-contract/routes/database-backups.ts`
 * - `src/server/database/backups/files.ts`
 * - `src/web/features/database/navigation.ts`
 */

import {
  DATABASE_LIMITS,
  type DatabaseBackupSource,
  type DatabaseScope,
  type RestorePlanInternalStatus,
} from "./storage"

export type DatabaseHttpStatus =
  | 200
  | 201
  | 202
  | 400
  | 401
  | 403
  | 404
  | 409
  | 413
  | 429
  | 500

export type DatabaseExecutionStatus = "not_started" | "failed" | "unknown"

export type DatabaseOperation = "read" | "insert" | "update" | "delete"

export type DatabaseOperationDisabledReason =
  | "view"
  | "virtual_table"
  | "shadow_table"
  | "system_table"
  | "no_primary_key"

export type DatabaseColumnDisabledReason =
  | "generated"
  | "hidden"
  | "blob_read_only"

export type DatabaseColumnAffinity =
  | "integer"
  | "real"
  | "text"
  | "blob"
  | "numeric"

export type SqliteValue =
  | { readonly type: "null" }
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "integer"; readonly value: string }
  | { readonly type: "real"; readonly value: number }
  | { readonly type: "blob"; readonly base64: string }

export type SqliteWritableValue = Exclude<
  SqliteValue,
  { readonly type: "blob" }
>

export type DatabaseCapability =
  | { readonly operation: DatabaseOperation; readonly allowed: true }
  | {
      readonly operation: DatabaseOperation
      readonly allowed: false
      readonly reason: DatabaseOperationDisabledReason
      readonly message: string
    }

export type DatabaseRecordKeyPart = {
  readonly column: string
  readonly value: SqliteValue
}

export type DatabaseRecordLocatorKey = readonly DatabaseRecordKeyPart[]

export type DatabaseFilterOperator =
  | "eq"
  | "ne"
  | "contains"
  | "startsWith"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "isNull"
  | "isNotNull"

export type DatabaseFilter = {
  readonly column: string
  readonly operator: DatabaseFilterOperator
  readonly value?: SqliteValue
}

export type DatabaseSortDirection = "asc" | "desc"

export type DatabaseSort = {
  readonly column: string
  readonly direction: DatabaseSortDirection
}

export type DatabaseDeleteTarget = {
  readonly key: DatabaseRecordLocatorKey
  readonly expectedSignature: string
}

export type DatabaseBackupErrorCode =
  | "backup_not_found"
  | "backup_invalid"
  | "signature_mismatch"
  | "restore_plan_pending"
  | "restore_not_cancellable"
  | "too_large"
  | "unsupported_format"

export type DatabaseRestoreStatus =
  | "planned"
  | "applying"
  | "applied"
  | "failed"
  | "cancelled"
  | "unknown"

export type DatabaseBackupIntegrity =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string }

export type DatabaseBackupSummary = {
  readonly id: string
  readonly fileName: string
  readonly createdAt: number
  readonly sizeBytes: number
  readonly source: DatabaseBackupSource
  readonly integrity: DatabaseBackupIntegrity
  readonly contentSignature: string
  readonly tableCount: number | null
  readonly rowCount: number | null
  readonly originalFileName: string | null
  readonly restoreBlockedReason: string | null
}

export type DatabaseBackupDeleteOutcome = {
  readonly deleted: readonly {
    readonly id: string
    readonly fileName: string
  }[]
  readonly failed: readonly {
    readonly id: string
    readonly fileName: string
    readonly message: string
  }[]
}

export type DatabaseRestorePlanView = {
  readonly id: string
  readonly backupId: string
  readonly backupFileName: string
  readonly status: DatabaseRestoreStatus
  readonly createdAt: number
  readonly updatedAt: number
  readonly message: string
  readonly unknownReason: string | null
}

export type DatabaseRestoreStateSnapshot = {
  readonly plan: DatabaseRestorePlanView | null
  readonly verified: boolean
}

export type DatabaseUrlState = {
  readonly database: DatabaseScope
  readonly table: string | null
  readonly page: number
  readonly pageSize: number
  readonly filters: readonly DatabaseFilter[]
  readonly sorts: readonly DatabaseSort[]
}

export const DATABASE_URL_PARAMS = {
  database: "dbDatabase",
  table: "dbTable",
  page: "dbPage",
  pageSize: "dbPageSize",
  filters: "dbFilters",
  sorts: "dbSorts",
} as const

export const DATABASE_RESTORE_TRANSITIONS: Readonly<
  Record<DatabaseRestoreStatus, readonly DatabaseRestoreStatus[]>
> = {
  planned: ["applying", "cancelled", "unknown"],
  applying: ["applied", "failed", "unknown"],
  applied: [],
  failed: [],
  cancelled: [],
  unknown: [],
}

export const DATABASE_BACKUP_ID_PATTERN = /^[A-Za-z0-9_-]{6,32}$/
export const DATABASE_BACKUP_FILENAME_PATTERN =
  /^snapshots-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-([A-Za-z0-9_-]{6,32})\.sqlite3$/

const INT64_MIN = -9223372036854775808n
const INT64_MAX = 9223372036854775807n
const FILTER_OPERATORS_WITHOUT_VALUE: ReadonlySet<DatabaseFilterOperator> =
  new Set(["isNull", "isNotNull"])

/** 校验表名/列名标识符：非空、<=128、无控制字符。 */
export const isValidDatabaseIdentifier = (value: string): boolean =>
  value.length >= 1 &&
  value.length <= DATABASE_LIMITS.identifierMaxLength &&
  !/\p{Cc}/u.test(value)

/** 校验 SQLite int64 十进制整数字符串（严禁转 Number 丢精度）。 */
export const isValidSqliteIntegerString = (value: string): boolean => {
  if (!/^-?\d{1,19}$/.test(value)) return false
  const parsed = BigInt(value)
  return parsed >= INT64_MIN && parsed <= INT64_MAX
}

/** 校验筛选条件：`isNull`/`isNotNull` 不得带值，其余算子必须带值。 */
export const isValidDatabaseFilter = (filter: DatabaseFilter): boolean => {
  if (!isValidDatabaseIdentifier(filter.column)) return false
  return FILTER_OPERATORS_WITHOUT_VALUE.has(filter.operator)
    ? filter.value === undefined
    : filter.value !== undefined
}

/** 校验单条记录定位主键指纹：用于当前页勾选去重与选中标识。 */
export const formatRecordKeyFingerprint = (
  key: DatabaseRecordLocatorKey
): string =>
  key
    .map((part) => {
      const valueText =
        part.value.type === "null"
          ? "null"
          : part.value.type === "blob"
            ? `blob:${part.value.base64}`
            : `${part.value.type}:${String(part.value.value)}`
      return `${part.column}=${valueText}`
    })
    .join("&")

/** 校验对外契约恢复状态迁移是否合法。 */
export const canTransitionRestoreStatus = (
  from: DatabaseRestoreStatus,
  to: DatabaseRestoreStatus
): boolean => DATABASE_RESTORE_TRANSITIONS[from].includes(to)

/** 映射对内计划状态到契约状态：`planning` / `pending` 统一映射为 `planned`。 */
export const mapInternalRestoreStatusToContract = (
  status: RestorePlanInternalStatus
): DatabaseRestoreStatus =>
  status === "planning" || status === "pending" ? "planned" : status

/** 校验恢复状态快照不变式：只有 `applied` 的计划才能宣称 `verified=true`。 */
export const isValidRestoreStateSnapshot = (
  snapshot: DatabaseRestoreStateSnapshot
): boolean => {
  if (snapshot.verified && snapshot.plan?.status !== "applied") return false
  if (snapshot.plan !== null) {
    if (
      snapshot.plan.status === "unknown" &&
      snapshot.plan.unknownReason === null
    ) {
      return false
    }
    if (
      snapshot.plan.status !== "unknown" &&
      snapshot.plan.unknownReason !== null
    ) {
      return false
    }
  }
  return true
}

const pad = (value: number, width = 2): string =>
  String(value).padStart(width, "0")

export const formatBackupUtcTimestamp = (ms: number): string => {
  const date = new Date(ms)
  return [
    pad(date.getUTCFullYear(), 4),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    "T",
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
    pad(date.getUTCMilliseconds(), 3),
    "Z",
  ].join("")
}

export const buildBackupFileName = (createdAt: number, id: string): string =>
  `snapshots-${formatBackupUtcTimestamp(createdAt)}-${id}.sqlite3`

/**
 * 解析并往返校验备份文件名（拒绝对日期越界如 13 月、非法 ID 与路径片段）。
 */
export const parseBackupFileName = (
  name: string
): { readonly createdAt: number; readonly id: string } | null => {
  const matched = DATABASE_BACKUP_FILENAME_PATTERN.exec(name)
  if (matched === null) return null
  const [, year, month, day, hour, minute, second, ms, id] = matched
  if (!id || !DATABASE_BACKUP_ID_PATTERN.test(id)) return null
  const createdAt = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(ms)
  )
  if (!Number.isFinite(createdAt)) return null
  if (buildBackupFileName(createdAt, id) !== name) return null
  return { createdAt, id }
}

/** 备份是否允许作为恢复来源：需同时满足完整性 ok 且无 restoreBlockedReason。 */
export const isBackupRestorable = (backup: DatabaseBackupSummary): boolean =>
  backup.integrity.ok && backup.restoreBlockedReason === null

/** 从 URL 查询参数安全恢复导航状态，非法值一律回退默认，不抛错。 */
export const parseDatabaseNavigation = (
  search: Readonly<Record<string, string | undefined>>
): DatabaseUrlState => {
  const rawDb = search[DATABASE_URL_PARAMS.database]
  const database: DatabaseScope = rawDb === "cache" ? "cache" : "settings"

  const rawTable = search[DATABASE_URL_PARAMS.table]
  const table =
    typeof rawTable === "string" && isValidDatabaseIdentifier(rawTable)
      ? rawTable
      : null

  const rawPage = Number(search[DATABASE_URL_PARAMS.page])
  const page =
    Number.isInteger(rawPage) &&
    rawPage >= 1 &&
    rawPage <= DATABASE_LIMITS.pageMax
      ? rawPage
      : 1

  const rawPageSize = Number(search[DATABASE_URL_PARAMS.pageSize])
  const pageSize =
    Number.isInteger(rawPageSize) &&
    rawPageSize >= 1 &&
    rawPageSize <= DATABASE_LIMITS.pageSizeMax
      ? rawPageSize
      : DATABASE_LIMITS.pageSizeDefault

  let filters: readonly DatabaseFilter[] = []
  const rawFilters = search[DATABASE_URL_PARAMS.filters]
  if (typeof rawFilters === "string" && rawFilters.trim() !== "") {
    try {
      const parsed = JSON.parse(rawFilters) as unknown
      if (
        Array.isArray(parsed) &&
        parsed.length <= DATABASE_LIMITS.filterMax &&
        parsed.every(
          (item) =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as { column?: unknown }).column === "string" &&
            typeof (item as { operator?: unknown }).operator === "string" &&
            isValidDatabaseFilter(item as DatabaseFilter)
        )
      ) {
        filters = parsed as DatabaseFilter[]
      }
    } catch {
      filters = []
    }
  }

  let sorts: readonly DatabaseSort[] = []
  const rawSorts = search[DATABASE_URL_PARAMS.sorts]
  if (typeof rawSorts === "string" && rawSorts.trim() !== "") {
    try {
      const parsed = JSON.parse(rawSorts) as unknown
      if (
        Array.isArray(parsed) &&
        parsed.length <= DATABASE_LIMITS.sortMax &&
        parsed.every(
          (item) =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as { column?: unknown }).column === "string" &&
            isValidDatabaseIdentifier((item as { column: string }).column) &&
            ((item as { direction?: unknown }).direction === "asc" ||
              (item as { direction?: unknown }).direction === "desc")
        )
      ) {
        sorts = parsed as DatabaseSort[]
      }
    } catch {
      sorts = []
    }
  }

  return { database, table, page, pageSize, filters, sorts }
}
