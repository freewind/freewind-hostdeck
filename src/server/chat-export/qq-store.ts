import { mkdirSync } from "node:fs"
import path from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { openDatabase } from "@server/database/connection"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  ChatExportFormat,
  ChatExportMode,
  ChatExportQqGroup,
  ChatExportQqMessage,
  ChatExportQqMessageElement,
} from "@shared/api-contract"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS chat_export_qq_groups (
    group_code TEXT PRIMARY KEY,
    group_name TEXT NOT NULL,
    remark_name TEXT NOT NULL DEFAULT '',
    member_count INTEGER NOT NULL DEFAULT 0,
    last_active_time INTEGER,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_export_qq_messages (
    group_code TEXT NOT NULL,
    msg_id TEXT NOT NULL,
    msg_seq INTEGER NOT NULL DEFAULT 0,
    msg_type INTEGER NOT NULL DEFAULT 0,
    sub_msg_type INTEGER NOT NULL DEFAULT 0,
    sender_uin TEXT NOT NULL DEFAULT '',
    sender_uid TEXT NOT NULL DEFAULT '',
    sender_name TEXT NOT NULL DEFAULT '',
    sender_card TEXT NOT NULL DEFAULT '',
    timestamp INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL DEFAULT '',
    elements_json TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (group_code, msg_id)
  );
  CREATE INDEX IF NOT EXISTS idx_ce_qq_msgs_cursor
    ON chat_export_qq_messages (group_code, timestamp, msg_seq, msg_id);

  CREATE TABLE IF NOT EXISTS chat_export_qq_export_cursors (
    group_code TEXT PRIMARY KEY,
    last_exported_at INTEGER NOT NULL,
    last_msg_timestamp INTEGER NOT NULL,
    last_msg_seq INTEGER NOT NULL,
    last_msg_id TEXT NOT NULL,
    last_exported_count INTEGER NOT NULL DEFAULT 0,
    total_exported_count INTEGER NOT NULL DEFAULT 0,
    last_format TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

export type QqExportCursor = {
  groupCode: string
  lastExportedAt: number
  lastMsgTimestamp: number
  lastMsgSeq: number
  lastMsgId: string
  lastExportedCount: number
  totalExportedCount: number
  lastFormat: ChatExportFormat
}

export type ArchivedMessageInput = {
  groupCode: string
  message: ChatExportQqMessage
}

const toNum = (val: unknown): number => {
  if (typeof val === "bigint") return Number(val)
  if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val)
  if (typeof val === "string" && val.trim()) {
    const n = Number(val)
    return Number.isFinite(n) ? Math.trunc(n) : 0
  }
  return 0
}

const toStr = (val: unknown): string => {
  if (typeof val === "string") return val
  if (typeof val === "number" || typeof val === "bigint") return String(val)
  return ""
}

const parseElements = (raw: string): ChatExportQqMessageElement[] => {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      throw new Error("elements JSON 不是数组")
    }
    return parsed as ChatExportQqMessageElement[]
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 QQ 消息元素 JSON 失败：${detail}`, {
      tag: "chat-export",
    })
    throw new Error(`解析 QQ 消息元素 JSON 失败：${detail}`, { cause: error })
  }
}

const compareMsgPos = (
  aTs: number,
  aSeq: number,
  aId: string,
  bTs: number,
  bSeq: number,
  bId: string
): number => {
  if (aTs !== bTs) return aTs - bTs
  if (aSeq !== bSeq) return aSeq - bSeq
  if (aId === bId) return 0
  return aId < bId ? -1 : 1
}

export const isAfterCursor = (
  msg: ChatExportQqMessage,
  cursor: QqExportCursor | null
): boolean => {
  if (!cursor) return true
  return (
    compareMsgPos(
      msg.timestamp,
      msg.msgSeq,
      msg.msgId,
      cursor.lastMsgTimestamp,
      cursor.lastMsgSeq,
      cursor.lastMsgId
    ) > 0
  )
}

export type ChatExportQqStore = {
  upsertGroups: (groups: ChatExportQqGroup[]) => void
  upsertMessages: (entries: ArchivedMessageInput[]) => {
    inserted: number
    totalProcessed: number
  }
  getSummaryCounts: () => {
    groupCount: number
    groupMsgCount: number
  }
  getGroupStats: (groupCode: string) => {
    msgCount: number
    earliestTime: number | null
    latestTime: number | null
    pendingExportCount: number
  }
  getCursor: (groupCode: string) => QqExportCursor | null
  recordExport: (
    groupCode: string,
    format: ChatExportFormat,
    exportedMessages: ChatExportQqMessage[]
  ) => QqExportCursor | null
  resetCursor: (groupCode: string) => boolean
  listGroups: (query?: string) => ChatExportQqGroup[]
  queryMessages: (
    groupCode: string,
    options?: {
      q?: string
      limit?: number
      offset?: number
      order?: "asc" | "desc"
      onlyNew?: boolean
      mode?: ChatExportMode
    }
  ) => {
    group: ChatExportQqGroup
    cursor: QqExportCursor | null
    total: number
    items: ChatExportQqMessage[]
  }
  close: () => void
}

export const createChatExportQqStore = (
  dbFile: string = SETTINGS_DATABASE_FILE
): ChatExportQqStore => {
  mkdirSync(path.dirname(dbFile), { recursive: true })
  const db: DatabaseSync = openDatabase({ file: dbFile, mode: "readwrite" })
  db.exec(SCHEMA)

  const readCursorRow = (groupCode: string): QqExportCursor | null => {
    const row = db
      .prepare(
        `SELECT group_code, last_exported_at, last_msg_timestamp,
                last_msg_seq, last_msg_id, last_exported_count,
                total_exported_count, last_format
         FROM chat_export_qq_export_cursors
         WHERE group_code = ?`
      )
      .get(groupCode) as Record<string, unknown> | undefined
    if (!row) return null
    const fmt = toStr(row.last_format)
    const lastFormat: ChatExportFormat =
      fmt === "json" || fmt === "txt" || fmt === "csv" ? fmt : "md"
    return {
      groupCode: toStr(row.group_code),
      lastExportedAt: toNum(row.last_exported_at),
      lastMsgTimestamp: toNum(row.last_msg_timestamp),
      lastMsgSeq: toNum(row.last_msg_seq),
      lastMsgId: toStr(row.last_msg_id),
      lastExportedCount: toNum(row.last_exported_count),
      totalExportedCount: toNum(row.total_exported_count),
      lastFormat,
    }
  }

  const countAfterCursor = (
    groupCode: string,
    cursor: QqExportCursor | null
  ): number => {
    if (!cursor) {
      const row = db
        .prepare(
          "SELECT count(*) AS cnt FROM chat_export_qq_messages WHERE group_code = ?"
        )
        .get(groupCode) as { cnt?: unknown } | undefined
      return toNum(row?.cnt)
    }
    const row = db
      .prepare(
        `SELECT count(*) AS cnt
         FROM chat_export_qq_messages
         WHERE group_code = ?
           AND (
             timestamp > ?
             OR (timestamp = ? AND msg_seq > ?)
             OR (timestamp = ? AND msg_seq = ? AND msg_id > ?)
           )`
      )
      .get(
        groupCode,
        cursor.lastMsgTimestamp,
        cursor.lastMsgTimestamp,
        cursor.lastMsgSeq,
        cursor.lastMsgTimestamp,
        cursor.lastMsgSeq,
        cursor.lastMsgId
      ) as { cnt?: unknown } | undefined
    return toNum(row?.cnt)
  }

  const buildGroupObject = (groupCode: string): ChatExportQqGroup => {
    const gRow = db
      .prepare(
        `SELECT group_code, group_name, remark_name, member_count, last_active_time
         FROM chat_export_qq_groups WHERE group_code = ?`
      )
      .get(groupCode) as Record<string, unknown> | undefined
    const sRow = db
      .prepare(
        `SELECT count(*) AS cnt, min(timestamp) AS minT, max(timestamp) AS maxT
         FROM chat_export_qq_messages WHERE group_code = ?`
      )
      .get(groupCode) as Record<string, unknown> | undefined
    const cursor = readCursorRow(groupCode)
    const msgCount = toNum(sRow?.cnt)
    const minT = toNum(sRow?.minT)
    const maxT = toNum(sRow?.maxT)
    const lastActive = gRow?.last_active_time ? toNum(gRow.last_active_time) : 0
    return {
      groupCode,
      groupName: gRow ? toStr(gRow.group_name) || groupCode : groupCode,
      remarkName: gRow ? toStr(gRow.remark_name) : "",
      memberCount: gRow ? toNum(gRow.member_count) : 0,
      msgCount,
      earliestTime: msgCount > 0 && minT > 0 ? minT : null,
      latestTime: msgCount > 0 && maxT > 0 ? maxT : null,
      lastActiveTime: lastActive > 0 ? lastActive : null,
      lastExportedAt: cursor?.lastExportedAt ?? null,
      lastExportedMsgTime: cursor?.lastMsgTimestamp ?? null,
      lastExportedFormat: cursor?.lastFormat ?? null,
      totalExportedCount: cursor?.totalExportedCount ?? 0,
      pendingExportCount: countAfterCursor(groupCode, cursor),
    }
  }

  return {
    upsertGroups: (groups) => {
      if (groups.length === 0) return
      const now = Date.now()
      const stmt = db.prepare(
        `INSERT INTO chat_export_qq_groups (
           group_code, group_name, remark_name, member_count, last_active_time, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(group_code) DO UPDATE SET
           group_name = excluded.group_name,
           remark_name = excluded.remark_name,
           member_count = CASE
             WHEN excluded.member_count > 0 THEN excluded.member_count
             ELSE chat_export_qq_groups.member_count
           END,
           last_active_time = CASE
             WHEN excluded.last_active_time IS NOT NULL THEN excluded.last_active_time
             ELSE chat_export_qq_groups.last_active_time
           END,
           updated_at = excluded.updated_at`
      )
      db.exec("BEGIN IMMEDIATE")
      try {
        for (const g of groups) {
          stmt.run(
            g.groupCode,
            g.groupName,
            g.remarkName,
            g.memberCount,
            g.lastActiveTime,
            now
          )
        }
        db.exec("COMMIT")
      } catch (error) {
        db.exec("ROLLBACK")
        throw error
      }
    },

    upsertMessages: (entries) => {
      if (entries.length === 0) {
        return { inserted: 0, totalProcessed: 0 }
      }
      const insertStmt = db.prepare(
        `INSERT INTO chat_export_qq_messages (
           group_code, msg_id, msg_seq, msg_type, sub_msg_type,
           sender_uin, sender_uid, sender_name, sender_card,
           timestamp, text, elements_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(group_code, msg_id) DO NOTHING`
      )
      const updateMetaStmt = db.prepare(
        `UPDATE chat_export_qq_messages
         SET sender_name = CASE WHEN ? != '' THEN ? ELSE sender_name END,
             sender_card = CASE WHEN ? != '' THEN ? ELSE sender_card END,
             sender_uin = CASE WHEN ? != '' THEN ? ELSE sender_uin END,
             text = CASE WHEN ? != '' THEN ? ELSE text END,
             elements_json = CASE WHEN ? != '[]' THEN ? ELSE elements_json END
         WHERE group_code = ? AND msg_id = ?`
      )

      let inserted = 0
      db.exec("BEGIN IMMEDIATE")
      try {
        for (const { groupCode, message } of entries) {
          if (!groupCode || !message.msgId) continue
          const elementsJson = JSON.stringify(message.elements)
          const res = insertStmt.run(
            groupCode,
            message.msgId,
            message.msgSeq,
            message.msgType,
            message.subMsgType,
            message.senderUin,
            message.senderUid,
            message.senderName,
            message.senderCard,
            message.timestamp,
            message.text,
            elementsJson
          )
          if (toNum(res.changes) > 0) {
            inserted += 1
          } else {
            updateMetaStmt.run(
              message.senderName,
              message.senderName,
              message.senderCard,
              message.senderCard,
              message.senderUin,
              message.senderUin,
              message.text,
              message.text,
              elementsJson,
              elementsJson,
              groupCode,
              message.msgId
            )
          }
        }
        db.exec("COMMIT")
      } catch (error) {
        db.exec("ROLLBACK")
        throw error
      }
      return { inserted, totalProcessed: entries.length }
    },

    getSummaryCounts: () => {
      const gRow = db
        .prepare("SELECT count(*) AS cnt FROM chat_export_qq_groups")
        .get() as { cnt?: unknown } | undefined
      const mRow = db
        .prepare("SELECT count(*) AS cnt FROM chat_export_qq_messages")
        .get() as { cnt?: unknown } | undefined
      return {
        groupCount: toNum(gRow?.cnt),
        groupMsgCount: toNum(mRow?.cnt),
      }
    },

    getGroupStats: (groupCode) => {
      const g = buildGroupObject(groupCode)
      return {
        msgCount: g.msgCount,
        earliestTime: g.earliestTime,
        latestTime: g.latestTime,
        pendingExportCount: g.pendingExportCount,
      }
    },

    getCursor: (groupCode) => readCursorRow(groupCode),

    recordExport: (groupCode, format, exportedMessages) => {
      if (exportedMessages.length === 0) return readCursorRow(groupCode)
      let latest = exportedMessages[0]
      for (let i = 1; i < exportedMessages.length; i += 1) {
        const candidate = exportedMessages[i]
        if (
          compareMsgPos(
            candidate.timestamp,
            candidate.msgSeq,
            candidate.msgId,
            latest.timestamp,
            latest.msgSeq,
            latest.msgId
          ) > 0
        ) {
          latest = candidate
        }
      }

      const prev = readCursorRow(groupCode)
      const now = Date.now()
      const shouldAdvance =
        !prev ||
        compareMsgPos(
          latest.timestamp,
          latest.msgSeq,
          latest.msgId,
          prev.lastMsgTimestamp,
          prev.lastMsgSeq,
          prev.lastMsgId
        ) > 0

      const nextTs = shouldAdvance ? latest.timestamp : prev.lastMsgTimestamp
      const nextSeq = shouldAdvance ? latest.msgSeq : prev.lastMsgSeq
      const nextId = shouldAdvance ? latest.msgId : prev.lastMsgId
      const totalExported =
        (prev?.totalExportedCount ?? 0) + exportedMessages.length

      db.prepare(
        `INSERT INTO chat_export_qq_export_cursors (
           group_code, last_exported_at, last_msg_timestamp, last_msg_seq,
           last_msg_id, last_exported_count, total_exported_count,
           last_format, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(group_code) DO UPDATE SET
           last_exported_at = excluded.last_exported_at,
           last_msg_timestamp = excluded.last_msg_timestamp,
           last_msg_seq = excluded.last_msg_seq,
           last_msg_id = excluded.last_msg_id,
           last_exported_count = excluded.last_exported_count,
           total_exported_count = excluded.total_exported_count,
           last_format = excluded.last_format,
           updated_at = excluded.updated_at`
      ).run(
        groupCode,
        now,
        nextTs,
        nextSeq,
        nextId,
        exportedMessages.length,
        totalExported,
        format,
        now
      )
      return readCursorRow(groupCode)
    },

    resetCursor: (groupCode) => {
      const res = db
        .prepare(
          "DELETE FROM chat_export_qq_export_cursors WHERE group_code = ?"
        )
        .run(groupCode)
      return toNum(res.changes) > 0
    },

    listGroups: (query) => {
      const codeRows = db
        .prepare(
          `SELECT DISTINCT group_code FROM chat_export_qq_groups
           UNION
           SELECT DISTINCT group_code FROM chat_export_qq_messages`
        )
        .all() as Array<{ group_code: unknown }>
      const kw = query?.trim().toLowerCase() ?? ""
      const items = codeRows
        .map((r) => buildGroupObject(toStr(r.group_code)))
        .filter((g) => {
          if (!kw) return true
          return (
            g.groupCode.toLowerCase().includes(kw) ||
            g.groupName.toLowerCase().includes(kw) ||
            g.remarkName.toLowerCase().includes(kw)
          )
        })
      return items.sort(
        (a, b) =>
          b.pendingExportCount - a.pendingExportCount ||
          b.msgCount - a.msgCount ||
          (b.latestTime ?? b.lastActiveTime ?? 0) -
            (a.latestTime ?? a.lastActiveTime ?? 0) ||
          a.groupName.localeCompare(b.groupName, "zh-Hans-CN")
      )
    },

    queryMessages: (groupCode, options = {}) => {
      const group = buildGroupObject(groupCode)
      const cursor = readCursorRow(groupCode)
      const orderSql = options.order === "asc" ? "ASC" : "DESC"
      const onlyNew = Boolean(options.onlyNew || options.mode === "incremental")
      const whereParts: string[] = ["group_code = ?"]
      const params: Array<string | number> = [groupCode]

      if (onlyNew && cursor) {
        whereParts.push(
          `(timestamp > ? OR (timestamp = ? AND msg_seq > ?) OR (timestamp = ? AND msg_seq = ? AND msg_id > ?))`
        )
        params.push(
          cursor.lastMsgTimestamp,
          cursor.lastMsgTimestamp,
          cursor.lastMsgSeq,
          cursor.lastMsgTimestamp,
          cursor.lastMsgSeq,
          cursor.lastMsgId
        )
      }

      const kw = options.q?.trim().toLowerCase() ?? ""
      const rows = db
        .prepare(
          `SELECT msg_id, msg_seq, msg_type, sub_msg_type,
                  sender_uin, sender_uid, sender_name, sender_card,
                  timestamp, text, elements_json
           FROM chat_export_qq_messages
           WHERE ${whereParts.join(" AND ")}
           ORDER BY timestamp ${orderSql}, msg_seq ${orderSql}, msg_id ${orderSql}`
        )
        .all(...params) as Array<Record<string, unknown>>

      const allMessages: ChatExportQqMessage[] = []
      for (const r of rows) {
        const senderName = toStr(r.sender_name)
        const senderCard = toStr(r.sender_card)
        const senderUin = toStr(r.sender_uin)
        const text = toStr(r.text)
        if (kw) {
          const hay =
            `${senderName}\n${senderCard}\n${senderUin}\n${text}`.toLowerCase()
          if (!hay.includes(kw)) continue
        }
        allMessages.push({
          msgId: toStr(r.msg_id),
          msgSeq: toNum(r.msg_seq),
          msgType: toNum(r.msg_type),
          subMsgType: toNum(r.sub_msg_type),
          senderUin,
          senderUid: toStr(r.sender_uid),
          senderName,
          senderCard,
          timestamp: toNum(r.timestamp),
          text,
          elements: parseElements(toStr(r.elements_json)),
        })
      }

      const total = allMessages.length
      const offset = Math.max(0, options.offset ?? 0)
      const limit =
        options.limit !== undefined ? Math.max(1, options.limit) : total
      const items =
        options.limit !== undefined
          ? allMessages.slice(offset, offset + limit)
          : allMessages

      return { group, cursor, total, items }
    },

    close: () => {
      db.close()
    },
  }
}

let sharedStore: ChatExportQqStore | null = null

export const getChatExportQqStore = (): ChatExportQqStore => {
  sharedStore ??= createChatExportQqStore()
  return sharedStore
}
