import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  GroupStageLine,
  GroupStageLineCreateBody,
  GroupStageLineStatus,
  GroupStageLineTrigger,
  GroupStageLineUpdateBody,
  GroupStagePacing,
  GroupStageScene,
  GroupStageSceneCreateBody,
  GroupStageSceneUpdateBody,
  GroupStageSlot,
} from "@shared/api-contract"
import {
  GroupStageLineStatusSchema,
  GroupStageLineTriggerSchema,
  GroupStagePacingSchema,
  GroupStageSlotSchema,
} from "@shared/api-contract/schemas/group-stage"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS group_stage_scenes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    target_group_id TEXT NOT NULL DEFAULT '',
    target_group_name TEXT NOT NULL DEFAULT '',
    raw_material TEXT NOT NULL DEFAULT '',
    style_notes TEXT NOT NULL DEFAULT '',
    pacing TEXT NOT NULL DEFAULT 'normal',
    target_turns INTEGER NOT NULL DEFAULT 10,
    provider_id TEXT NOT NULL DEFAULT '',
    model_id TEXT NOT NULL DEFAULT '',
    thinking_level TEXT NOT NULL DEFAULT '',
    slots_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS group_stage_lines (
    id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    slot_id TEXT NOT NULL,
    speaker_label TEXT NOT NULL,
    text TEXT NOT NULL,
    delay_sec INTEGER NOT NULL DEFAULT 8,
    trigger TEXT NOT NULL DEFAULT 'after_prev',
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    sent_at INTEGER,
    error TEXT,
    FOREIGN KEY (scene_id) REFERENCES group_stage_scenes(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_group_stage_lines_scene
    ON group_stage_lines (scene_id, position);
`

type SceneRow = {
  id: string
  name: string
  target_group_id: string
  target_group_name: string
  raw_material: string
  style_notes: string
  pacing: string
  target_turns: number
  provider_id: string
  model_id: string
  thinking_level: string
  slots_json: string
  created_at: number
  updated_at: number
}

type LineRow = {
  id: string
  scene_id: string
  position: number
  slot_id: string
  speaker_label: string
  text: string
  delay_sec: number
  trigger: string
  note: string
  status: string
  sent_at: number | null
  error: string | null
}

const parseSlots = (raw: string): GroupStageSlot[] => {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("slots_json 不是数组")
    }
    const result: GroupStageSlot[] = []
    for (const item of parsed) {
      result.push(GroupStageSlotSchema.parse(item))
    }
    return result
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析群聊编排角色槽位失败：${detail}`, {
      tag: "group-stage",
    })
    throw new PublicOperationError(500, `角色槽位数据损坏：${detail}`)
  }
}

const parsePacing = (raw: string): GroupStagePacing =>
  GroupStagePacingSchema.safeParse(raw).data ?? "normal"

const parseTrigger = (raw: string): GroupStageLineTrigger =>
  GroupStageLineTriggerSchema.safeParse(raw).data ?? "after_prev"

const parseLineStatus = (raw: string): GroupStageLineStatus =>
  GroupStageLineStatusSchema.safeParse(raw).data ?? "pending"

const rowToScene = (row: SceneRow): GroupStageScene => ({
  id: row.id,
  name: row.name,
  targetGroupId: row.target_group_id,
  targetGroupName: row.target_group_name,
  rawMaterial: row.raw_material,
  styleNotes: row.style_notes,
  pacing: parsePacing(row.pacing),
  targetTurns: row.target_turns,
  providerId: row.provider_id,
  modelId: row.model_id,
  thinkingLevel: row.thinking_level,
  slots: parseSlots(row.slots_json),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const rowToLine = (row: LineRow): GroupStageLine => ({
  id: row.id,
  sceneId: row.scene_id,
  position: row.position,
  slotId: row.slot_id,
  speakerLabel: row.speaker_label,
  text: row.text,
  delaySec: row.delay_sec,
  trigger: parseTrigger(row.trigger),
  note: row.note,
  status: parseLineStatus(row.status),
  sentAt: row.sent_at,
  error: row.error,
})

export const getSlotSpeakerLabel = (slot: GroupStageSlot): string =>
  slot.kind === "android"
    ? slot.displayName
    : slot.displayName || slot.instanceName

export class GroupStageStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA journal_mode = WAL;")
    this.db.exec("PRAGMA synchronous = NORMAL;")
    this.db.exec("PRAGMA foreign_keys = ON;")
    this.db.exec(SCHEMA)
  }

  listScenes(): GroupStageScene[] {
    const rows = this.db
      .prepare("SELECT * FROM group_stage_scenes ORDER BY updated_at DESC")
      .all() as SceneRow[]
    return rows.map(rowToScene)
  }

  getScene(sceneId: string): GroupStageScene | null {
    const row = this.db
      .prepare("SELECT * FROM group_stage_scenes WHERE id = ?")
      .get(sceneId) as SceneRow | undefined
    return row ? rowToScene(row) : null
  }

  requireScene(sceneId: string): GroupStageScene {
    const scene = this.getScene(sceneId)
    if (!scene) {
      throw new PublicOperationError(404, `场景不存在：${sceneId}`)
    }
    return scene
  }

  createScene(body: GroupStageSceneCreateBody): GroupStageScene {
    const now = Date.now()
    const id = `scene_${randomUUID().slice(0, 8)}`
    this.db
      .prepare(
        `INSERT INTO group_stage_scenes (
          id, name, target_group_id, target_group_name, raw_material,
          style_notes, pacing, target_turns, provider_id, model_id,
          thinking_level, slots_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        body.name.trim(),
        (body.targetGroupId ?? "").trim(),
        (body.targetGroupName ?? "").trim(),
        body.rawMaterial ?? "",
        body.styleNotes ?? "",
        body.pacing ?? "normal",
        body.targetTurns ?? 10,
        (body.providerId ?? "").trim(),
        (body.modelId ?? "").trim(),
        (body.thinkingLevel ?? "").trim(),
        JSON.stringify(body.slots ?? []),
        now,
        now
      )
    return this.requireScene(id)
  }

  updateScene(
    sceneId: string,
    body: GroupStageSceneUpdateBody
  ): GroupStageScene {
    const current = this.requireScene(sceneId)
    const now = Date.now()
    this.db
      .prepare(
        `UPDATE group_stage_scenes SET
          name = ?,
          target_group_id = ?,
          target_group_name = ?,
          raw_material = ?,
          style_notes = ?,
          pacing = ?,
          target_turns = ?,
          provider_id = ?,
          model_id = ?,
          thinking_level = ?,
          slots_json = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(
        body.name !== undefined ? body.name.trim() : current.name,
        body.targetGroupId !== undefined
          ? body.targetGroupId.trim()
          : current.targetGroupId,
        body.targetGroupName !== undefined
          ? body.targetGroupName.trim()
          : current.targetGroupName,
        body.rawMaterial !== undefined ? body.rawMaterial : current.rawMaterial,
        body.styleNotes !== undefined ? body.styleNotes : current.styleNotes,
        body.pacing ?? current.pacing,
        body.targetTurns ?? current.targetTurns,
        body.providerId !== undefined
          ? body.providerId.trim()
          : current.providerId,
        body.modelId !== undefined ? body.modelId.trim() : current.modelId,
        body.thinkingLevel !== undefined
          ? body.thinkingLevel.trim()
          : current.thinkingLevel,
        JSON.stringify(body.slots ?? current.slots),
        now,
        sceneId
      )
    return this.requireScene(sceneId)
  }

  deleteScene(sceneId: string): void {
    this.requireScene(sceneId)
    this.db.prepare("DELETE FROM group_stage_scenes WHERE id = ?").run(sceneId)
  }

  listLines(sceneId: string): GroupStageLine[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM group_stage_lines WHERE scene_id = ? ORDER BY position ASC"
      )
      .all(sceneId) as LineRow[]
    return rows.map(rowToLine)
  }

  getLineStats(sceneId: string): { lineCount: number; sentCount: number } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent
         FROM group_stage_lines WHERE scene_id = ?`
      )
      .get(sceneId) as { total: number; sent: number | null }
    return {
      lineCount: Number(row?.total ?? 0),
      sentCount: Number(row?.sent ?? 0),
    }
  }

  addLine(sceneId: string, body: GroupStageLineCreateBody): GroupStageLine {
    const scene = this.requireScene(sceneId)
    const maxRow = this.db
      .prepare(
        "SELECT COALESCE(MAX(position), -1) AS max_pos FROM group_stage_lines WHERE scene_id = ?"
      )
      .get(sceneId) as { max_pos: number }
    const position = Number(maxRow?.max_pos ?? -1) + 1
    const matchedSlot = scene.slots.find((item) => item.id === body.slotId)
    const speakerLabel =
      body.speakerLabel?.trim() ||
      (matchedSlot ? getSlotSpeakerLabel(matchedSlot) : body.slotId)
    const id = `line_${randomUUID().slice(0, 8)}`
    this.db
      .prepare(
        `INSERT INTO group_stage_lines (
          id, scene_id, position, slot_id, speaker_label, text,
          delay_sec, trigger, note, status, sent_at, error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL)`
      )
      .run(
        id,
        sceneId,
        position,
        body.slotId,
        speakerLabel,
        body.text.trim(),
        body.delaySec ?? 8,
        body.trigger ?? "after_prev",
        (body.note ?? "").trim()
      )
    this.touchScene(sceneId)
    return this.requireLine(sceneId, id)
  }

  replaceOrAppendCompiledLines(
    sceneId: string,
    mode: "replace" | "append",
    drafts: {
      slotId: string
      speakerLabel: string
      text: string
      delaySec: number
      trigger: GroupStageLineTrigger
      note: string
    }[]
  ): GroupStageLine[] {
    this.requireScene(sceneId)
    const insertStmt = this.db.prepare(
      `INSERT INTO group_stage_lines (
        id, scene_id, position, slot_id, speaker_label, text,
        delay_sec, trigger, note, status, sent_at, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL)`
    )
    this.db.exec("BEGIN IMMEDIATE;")
    try {
      let startPos = 0
      if (mode === "replace") {
        this.db
          .prepare("DELETE FROM group_stage_lines WHERE scene_id = ?")
          .run(sceneId)
      } else {
        const maxRow = this.db
          .prepare(
            "SELECT COALESCE(MAX(position), -1) AS max_pos FROM group_stage_lines WHERE scene_id = ?"
          )
          .get(sceneId) as { max_pos: number }
        startPos = Number(maxRow?.max_pos ?? -1) + 1
      }
      drafts.forEach((draft, idx) => {
        insertStmt.run(
          `line_${randomUUID().slice(0, 8)}`,
          sceneId,
          startPos + idx,
          draft.slotId,
          draft.speakerLabel,
          draft.text,
          draft.delaySec,
          draft.trigger,
          draft.note
        )
      })
      this.touchScene(sceneId)
      this.db.exec("COMMIT;")
    } catch (error) {
      this.db.exec("ROLLBACK;")
      throw error
    }
    return this.listLines(sceneId)
  }

  updateLine(
    sceneId: string,
    lineId: string,
    body: GroupStageLineUpdateBody
  ): GroupStageLine {
    const scene = this.requireScene(sceneId)
    const current = this.requireLine(sceneId, lineId)
    const nextSlotId = body.slotId ?? current.slotId
    const matchedSlot = scene.slots.find((item) => item.id === nextSlotId)
    const nextSpeakerLabel =
      body.speakerLabel !== undefined
        ? body.speakerLabel.trim()
        : body.slotId && matchedSlot
          ? getSlotSpeakerLabel(matchedSlot)
          : current.speakerLabel
    this.db
      .prepare(
        `UPDATE group_stage_lines SET
          slot_id = ?,
          speaker_label = ?,
          text = ?,
          delay_sec = ?,
          trigger = ?,
          note = ?,
          status = ?
        WHERE scene_id = ? AND id = ?`
      )
      .run(
        nextSlotId,
        nextSpeakerLabel,
        body.text !== undefined ? body.text.trim() : current.text,
        body.delaySec ?? current.delaySec,
        body.trigger ?? current.trigger,
        body.note !== undefined ? body.note.trim() : current.note,
        body.status ?? current.status,
        sceneId,
        lineId
      )
    this.touchScene(sceneId)
    return this.requireLine(sceneId, lineId)
  }

  setLineExecutionState(
    sceneId: string,
    lineId: string,
    patch: {
      status: GroupStageLineStatus
      sentAt?: number | null
      error?: string | null
    }
  ): GroupStageLine {
    this.db
      .prepare(
        `UPDATE group_stage_lines SET
          status = ?,
          sent_at = ?,
          error = ?
        WHERE scene_id = ? AND id = ?`
      )
      .run(
        patch.status,
        patch.sentAt === undefined ? null : patch.sentAt,
        patch.error === undefined ? null : patch.error,
        sceneId,
        lineId
      )
    return this.requireLine(sceneId, lineId)
  }

  deleteLine(sceneId: string, lineId: string): GroupStageLine[] {
    this.requireLine(sceneId, lineId)
    this.db.exec("BEGIN IMMEDIATE;")
    try {
      this.db
        .prepare("DELETE FROM group_stage_lines WHERE scene_id = ? AND id = ?")
        .run(sceneId, lineId)
      this.normalizePositions(sceneId)
      this.touchScene(sceneId)
      this.db.exec("COMMIT;")
    } catch (error) {
      this.db.exec("ROLLBACK;")
      throw error
    }
    return this.listLines(sceneId)
  }

  reorderLines(sceneId: string, lineIds: string[]): GroupStageLine[] {
    this.requireScene(sceneId)
    const current = this.listLines(sceneId)
    const currentSet = new Set(current.map((line) => line.id))
    const uniqueOrdered = lineIds.filter((id) => currentSet.has(id))
    const remaining = current
      .map((line) => line.id)
      .filter((id) => !uniqueOrdered.includes(id))
    const finalOrder = [...uniqueOrdered, ...remaining]
    const updateStmt = this.db.prepare(
      "UPDATE group_stage_lines SET position = ? WHERE scene_id = ? AND id = ?"
    )
    this.db.exec("BEGIN IMMEDIATE;")
    try {
      finalOrder.forEach((id, idx) => {
        updateStmt.run(idx, sceneId, id)
      })
      this.touchScene(sceneId)
      this.db.exec("COMMIT;")
    } catch (error) {
      this.db.exec("ROLLBACK;")
      throw error
    }
    return this.listLines(sceneId)
  }

  resetLines(sceneId: string): GroupStageLine[] {
    this.requireScene(sceneId)
    this.db
      .prepare(
        `UPDATE group_stage_lines
         SET status = 'pending', sent_at = NULL, error = NULL
         WHERE scene_id = ?`
      )
      .run(sceneId)
    this.touchScene(sceneId)
    return this.listLines(sceneId)
  }

  requireLine(sceneId: string, lineId: string): GroupStageLine {
    const row = this.db
      .prepare("SELECT * FROM group_stage_lines WHERE scene_id = ? AND id = ?")
      .get(sceneId, lineId) as LineRow | undefined
    if (!row) {
      throw new PublicOperationError(404, `台词不存在：${lineId}`)
    }
    return rowToLine(row)
  }

  private normalizePositions(sceneId: string): void {
    const rows = this.db
      .prepare(
        "SELECT id FROM group_stage_lines WHERE scene_id = ? ORDER BY position ASC"
      )
      .all(sceneId) as { id: string }[]
    const stmt = this.db.prepare(
      "UPDATE group_stage_lines SET position = ? WHERE id = ?"
    )
    rows.forEach((row, idx) => {
      stmt.run(idx, row.id)
    })
  }

  private touchScene(sceneId: string): void {
    this.db
      .prepare("UPDATE group_stage_scenes SET updated_at = ? WHERE id = ?")
      .run(Date.now(), sceneId)
  }
}

let sharedStore: GroupStageStore | null = null

export const getGroupStageStore = (): GroupStageStore => {
  sharedStore ??= new GroupStageStore(SETTINGS_DATABASE_FILE)
  return sharedStore
}
