import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  NotificationItem,
  NotificationLevel,
  NotificationsResponse,
} from "@shared/api-contract"

const MAX_ITEMS = 200

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS notifications_items (
    id TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    detail TEXT,
    read_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_created
    ON notifications_items (created_at DESC);
`

type NotificationRow = {
  id: string
  level: string
  source: string
  title: string
  message: string
  detail: string | null
  read_at: number | null
  created_at: number
}

const toItem = (row: NotificationRow): NotificationItem => ({
  id: row.id,
  level:
    row.level === "error" || row.level === "warn" || row.level === "info"
      ? row.level
      : "info",
  source: row.source,
  title: row.title,
  message: row.message,
  detail: row.detail,
  readAt: row.read_at,
  createdAt: row.created_at,
})

export type NotificationCreateInput = {
  level: NotificationLevel
  source: string
  title: string
  message: string
  detail?: string | null
}

export class NotificationStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  list(limit = 50): NotificationsResponse {
    const rows = this.db
      .prepare(
        `SELECT id, level, source, title, message, detail, read_at, created_at
         FROM notifications_items
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit) as NotificationRow[]
    const unreadRow = this.db
      .prepare(
        "SELECT count(*) AS cnt FROM notifications_items WHERE read_at IS NULL"
      )
      .get() as { cnt?: number } | undefined
    return {
      unreadCount: Number(unreadRow?.cnt ?? 0),
      items: rows.map(toItem),
    }
  }

  create(input: NotificationCreateInput): NotificationItem {
    const id = randomUUID().slice(0, 12)
    const now = Date.now()
    const detail = input.detail?.trim() ? input.detail.trim() : null
    this.db
      .prepare(
        `INSERT INTO notifications_items
         (id, level, source, title, message, detail, read_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(
        id,
        input.level,
        input.source.trim().slice(0, 64) || "system",
        input.title.trim().slice(0, 120),
        input.message.trim().slice(0, 1000),
        detail ? detail.slice(0, 4000) : null,
        now
      )
    this.prune()
    return {
      id,
      level: input.level,
      source: input.source.trim().slice(0, 64) || "system",
      title: input.title.trim().slice(0, 120),
      message: input.message.trim().slice(0, 1000),
      detail: detail ? detail.slice(0, 4000) : null,
      readAt: null,
      createdAt: now,
    }
  }

  markRead(id: string): NotificationItem {
    const row = this.db
      .prepare(
        `SELECT id, level, source, title, message, detail, read_at, created_at
         FROM notifications_items WHERE id = ?`
      )
      .get(id) as NotificationRow | undefined
    if (!row) {
      throw new PublicOperationError(404, "通知不存在")
    }
    const readAt = row.read_at ?? Date.now()
    if (row.read_at === null) {
      this.db
        .prepare("UPDATE notifications_items SET read_at = ? WHERE id = ?")
        .run(readAt, id)
    }
    return toItem({ ...row, read_at: readAt })
  }

  markAllRead(): number {
    const result = this.db
      .prepare(
        "UPDATE notifications_items SET read_at = ? WHERE read_at IS NULL"
      )
      .run(Date.now())
    return Number(result.changes)
  }

  deleteOne(id: string): void {
    const result = this.db
      .prepare("DELETE FROM notifications_items WHERE id = ?")
      .run(id)
    if (Number(result.changes) === 0) {
      throw new PublicOperationError(404, "通知不存在")
    }
  }

  clear(scope: "read" | "all"): number {
    const result =
      scope === "all"
        ? this.db.prepare("DELETE FROM notifications_items").run()
        : this.db
            .prepare(
              "DELETE FROM notifications_items WHERE read_at IS NOT NULL"
            )
            .run()
    return Number(result.changes)
  }

  private prune(): void {
    this.db
      .prepare(
        `DELETE FROM notifications_items
         WHERE id NOT IN (
           SELECT id FROM notifications_items
           ORDER BY created_at DESC
           LIMIT ?
         )`
      )
      .run(MAX_ITEMS)
  }
}

let sharedStore: NotificationStore | null = null

export const getNotificationStore = (): NotificationStore => {
  sharedStore ??= new NotificationStore()
  return sharedStore
}
