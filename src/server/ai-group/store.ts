import { randomUUID } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR, SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  AiGroupActivityStatus,
  AiGroupConsensusItem,
  AiGroupMeme,
  AiGroupMemeCreate,
  AiGroupMemeUpdate,
  AiGroupMessage,
  AiGroupMood,
  AiGroupPersonaState,
  AiGroupPersonaUpdate,
  AiGroupSettings,
  AiGroupSettingsUpdate,
  AiGroupSourceAccount,
} from "@shared/api-contract"
import {
  AiGroupMoodSchema,
  AiGroupSettingsSchema,
  AiGroupSourceAccountSchema,
} from "@shared/api-contract/schemas/ai-group"
import { ApiPath } from "@shared/api-path"
import { DEFAULT_MEME_SEEDS, renderMemeSvg } from "./default-memes"
import {
  findPersonaProfile,
  GROUP_PERSONAS,
  type PersonaProfile,
} from "./personas"

/** 单张上传梗图读入内存解码的体积上限（防 OOM）。 */
const MAX_MEME_BYTES = 8 * 1024 * 1024

const MEMES_DIR = path.join(DATA_DIR, "ai-group-memes")

const MIME_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
}

const parseSourceAccounts = (
  raw: string | undefined,
  fallback: readonly AiGroupSourceAccount[]
): AiGroupSourceAccount[] => {
  if (!raw) return [...fallback]
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const valid = parsed
        .map((item) => AiGroupSourceAccountSchema.safeParse(item))
        .filter((res) => res.success)
        .map((res) => res.data)
      if (valid.length > 0) return valid
    }
  } catch {
    // 坏 JSON 退回默认账号映射。
  }
  return [...fallback]
}

const DEFAULT_SETTINGS: AiGroupSettings = {
  providerId: null,
  modelId: null,
  autoChatEnabled: false,
  autoChatIntervalSec: 120,
  useScheduleGate: true,
  showThoughts: false,
  paceMode: "realistic",
  groupMode: "warmup",
  dailyGroupCap: 50,
  scenePrompt: "",
}

/** 不同角色的日常发言预算（10 人合计一天约几十条，保持低存在感）。 */
const DEFAULT_DAILY_CAP: Record<string, number> = {
  renpingsheng: 8,
  daigetang: 7,
  chenmeite: 5,
  kunrouter: 6,
  francis: 5,
  boluomianbao: 6,
  zilv: 5,
  naixin: 5,
  stevent: 4,
  bananotree: 5,
}

let database: DatabaseSync | null = null

const parseStringArray = (
  raw: string,
  fallback: readonly string[]
): string[] => {
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string")
    }
  } catch {
    // 坏 JSON 退回默认集合，避免页面打不开。
  }
  return [...fallback]
}

const memeFileUrl = (id: string): string =>
  ApiPath.aiGroupMemeFile.replace(":memeId", encodeURIComponent(id))

const db = (): DatabaseSync => {
  if (database) return database
  mkdirSync(path.dirname(SETTINGS_DATABASE_FILE), { recursive: true })
  mkdirSync(MEMES_DIR, { recursive: true })
  database = new DatabaseSync(SETTINGS_DATABASE_FILE, { timeout: 5000 })
  database.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS ai_group_settings (
      id INTEGER PRIMARY KEY CHECK(id=1),
      settings TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_group_persona_states (
      persona_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      mood TEXT NOT NULL DEFAULT '正常',
      energy INTEGER NOT NULL DEFAULT 80,
      busy_reason TEXT NOT NULL DEFAULT '',
      known_json TEXT NOT NULL DEFAULT '[]',
      blind_spots_json TEXT NOT NULL DEFAULT '[]',
      learned_json TEXT NOT NULL DEFAULT '[]',
      faded_json TEXT NOT NULL DEFAULT '[]',
      message_count INTEGER NOT NULL DEFAULT 0,
      last_spoke_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS ai_group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_type TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      reply_to_id INTEGER,
      meme_id TEXT,
      burst_id TEXT,
      thought TEXT,
      ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_group_messages_ts ON ai_group_messages(ts);
    CREATE TABLE IF NOT EXISTS ai_group_memes (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      kind TEXT NOT NULL DEFAULT 'image',
      file_name TEXT NOT NULL,
      mime TEXT NOT NULL DEFAULT 'image/png',
      use_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_group_consensus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      text TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
  `)
  seedInitialData(database)
  // 安全增量迁移：给旧库补齐熟悉度与每日上限列，不丢已有状态。
  const cols = database
    .prepare("PRAGMA table_info(ai_group_persona_states)")
    .all() as Array<{ name: string }>
  const colNames = new Set(cols.map((c) => c.name))
  if (!colNames.has("familiarity")) {
    database.exec(
      "ALTER TABLE ai_group_persona_states ADD COLUMN familiarity INTEGER NOT NULL DEFAULT 15"
    )
  }
  if (!colNames.has("daily_cap")) {
    database.exec(
      "ALTER TABLE ai_group_persona_states ADD COLUMN daily_cap INTEGER NOT NULL DEFAULT 6"
    )
  }
  if (!colNames.has("source_names_json")) {
    database.exec(
      "ALTER TABLE ai_group_persona_states ADD COLUMN source_names_json TEXT NOT NULL DEFAULT ''"
    )
  }
  if (!colNames.has("source_accounts_json")) {
    database.exec(
      "ALTER TABLE ai_group_persona_states ADD COLUMN source_accounts_json TEXT NOT NULL DEFAULT ''"
    )
  }
  if (!colNames.has("strengths_json")) {
    database.exec(
      "ALTER TABLE ai_group_persona_states ADD COLUMN strengths_json TEXT NOT NULL DEFAULT ''"
    )
  }
  if (!colNames.has("hobbies_json")) {
    database.exec(
      "ALTER TABLE ai_group_persona_states ADD COLUMN hobbies_json TEXT NOT NULL DEFAULT ''"
    )
  }
  const msgCols = database
    .prepare("PRAGMA table_info(ai_group_messages)")
    .all() as Array<{ name: string }>
  if (!msgCols.some((c) => c.name === "reaction")) {
    database.exec("ALTER TABLE ai_group_messages ADD COLUMN reaction INTEGER")
  }
  return database
}

const seedInitialData = (conn: DatabaseSync): void => {
  const now = Date.now()
  conn
    .prepare(
      `INSERT INTO ai_group_settings(id, settings, updated_at)
       VALUES(1, ?, ?) ON CONFLICT(id) DO NOTHING`
    )
    .run(JSON.stringify(DEFAULT_SETTINGS), now)

  const insertPersona = conn.prepare(`
    INSERT INTO ai_group_persona_states(
      persona_id, enabled, mood, energy, busy_reason,
      known_json, blind_spots_json, learned_json, faded_json,
      message_count, last_spoke_at
    ) VALUES (?, 1, ?, 80, '', ?, ?, '[]', '[]', 0, NULL)
    ON CONFLICT(persona_id) DO NOTHING
  `)
  for (const persona of GROUP_PERSONAS) {
    insertPersona.run(
      persona.id,
      persona.initialMood,
      JSON.stringify(persona.known),
      JSON.stringify(persona.blindSpots)
    )
  }

  const insertMeme = conn.prepare(`
    INSERT INTO ai_group_memes(
      id, label, description, tags_json, kind, file_name, mime, use_count, created_at
    ) VALUES (?, ?, ?, ?, 'svg', ?, 'image/svg+xml', 0, ?)
    ON CONFLICT(id) DO NOTHING
  `)
  for (const seed of DEFAULT_MEME_SEEDS) {
    const fileName = `${seed.id}.svg`
    const filePath = path.join(MEMES_DIR, fileName)
    if (!existsSync(filePath)) {
      writeFileSync(filePath, renderMemeSvg(seed), "utf8")
    }
    insertMeme.run(
      seed.id,
      seed.label,
      seed.description,
      JSON.stringify(seed.tags),
      fileName,
      now
    )
  }
}

export const getGroupSettings = (): AiGroupSettings => {
  const row = db()
    .prepare("SELECT settings FROM ai_group_settings WHERE id=1")
    .get() as { settings: string } | undefined
  if (!row) return { ...DEFAULT_SETTINGS }
  try {
    return AiGroupSettingsSchema.parse({
      ...DEFAULT_SETTINGS,
      ...JSON.parse(row.settings),
    })
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export const updateGroupSettings = (
  input: AiGroupSettingsUpdate
): AiGroupSettings => {
  const merged: AiGroupSettings = {
    ...getGroupSettings(),
    ...input,
  }
  const validated = AiGroupSettingsSchema.parse(merged)
  db()
    .prepare("UPDATE ai_group_settings SET settings=?, updated_at=? WHERE id=1")
    .run(JSON.stringify(validated), Date.now())
  return validated
}

export const computeActivity = (
  profile: PersonaProfile,
  enabled: boolean,
  hour: number
): { status: AiGroupActivityStatus; label: string; weight: number } => {
  if (!enabled) return { status: "disabled", label: "已屏蔽", weight: 0 }
  const weight = profile.hourlyWeights[hour] ?? 20
  if (weight <= 8) return { status: "sleeping", label: "可能在睡", weight }
  if (weight <= 35) return { status: "idle", label: "潜水/在忙", weight }
  if (weight >= 80) return { status: "online", label: "高能在线", weight }
  return { status: "online", label: "在线摸鱼", weight }
}

type PersonaRow = {
  persona_id: string
  enabled: number
  mood: string
  energy: number
  familiarity?: number
  daily_cap?: number
  busy_reason: string
  known_json: string
  blind_spots_json: string
  strengths_json?: string
  hobbies_json?: string
  learned_json: string
  faded_json: string
  source_names_json?: string
  source_accounts_json?: string
  message_count: number
  last_spoke_at: number | null
}

const getTodayStartTs = (): number => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export const getTodayAiCounts = (): {
  total: number
  byPersona: Map<string, number>
} => {
  const rows = db()
    .prepare(
      `SELECT sender_id, COUNT(*) AS cnt FROM ai_group_messages
       WHERE sender_type='ai' AND ts>=?
       GROUP BY sender_id`
    )
    .all(getTodayStartTs()) as Array<{ sender_id: string; cnt: number }>
  const byPersona = new Map<string, number>()
  let total = 0
  for (const r of rows) {
    byPersona.set(r.sender_id, r.cnt)
    total += r.cnt
  }
  return { total, byPersona }
}

const mapPersonaRow = (
  profile: PersonaProfile,
  row: PersonaRow | undefined,
  hour: number,
  todayCount: number
): AiGroupPersonaState => {
  const enabled = row ? row.enabled === 1 : true
  const parsedMood = AiGroupMoodSchema.safeParse(row?.mood)
  const mood: AiGroupMood = parsedMood.success
    ? parsedMood.data
    : profile.initialMood
  const activity = computeActivity(profile, enabled, hour)
  const defaultCap = DEFAULT_DAILY_CAP[profile.id] ?? 6
  return {
    id: profile.id,
    name: profile.name,
    shortName: profile.shortName,
    avatarColor: profile.avatarColor,
    badge: profile.badge,
    origin: profile.origin,
    tagline: profile.tagline,
    gender: profile.gender,
    age: profile.age,
    city: profile.city,
    occupation: profile.occupation,
    sourceNames: row?.source_names_json
      ? parseStringArray(row.source_names_json, profile.sourceNames)
      : [...profile.sourceNames],
    sourceAccounts: parseSourceAccounts(
      row?.source_accounts_json,
      profile.sourceAccounts
    ),
    enabled,
    mood,
    energy: row?.energy ?? 80,
    familiarity: row?.familiarity ?? 15,
    dailyCap: row?.daily_cap ?? defaultCap,
    todayCount,
    busyReason: row?.busy_reason ?? "",
    activityStatus: activity.status,
    activityLabel: row?.busy_reason ? row.busy_reason : activity.label,
    peakHours: profile.peakHours,
    known: row
      ? parseStringArray(row.known_json, profile.known)
      : [...profile.known],
    blindSpots: row
      ? parseStringArray(row.blind_spots_json, profile.blindSpots)
      : [...profile.blindSpots],
    strengths: row?.strengths_json
      ? parseStringArray(row.strengths_json, profile.strengths)
      : [...profile.strengths],
    hobbies: row?.hobbies_json
      ? parseStringArray(row.hobbies_json, profile.hobbies)
      : [...profile.hobbies],
    learned: row ? parseStringArray(row.learned_json, []) : [],
    faded: row ? parseStringArray(row.faded_json, []) : [],
    catchphrases: [...profile.catchphrases],
    messageCount: row?.message_count ?? 0,
    lastSpokeAt: row?.last_spoke_at ?? null,
  }
}

export const listPersonaStates = (
  hour = new Date().getHours()
): AiGroupPersonaState[] => {
  const rows = db()
    .prepare("SELECT * FROM ai_group_persona_states")
    .all() as PersonaRow[]
  const byId = new Map(rows.map((r) => [r.persona_id, r]))
  const { byPersona } = getTodayAiCounts()
  return GROUP_PERSONAS.map((profile) =>
    mapPersonaRow(
      profile,
      byId.get(profile.id),
      hour,
      byPersona.get(profile.id) ?? 0
    )
  )
}

export const getPersonaState = (
  personaId: string,
  hour = new Date().getHours()
): AiGroupPersonaState => {
  const profile = findPersonaProfile(personaId)
  if (!profile) {
    throw new PublicOperationError(404, `群友角色不存在：${personaId}`)
  }
  const row = db()
    .prepare("SELECT * FROM ai_group_persona_states WHERE persona_id=?")
    .get(personaId) as PersonaRow | undefined
  const { byPersona } = getTodayAiCounts()
  return mapPersonaRow(profile, row, hour, byPersona.get(personaId) ?? 0)
}

export const updatePersonaState = (
  personaId: string,
  input: AiGroupPersonaUpdate
): AiGroupPersonaState => {
  const current = getPersonaState(personaId)
  const nextEnabled = input.enabled ?? current.enabled
  const nextMood = input.mood ?? current.mood
  const nextEnergy = input.energy ?? current.energy
  const nextFamiliarity = input.familiarity ?? current.familiarity
  const nextDailyCap = input.dailyCap ?? current.dailyCap
  const nextBusy = input.busyReason ?? current.busyReason
  const nextKnown = input.known ?? current.known
  const nextBlind = input.blindSpots ?? current.blindSpots
  const nextStrengths = input.strengths ?? current.strengths
  const nextHobbies = input.hobbies ?? current.hobbies
  const nextLearned = input.learned ?? current.learned
  const nextFaded = input.faded ?? current.faded
  const nextSourceNames = input.sourceNames ?? current.sourceNames
  const nextSourceAccounts = input.sourceAccounts ?? current.sourceAccounts
  db()
    .prepare(`
      UPDATE ai_group_persona_states
      SET enabled=?, mood=?, energy=?, familiarity=?, daily_cap=?, busy_reason=?,
          known_json=?, blind_spots_json=?, strengths_json=?, hobbies_json=?,
          learned_json=?, faded_json=?, source_names_json=?, source_accounts_json=?
      WHERE persona_id=?
    `)
    .run(
      nextEnabled ? 1 : 0,
      nextMood,
      nextEnergy,
      nextFamiliarity,
      nextDailyCap,
      nextBusy,
      JSON.stringify(nextKnown),
      JSON.stringify(nextBlind),
      JSON.stringify(nextStrengths),
      JSON.stringify(nextHobbies),
      JSON.stringify(nextLearned),
      JSON.stringify(nextFaded),
      JSON.stringify(nextSourceNames),
      JSON.stringify(nextSourceAccounts),
      personaId
    )
  return getPersonaState(personaId)
}

export const applyPersonaTurnUpdate = (
  personaId: string,
  patch: {
    mood?: AiGroupMood
    busyReason?: string
    learnedAdd?: string
    fadedAdd?: string
    familiarityDelta?: number
  },
  spoke: boolean
): void => {
  const current = getPersonaState(personaId)
  const learned = [...current.learned]
  const faded = [...current.faded]
  if (patch.learnedAdd) {
    const clean = patch.learnedAdd.trim().slice(0, 60)
    if (clean && !learned.includes(clean)) {
      learned.unshift(clean)
      if (learned.length > 30) learned.pop()
    }
  }
  if (patch.fadedAdd) {
    const clean = patch.fadedAdd.trim().slice(0, 60)
    if (clean && !faded.includes(clean)) {
      faded.unshift(clean)
      if (faded.length > 20) faded.pop()
    }
  }
  const delta = Math.max(
    -3,
    Math.min(3, Math.round(patch.familiarityDelta ?? 0))
  )
  const nextFamiliarity = Math.max(
    0,
    Math.min(100, current.familiarity + delta)
  )
  db()
    .prepare(`
      UPDATE ai_group_persona_states
      SET mood=?, familiarity=?, busy_reason=?, learned_json=?, faded_json=?,
          message_count=message_count+?, last_spoke_at=COALESCE(?, last_spoke_at)
      WHERE persona_id=?
    `)
    .run(
      patch.mood ?? current.mood,
      nextFamiliarity,
      patch.busyReason !== undefined
        ? patch.busyReason.slice(0, 40)
        : current.busyReason,
      JSON.stringify(learned),
      JSON.stringify(faded),
      spoke ? 1 : 0,
      spoke ? Date.now() : null,
      personaId
    )
}

type MemeRow = {
  id: string
  label: string
  description: string
  tags_json: string
  kind: "svg" | "image"
  file_name: string
  mime: string
  use_count: number
  created_at: number
}

const mapMemeRow = (row: MemeRow): AiGroupMeme => ({
  id: row.id,
  label: row.label,
  description: row.description,
  tags: parseStringArray(row.tags_json, []),
  kind: row.kind,
  mime: row.mime,
  fileUrl: memeFileUrl(row.id),
  useCount: row.use_count,
  createdAt: row.created_at,
})

export const listMemes = (): AiGroupMeme[] => {
  const rows = db()
    .prepare(
      "SELECT * FROM ai_group_memes ORDER BY created_at DESC, use_count DESC"
    )
    .all() as MemeRow[]
  return rows.map(mapMemeRow)
}

export const getMemeRow = (memeId: string): MemeRow | undefined =>
  db().prepare("SELECT * FROM ai_group_memes WHERE id=?").get(memeId) as
    | MemeRow
    | undefined

export const readMemeFile = (
  memeId: string
): { buffer: Buffer; mime: string } => {
  const row = getMemeRow(memeId)
  if (!row) throw new PublicOperationError(404, "梗图不存在")
  const resolved = path.resolve(MEMES_DIR, path.basename(row.file_name))
  if (!resolved.startsWith(MEMES_DIR + path.sep) || !existsSync(resolved)) {
    throw new PublicOperationError(404, "梗图文件缺失")
  }
  return { buffer: readFileSync(resolved), mime: row.mime }
}

export const createMeme = (input: AiGroupMemeCreate): AiGroupMeme => {
  const rawData = input.data.trim()
  let mime = input.mime
  let base64 = rawData
  const dataUrlMatch = rawData.match(/^data:([^;]+);base64,(.+)$/s)
  if (dataUrlMatch) {
    const matchedMime = dataUrlMatch[1]?.toLowerCase() ?? ""
    if (matchedMime in MIME_EXT) {
      mime = matchedMime as AiGroupMemeCreate["mime"]
    }
    base64 = dataUrlMatch[2] ?? ""
  }
  const buffer = Buffer.from(base64, "base64")
  if (buffer.length === 0) {
    throw new PublicOperationError(400, "图片数据无效")
  }
  if (buffer.length > MAX_MEME_BYTES) {
    throw new PublicOperationError(400, "单张梗图不能超过 8 MB")
  }
  const ext = MIME_EXT[mime] ?? ".png"
  const id = `meme-${randomUUID().slice(0, 12)}`
  const fileName = `${id}${ext}`
  mkdirSync(MEMES_DIR, { recursive: true })
  writeFileSync(path.join(MEMES_DIR, fileName), buffer)
  const kind: "svg" | "image" = mime === "image/svg+xml" ? "svg" : "image"
  const now = Date.now()
  const tags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
  db()
    .prepare(`
      INSERT INTO ai_group_memes(
        id, label, description, tags_json, kind, file_name, mime, use_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `)
    .run(
      id,
      input.label.trim(),
      input.description.trim(),
      JSON.stringify(tags),
      kind,
      fileName,
      mime,
      now
    )
  const row = getMemeRow(id)
  if (!row) throw new PublicOperationError(500, "梗图写入失败")
  return mapMemeRow(row)
}

export const updateMeme = (
  memeId: string,
  input: AiGroupMemeUpdate
): AiGroupMeme => {
  const row = getMemeRow(memeId)
  if (!row) throw new PublicOperationError(404, "梗图不存在")
  const label = input.label?.trim() ?? row.label
  const description =
    input.description !== undefined ? input.description.trim() : row.description
  const tags =
    input.tags !== undefined
      ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
      : parseStringArray(row.tags_json, [])
  db()
    .prepare(
      "UPDATE ai_group_memes SET label=?, description=?, tags_json=? WHERE id=?"
    )
    .run(label, description, JSON.stringify(tags), memeId)
  const updated = getMemeRow(memeId)
  if (!updated) throw new PublicOperationError(500, "梗图更新失败")
  return mapMemeRow(updated)
}

export const deleteMeme = (memeId: string): void => {
  const row = getMemeRow(memeId)
  if (!row) throw new PublicOperationError(404, "梗图不存在")
  db().prepare("DELETE FROM ai_group_memes WHERE id=?").run(memeId)
  const resolved = path.resolve(MEMES_DIR, path.basename(row.file_name))
  if (resolved.startsWith(MEMES_DIR + path.sep) && existsSync(resolved)) {
    rmSync(resolved, { force: true })
  }
}

export const incrementMemeUseCount = (memeId: string): void => {
  db()
    .prepare("UPDATE ai_group_memes SET use_count=use_count+1 WHERE id=?")
    .run(memeId)
}

type MessageRow = {
  id: number
  sender_type: "user" | "ai" | "system" | "coach"
  sender_id: string
  sender_name: string
  text: string
  reply_to_id: number | null
  meme_id: string | null
  burst_id: string | null
  thought: string | null
  reaction?: number | null
  ts: number
}

const mapMessages = (rows: MessageRow[]): AiGroupMessage[] => {
  const memes = new Map(listMemes().map((m) => [m.id, m]))
  return rows.map((row) => ({
    id: row.id,
    senderType: row.sender_type,
    senderId: row.sender_id,
    senderName: row.sender_name,
    text: row.text,
    replyToId: row.reply_to_id,
    memeId: row.meme_id,
    meme: row.meme_id ? (memes.get(row.meme_id) ?? null) : null,
    burstId: row.burst_id,
    thought: row.thought,
    reaction: row.reaction === 1 ? 1 : row.reaction === -1 ? -1 : null,
    ts: row.ts,
  }))
}

export const listMessages = (limit = 200): AiGroupMessage[] => {
  const rows = db()
    .prepare(
      `SELECT * FROM (
         SELECT * FROM ai_group_messages ORDER BY id DESC LIMIT ?
       ) ORDER BY id ASC`
    )
    .all(limit) as MessageRow[]
  return mapMessages(rows)
}

export const insertMessage = (params: {
  senderType: "user" | "ai" | "system" | "coach"
  senderId: string
  senderName: string
  text: string
  replyToId?: number | null
  memeId?: string | null
  burstId?: string | null
  thought?: string | null
}): AiGroupMessage => {
  if (params.memeId && !getMemeRow(params.memeId)) {
    throw new PublicOperationError(400, `梗图不存在：${params.memeId}`)
  }
  const ts = Date.now()
  const res = db()
    .prepare(`
      INSERT INTO ai_group_messages(
        sender_type, sender_id, sender_name, text, reply_to_id, meme_id, burst_id, thought, ts
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.senderType,
      params.senderId,
      params.senderName,
      params.text,
      params.replyToId ?? null,
      params.memeId ?? null,
      params.burstId ?? null,
      params.thought ?? null,
      ts
    )
  if (params.memeId) incrementMemeUseCount(params.memeId)
  const id = Number(res.lastInsertRowid)
  const row = db()
    .prepare("SELECT * FROM ai_group_messages WHERE id=?")
    .get(id) as MessageRow | undefined
  if (!row) throw new PublicOperationError(500, "消息写入失败")
  return mapMessages([row])[0] as AiGroupMessage
}

const MEMORY_STOP_WORDS = new Set([
  "什么",
  "怎么",
  "为什么",
  "不是",
  "没有",
  "可以",
  "不能",
  "是不是",
  "有没有",
  "那个",
  "这个",
  "这些",
  "那些",
  "之前",
  "刚才",
  "记得",
  "说过",
  "你说",
  "我记得",
  "我们",
  "你们",
  "他们",
  "自己",
  "一下",
  "现在",
  "时候",
  "知道",
  "觉得",
  "感觉",
  "好像",
  "应该",
  "就是",
  "还是",
  "或者",
  "因为",
  "所以",
  "如果",
  "虽然",
  "但是",
  "一个",
  "东西",
  "意思",
  "问题",
  "真的",
  "确实",
])

const escapeLike = (term: string): string => term.replace(/[\\%_]/g, "\\$&")

/** 从查询文本里提取少量适合检索历史消息的关键词（零外部依赖，纯本地分词）。 */
export const extractMemoryQueryTerms = (text: string): string[] => {
  const cleaned = text
    .toLowerCase()
    .replace(/@\S+/g, " ")
    .replace(/\[[^\]]{1,8}\]/g, " ")
  const terms = new Set<string>()
  const english = cleaned.match(/[a-z0-9][a-z0-9._-]{1,24}/g) ?? []
  for (const word of english) {
    if (!MEMORY_STOP_WORDS.has(word)) terms.add(word)
  }
  const chineseRuns = cleaned.match(/[\u4e00-\u9fa5]{2,}/g) ?? []
  for (const run of chineseRuns) {
    if (run.length <= 4) {
      if (!MEMORY_STOP_WORDS.has(run)) terms.add(run)
      continue
    }
    for (let i = 0; i <= run.length - 2; i += 2) {
      const gram = run.slice(i, i + 2)
      if (!MEMORY_STOP_WORDS.has(gram)) terms.add(gram)
      if (terms.size >= 12) break
    }
  }
  return [...terms].slice(0, 8)
}

/**
 * 在最近 200 条窗口之外（id < beforeId）按关键词参数化检索更早的历史消息：
 * 优先找自己（personaId）以前说过的话，也带回少量其他群友说过的信息。
 */
export const searchEarlierMessages = (params: {
  personaId: string
  queryText: string
  beforeId: number
  selfLimit?: number
  otherLimit?: number
}): { selfHits: AiGroupMessage[]; otherHits: AiGroupMessage[] } => {
  if (params.beforeId <= 1) return { selfHits: [], otherHits: [] }
  const terms = extractMemoryQueryTerms(params.queryText)
  if (terms.length === 0) return { selfHits: [], otherHits: [] }
  const likeClause = terms
    .map(() => "LOWER(text) LIKE ? ESCAPE '\\'")
    .join(" OR ")
  const likeParams = terms.map((t) => `%${escapeLike(t)}%`)
  const selfRows = db()
    .prepare(
      `SELECT * FROM ai_group_messages
       WHERE id < ? AND sender_id = ? AND sender_type = 'ai' AND (${likeClause})
       ORDER BY id DESC LIMIT ?`
    )
    .all(
      params.beforeId,
      params.personaId,
      ...likeParams,
      params.selfLimit ?? 10
    ) as MessageRow[]
  const otherRows = db()
    .prepare(
      `SELECT * FROM ai_group_messages
       WHERE id < ? AND sender_id != ? AND sender_type NOT IN ('system', 'coach') AND (${likeClause})
       ORDER BY id DESC LIMIT ?`
    )
    .all(
      params.beforeId,
      params.personaId,
      ...likeParams,
      params.otherLimit ?? 6
    ) as MessageRow[]
  return {
    selfHits: mapMessages(selfRows.reverse()),
    otherHits: mapMessages(otherRows.reverse()),
  }
}

export const setMessageReaction = (
  messageId: number,
  reaction: 1 | -1 | null
): AiGroupMessage => {
  const existing = db()
    .prepare("SELECT id FROM ai_group_messages WHERE id=?")
    .get(messageId) as { id: number } | undefined
  if (!existing) {
    throw new PublicOperationError(404, "消息不存在")
  }
  db()
    .prepare("UPDATE ai_group_messages SET reaction=? WHERE id=?")
    .run(reaction, messageId)
  const row = db()
    .prepare("SELECT * FROM ai_group_messages WHERE id=?")
    .get(messageId) as MessageRow | undefined
  if (!row) throw new PublicOperationError(500, "更新评价失败")
  return mapMessages([row])[0] as AiGroupMessage
}

export const deleteMessage = (messageId: number): void => {
  const row = db()
    .prepare(
      "SELECT id, sender_type, sender_id FROM ai_group_messages WHERE id=?"
    )
    .get(messageId) as
    | { id: number; sender_type: string; sender_id: string }
    | undefined
  if (!row) {
    throw new PublicOperationError(404, "消息不存在")
  }
  db().prepare("DELETE FROM ai_group_messages WHERE id=?").run(messageId)
  if (row.sender_type === "ai") {
    db()
      .prepare(
        "UPDATE ai_group_persona_states SET message_count=MAX(0, message_count-1) WHERE persona_id=?"
      )
      .run(row.sender_id)
  }
}

export const listConsensus = (limit = 40): AiGroupConsensusItem[] => {
  const rows = db()
    .prepare(
      "SELECT id, text, created_at FROM ai_group_consensus ORDER BY id DESC LIMIT ?"
    )
    .all(limit) as Array<{ id: number; text: string; created_at: number }>
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    createdAt: r.created_at,
  }))
}

export const addConsensus = (rawText: string): AiGroupConsensusItem | null => {
  const text = rawText.trim().slice(0, 120)
  if (!text) return null
  const existing = listConsensus(60)
  const norm = (s: string) =>
    s.toLowerCase().replace(/[\s，,。？！?!、:：]/g, "")
  const normText = norm(text)
  if (normText.length < 3) return null
  if (existing.some((item) => norm(item.text) === normText)) return null
  const now = Date.now()
  const res = db()
    .prepare(
      "INSERT OR IGNORE INTO ai_group_consensus(text, created_at) VALUES (?, ?)"
    )
    .run(text, now)
  if (res.changes === 0) return null
  // 保持最多 40 条最新共识，防止提示词无限膨胀。
  const all = db()
    .prepare("SELECT id FROM ai_group_consensus ORDER BY id DESC")
    .all() as Array<{ id: number }>
  if (all.length > 40) {
    const deleteStmt = db().prepare("DELETE FROM ai_group_consensus WHERE id=?")
    for (const stale of all.slice(40)) {
      deleteStmt.run(stale.id)
    }
  }
  return {
    id: Number(res.lastInsertRowid),
    text,
    createdAt: now,
  }
}

export const deleteConsensus = (consensusId: number): void => {
  const res = db()
    .prepare("DELETE FROM ai_group_consensus WHERE id=?")
    .run(consensusId)
  if (res.changes === 0) {
    throw new PublicOperationError(404, "共识条目不存在")
  }
}

export const clearMessages = (): void => {
  db().exec("DELETE FROM ai_group_messages")
  db().exec(
    "UPDATE ai_group_persona_states SET message_count=0, last_spoke_at=NULL"
  )
}
