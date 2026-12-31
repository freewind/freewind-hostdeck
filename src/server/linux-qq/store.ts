import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  LinuxQqHistoryMessage,
  LinuxQqHistorySyncMode,
  LinuxQqHistorySyncState,
  LinuxQqMetaUpdateBody,
} from "@shared/api-contract"
import type { IndexedHistoryMessage } from "./atspi"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS linux_qq_instances (
    name TEXT PRIMARY KEY,
    display_name TEXT NOT NULL DEFAULT '',
    self_name TEXT NOT NULL DEFAULT '',
    self_qq TEXT NOT NULL DEFAULT '',
    ai_persona_id TEXT NOT NULL DEFAULT '',
    ai_provider_id TEXT NOT NULL DEFAULT '',
    ai_model_id TEXT NOT NULL DEFAULT '',
    ai_thinking_level TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS linux_qq_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_name TEXT NOT NULL,
    chat_name TEXT NOT NULL,
    msg_id TEXT,
    msg_date TEXT NOT NULL,
    msg_time TEXT NOT NULL,
    sender TEXT NOT NULL,
    content TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    occurrence INTEGER NOT NULL DEFAULT 0,
    seq INTEGER NOT NULL DEFAULT 0,
    captured_at INTEGER NOT NULL,
    UNIQUE(instance_name, chat_name, fingerprint, occurrence)
  );

  CREATE INDEX IF NOT EXISTS idx_linux_qq_messages_lookup
    ON linux_qq_messages (instance_name, chat_name, msg_date DESC, msg_time DESC, seq DESC);

  CREATE TABLE IF NOT EXISTS linux_qq_sync_state (
    instance_name TEXT NOT NULL,
    chat_name TEXT NOT NULL,
    last_sync_at INTEGER NOT NULL,
    last_backfill_at INTEGER,
    total_count INTEGER NOT NULL DEFAULT 0,
    reached_end INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (instance_name, chat_name)
  );

  CREATE TABLE IF NOT EXISTS linux_qq_avatars (
    instance_name TEXT NOT NULL,
    label TEXT NOT NULL,
    data_url TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (instance_name, label)
  );

  CREATE TABLE IF NOT EXISTS linux_qq_peers (
    instance_name TEXT NOT NULL,
    name TEXT NOT NULL,
    qq TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (instance_name, name)
  );
`

export type LinuxQqMetaRecord = {
  name: string
  displayName: string
  selfName: string
  selfQq: string
  aiPersonaId: string
  aiProviderId: string
  aiModelId: string
  aiThinkingLevel: string
  notes: string
  updatedAt: number
}

const EMPTY_META = (name: string): LinuxQqMetaRecord => ({
  name,
  displayName: "",
  selfName: "",
  selfQq: "",
  aiPersonaId: "",
  aiProviderId: "",
  aiModelId: "",
  aiThinkingLevel: "",
  notes: "",
  updatedAt: 0,
})

type RawRow = {
  name: string
  display_name: string
  self_name: string
  self_qq: string
  ai_persona_id: string
  ai_provider_id: string
  ai_model_id: string
  ai_thinking_level: string
  notes: string
  updated_at: number
}

const toRecord = (row: RawRow): LinuxQqMetaRecord => ({
  name: row.name,
  displayName: row.display_name,
  selfName: row.self_name,
  selfQq: row.self_qq,
  aiPersonaId: row.ai_persona_id,
  aiProviderId: row.ai_provider_id,
  aiModelId: row.ai_model_id,
  aiThinkingLevel: row.ai_thinking_level,
  notes: row.notes,
  updatedAt: row.updated_at,
})

export class LinuxQqStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
    this.migrateInstancesTable()
    this.migrateMessagesTable()
  }

  private migrateInstancesTable(): void {
    const columns = this.db
      .prepare("PRAGMA table_info(linux_qq_instances)")
      .all() as Array<{ name: string }>
    if (!columns.some((col) => col.name === "self_name")) {
      this.db.exec(
        "ALTER TABLE linux_qq_instances ADD COLUMN self_name TEXT NOT NULL DEFAULT '';"
      )
    }
    if (!columns.some((col) => col.name === "self_qq")) {
      this.db.exec(
        "ALTER TABLE linux_qq_instances ADD COLUMN self_qq TEXT NOT NULL DEFAULT '';"
      )
    }
  }

  private migrateMessagesTable(): void {
    const columns = this.db
      .prepare("PRAGMA table_info(linux_qq_messages)")
      .all() as Array<{ name: string }>
    if (!columns.some((col) => col.name === "msg_id")) {
      this.db.exec("ALTER TABLE linux_qq_messages ADD COLUMN msg_id TEXT;")
    }
    this.db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_linux_qq_messages_msg_id
       ON linux_qq_messages (instance_name, chat_name, msg_id)
       WHERE msg_id IS NOT NULL AND msg_id != '';`
    )
  }

  getAllMeta(): Map<string, LinuxQqMetaRecord> {
    const rows = this.db
      .prepare("SELECT * FROM linux_qq_instances")
      .all() as RawRow[]
    const map = new Map<string, LinuxQqMetaRecord>()
    for (const row of rows) {
      map.set(row.name, toRecord(row))
    }
    return map
  }

  getMeta(name: string): LinuxQqMetaRecord {
    const row = this.db
      .prepare("SELECT * FROM linux_qq_instances WHERE name = ?")
      .get(name) as RawRow | undefined
    return row ? toRecord(row) : EMPTY_META(name)
  }

  upsertMeta(name: string, input: LinuxQqMetaUpdateBody): LinuxQqMetaRecord {
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO linux_qq_instances (
           name, display_name, ai_persona_id, ai_provider_id,
           ai_model_id, ai_thinking_level, notes, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           display_name = excluded.display_name,
           ai_persona_id = excluded.ai_persona_id,
           ai_provider_id = excluded.ai_provider_id,
           ai_model_id = excluded.ai_model_id,
           ai_thinking_level = excluded.ai_thinking_level,
           notes = excluded.notes,
           updated_at = excluded.updated_at`
      )
      .run(
        name,
        input.displayName.trim(),
        input.aiPersonaId.trim(),
        input.aiProviderId.trim(),
        input.aiModelId.trim(),
        input.aiThinkingLevel.trim(),
        input.notes.trim(),
        now
      )
    return this.getMeta(name)
  }

  setSelfName(name: string, selfName: string): void {
    const trimmed = selfName.trim()
    if (!trimmed) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO linux_qq_instances (name, self_name, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           self_name = excluded.self_name,
           updated_at = excluded.updated_at`
      )
      .run(name, trimmed, now)
  }

  setSelfQq(name: string, selfQq: string): void {
    const trimmed = selfQq.trim()
    if (!trimmed) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO linux_qq_instances (name, self_qq, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           self_qq = excluded.self_qq,
           updated_at = excluded.updated_at`
      )
      .run(name, trimmed, now)
  }

  getPeerQqs(instanceName: string): Map<string, string> {
    const rows = this.db
      .prepare("SELECT name, qq FROM linux_qq_peers WHERE instance_name = ?")
      .all(instanceName) as Array<{ name: string; qq: string }>
    const map = new Map<string, string>()
    for (const row of rows) {
      if (row.qq) map.set(row.name, row.qq)
    }
    return map
  }

  setPeerQq(instanceName: string, name: string, qq: string): void {
    const cleanName = name.trim()
    const cleanQq = qq.trim()
    if (!cleanName || !cleanQq) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO linux_qq_peers (instance_name, name, qq, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(instance_name, name) DO UPDATE SET
           qq = excluded.qq,
           updated_at = excluded.updated_at`
      )
      .run(instanceName, cleanName, cleanQq, now)
  }

  deleteMeta(name: string): void {
    this.db.prepare("DELETE FROM linux_qq_instances WHERE name = ?").run(name)
  }

  getMaxSeq(instanceName: string, chatName: string): number {
    const row = this.db
      .prepare(
        "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM linux_qq_messages WHERE instance_name = ? AND chat_name = ?"
      )
      .get(instanceName, chatName) as { max_seq: number } | undefined
    return row?.max_seq ?? 0
  }

  getNewestFingerprints(
    instanceName: string,
    chatName: string,
    limit = 40
  ): string[] {
    const rows = this.db
      .prepare(
        `SELECT fingerprint FROM linux_qq_messages
         WHERE instance_name = ? AND chat_name = ?
         ORDER BY msg_date DESC, msg_time DESC, seq DESC
         LIMIT ?`
      )
      .all(instanceName, chatName, limit) as Array<{ fingerprint: string }>
    return rows.map((row) => row.fingerprint)
  }

  getNewestMessages(
    instanceName: string,
    chatName: string,
    limit = 40
  ): Array<{
    msgDate: string
    msgTime: string
    sender: string
    content: string
    fingerprint: string
  }> {
    const rows = this.db
      .prepare(
        `SELECT msg_date, msg_time, sender, content, fingerprint
         FROM linux_qq_messages
         WHERE instance_name = ? AND chat_name = ?
         ORDER BY msg_date DESC, msg_time DESC, seq DESC
         LIMIT ?`
      )
      .all(instanceName, chatName, limit) as Array<{
      msg_date: string
      msg_time: string
      sender: string
      content: string
      fingerprint: string
    }>
    return rows.map((row) => ({
      msgDate: row.msg_date,
      msgTime: row.msg_time,
      sender: row.sender,
      content: row.content,
      fingerprint: row.fingerprint,
    }))
  }

  getFingerprintCounts(
    instanceName: string,
    chatName: string,
    fingerprints: string[]
  ): Map<string, number> {
    const counts = new Map<string, number>()
    if (fingerprints.length === 0) return counts
    const unique = [...new Set(fingerprints)]
    const stmt = this.db.prepare(
      `SELECT COUNT(*) AS cnt FROM linux_qq_messages
       WHERE instance_name = ? AND chat_name = ? AND fingerprint = ?`
    )
    for (const fp of unique) {
      const row = stmt.get(instanceName, chatName, fp) as
        | { cnt: number }
        | undefined
      if (row && row.cnt > 0) counts.set(fp, row.cnt)
    }
    return counts
  }

  getExistingMsgIds(
    instanceName: string,
    chatName: string,
    msgIds: string[]
  ): Set<string> {
    const existing = new Set<string>()
    const unique = [...new Set(msgIds.filter(Boolean))]
    if (unique.length === 0) return existing
    const chunkSize = 200
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize)
      const placeholders = chunk.map(() => "?").join(", ")
      const rows = this.db
        .prepare(
          `SELECT msg_id FROM linux_qq_messages
           WHERE instance_name = ? AND chat_name = ? AND msg_id IN (${placeholders})`
        )
        .all(instanceName, chatName, ...chunk) as Array<{ msg_id: string }>
      for (const row of rows) {
        if (row.msg_id) existing.add(row.msg_id)
      }
    }
    return existing
  }

  getLegacyMessagesWithoutId(
    instanceName: string,
    chatName: string,
    limit = 200
  ): Array<{
    rowId: number
    msgDate: string
    msgTime: string
    sender: string
    content: string
    fingerprint: string
  }> {
    const rows = this.db
      .prepare(
        `SELECT id, msg_date, msg_time, sender, content, fingerprint
         FROM linux_qq_messages
         WHERE instance_name = ? AND chat_name = ?
           AND (msg_id IS NULL OR msg_id = '')
         ORDER BY msg_date DESC, msg_time DESC, seq DESC
         LIMIT ?`
      )
      .all(instanceName, chatName, limit) as Array<{
      id: number
      msg_date: string
      msg_time: string
      sender: string
      content: string
      fingerprint: string
    }>
    return rows.map((row) => ({
      rowId: row.id,
      msgDate: row.msg_date,
      msgTime: row.msg_time,
      sender: row.sender,
      content: row.content,
      fingerprint: row.fingerprint,
    }))
  }

  attachMsgIds(
    instanceName: string,
    chatName: string,
    pairs: Array<{ rowId: number; msgId: string }>
  ): number {
    if (pairs.length === 0) return 0
    const stmt = this.db.prepare(
      `UPDATE OR IGNORE linux_qq_messages
       SET msg_id = ?
       WHERE id = ? AND instance_name = ? AND chat_name = ?
         AND (msg_id IS NULL OR msg_id = '')`
    )
    let updated = 0
    this.db.exec("BEGIN")
    try {
      for (const pair of pairs) {
        if (!pair.msgId) continue
        const res = stmt.run(pair.msgId, pair.rowId, instanceName, chatName)
        if (Number(res.changes) > 0) updated += 1
      }
      this.db.exec("COMMIT")
      return updated
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  insertMessages(
    instanceName: string,
    chatName: string,
    messages: IndexedHistoryMessage[],
    options: { mode: LinuxQqHistorySyncMode; reachedEnd: boolean }
  ): { inserted: number; skipped: number; total: number; syncedAt: number } {
    const syncedAt = Date.now()
    let inserted = 0
    let skipped = 0
    const insertStmt = this.db.prepare(
      `INSERT OR IGNORE INTO linux_qq_messages (
         instance_name, chat_name, msg_id, msg_date, msg_time, sender,
         content, fingerprint, occurrence, seq, captured_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    this.db.exec("BEGIN")
    try {
      for (const msg of messages) {
        const res = insertStmt.run(
          instanceName,
          chatName,
          msg.msgId || null,
          msg.msgDate,
          msg.msgTime,
          msg.sender,
          msg.content,
          msg.fingerprint,
          msg.occurrence,
          msg.seq,
          syncedAt
        )
        if (Number(res.changes) > 0) inserted += 1
        else skipped += 1
      }

      const totalRow = this.db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM linux_qq_messages WHERE instance_name = ? AND chat_name = ?"
        )
        .get(instanceName, chatName) as { cnt: number } | undefined
      const total = totalRow?.cnt ?? 0

      this.db
        .prepare(
          `INSERT INTO linux_qq_sync_state (
             instance_name, chat_name, last_sync_at, last_backfill_at,
             total_count, reached_end
           ) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(instance_name, chat_name) DO UPDATE SET
             last_sync_at = excluded.last_sync_at,
             last_backfill_at = COALESCE(excluded.last_backfill_at, linux_qq_sync_state.last_backfill_at),
             total_count = excluded.total_count,
             reached_end = MAX(linux_qq_sync_state.reached_end, excluded.reached_end)`
        )
        .run(
          instanceName,
          chatName,
          syncedAt,
          options.mode === "backfill" ? syncedAt : null,
          total,
          options.reachedEnd ? 1 : 0
        )

      this.db.exec("COMMIT")
      return { inserted, skipped, total, syncedAt }
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  listSyncStates(instanceName: string): LinuxQqHistorySyncState[] {
    const rows = this.db
      .prepare(
        `SELECT chat_name, last_sync_at, last_backfill_at, total_count, reached_end
         FROM linux_qq_sync_state
         WHERE instance_name = ?
         ORDER BY last_sync_at DESC`
      )
      .all(instanceName) as Array<{
      chat_name: string
      last_sync_at: number
      last_backfill_at: number | null
      total_count: number
      reached_end: number
    }>
    return rows.map((row) => ({
      chatName: row.chat_name,
      lastSyncAt: row.last_sync_at,
      lastBackfillAt: row.last_backfill_at,
      totalCount: row.total_count,
      reachedEnd: row.reached_end > 0,
    }))
  }

  listMessages(
    instanceName: string,
    options: { chatName?: string; q?: string; limit: number; offset: number }
  ): { total: number; items: LinuxQqHistoryMessage[] } {
    const where: string[] = ["instance_name = ?"]
    const params: Array<string | number> = [instanceName]
    if (options.chatName) {
      where.push("chat_name = ?")
      params.push(options.chatName)
    }
    if (options.q) {
      where.push("(content LIKE ? OR sender LIKE ?)")
      const pattern = `%${options.q}%`
      params.push(pattern, pattern)
    }
    const whereSql = where.join(" AND ")

    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM linux_qq_messages WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number } | undefined

    const rows = this.db
      .prepare(
        `SELECT id, instance_name, chat_name, msg_date, msg_time, sender, content, captured_at
         FROM linux_qq_messages
         WHERE ${whereSql}
         ORDER BY msg_date DESC, msg_time DESC, seq DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, options.limit, options.offset) as Array<{
      id: number
      instance_name: string
      chat_name: string
      msg_date: string
      msg_time: string
      sender: string
      content: string
      captured_at: number
    }>

    return {
      total: totalRow?.cnt ?? 0,
      items: rows.map((row) => ({
        id: row.id,
        instanceName: row.instance_name,
        chatName: row.chat_name,
        msgDate: row.msg_date,
        msgTime: row.msg_time,
        sender: row.sender,
        content: row.content,
        capturedAt: row.captured_at,
      })),
    }
  }

  getAvatars(
    instanceName: string
  ): Map<string, { dataUrl: string; updatedAt: number }> {
    const rows = this.db
      .prepare(
        "SELECT label, data_url, updated_at FROM linux_qq_avatars WHERE instance_name = ?"
      )
      .all(instanceName) as Array<{
      label: string
      data_url: string
      updated_at: number
    }>
    const map = new Map<string, { dataUrl: string; updatedAt: number }>()
    for (const row of rows) {
      map.set(row.label, {
        dataUrl: row.data_url,
        updatedAt: row.updated_at,
      })
    }
    return map
  }

  upsertAvatars(
    instanceName: string,
    entries: Array<{ label: string; dataUrl: string }>
  ): void {
    if (entries.length === 0) return
    const now = Date.now()
    const stmt = this.db.prepare(
      `INSERT INTO linux_qq_avatars (instance_name, label, data_url, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(instance_name, label) DO UPDATE SET
         data_url = excluded.data_url,
         updated_at = excluded.updated_at`
    )
    this.db.exec("BEGIN")
    try {
      for (const entry of entries) {
        const label = entry.label.trim()
        if (!label || !entry.dataUrl) continue
        stmt.run(instanceName, label, entry.dataUrl, now)
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }
}

let singleton: LinuxQqStore | null = null

export const getLinuxQqStore = (): LinuxQqStore => {
  if (!singleton) singleton = new LinuxQqStore()
  return singleton
}
