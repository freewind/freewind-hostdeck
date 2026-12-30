import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  AiPersona,
  AiPersonaCreate,
  AiPersonaMood,
  AiPersonaOrigin,
  AiPersonaSourceAccount,
  AiPersonaUpdate,
} from "@shared/api-contract"
import {
  AiPersonaCreateSchema,
  AiPersonaMoodSchema,
  AiPersonaOriginSchema,
  AiPersonaSourceAccountSchema,
  AiPersonaUpdateSchema,
} from "@shared/api-contract/schemas/ai-personas"
import { DEFAULT_AI_PERSONA_SEEDS } from "./defaults"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS ai_personas_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_personas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#3b82f6',
    badge TEXT NOT NULL DEFAULT '',
    origin TEXT NOT NULL DEFAULT 'both',
    tagline TEXT NOT NULL DEFAULT '',
    gender TEXT NOT NULL DEFAULT '男',
    age INTEGER NOT NULL DEFAULT 26,
    city TEXT NOT NULL DEFAULT '',
    occupation TEXT NOT NULL DEFAULT '',
    privacy_style TEXT NOT NULL DEFAULT '',
    style_prompt TEXT NOT NULL DEFAULT '',
    anti_bait_hint TEXT NOT NULL DEFAULT '',
    inline_face_hint TEXT NOT NULL DEFAULT '',
    known_json TEXT NOT NULL DEFAULT '[]',
    blind_spots_json TEXT NOT NULL DEFAULT '[]',
    strengths_json TEXT NOT NULL DEFAULT '[]',
    hobbies_json TEXT NOT NULL DEFAULT '[]',
    catchphrases_json TEXT NOT NULL DEFAULT '[]',
    keywords_json TEXT NOT NULL DEFAULT '[]',
    examples_json TEXT NOT NULL DEFAULT '[]',
    source_names_json TEXT NOT NULL DEFAULT '[]',
    source_accounts_json TEXT NOT NULL DEFAULT '[]',
    hourly_weights_json TEXT NOT NULL,
    peak_hours TEXT NOT NULL DEFAULT '',
    median_len INTEGER NOT NULL DEFAULT 10,
    burst_prob REAL NOT NULL DEFAULT 0.5,
    quote_prob REAL NOT NULL DEFAULT 0.1,
    sticker_prob REAL NOT NULL DEFAULT 0.1,
    use_inline_faces INTEGER NOT NULL DEFAULT 1,
    allow_period INTEGER NOT NULL DEFAULT 0,
    default_mood TEXT NOT NULL DEFAULT '正常',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

const DEFAULT_HOURLY_WEIGHTS: number[] = Array.from(
  { length: 24 },
  (_, hour) => (hour < 7 ? 8 : hour < 9 ? 30 : hour < 22 ? 70 : 40)
)

type PersonaRow = {
  id: string
  name: string
  short_name: string
  avatar_color: string
  badge: string
  origin: string
  tagline: string
  gender: string
  age: number
  city: string
  occupation: string
  privacy_style: string
  style_prompt: string
  anti_bait_hint: string
  inline_face_hint: string
  known_json: string
  blind_spots_json: string
  strengths_json: string
  hobbies_json: string
  catchphrases_json: string
  keywords_json: string
  examples_json: string
  source_names_json: string
  source_accounts_json: string
  hourly_weights_json: string
  peak_hours: string
  median_len: number
  burst_prob: number
  quote_prob: number
  sticker_prob: number
  use_inline_faces: number
  allow_period: number
  default_mood: string
  created_at: number
  updated_at: number
}

type LegacyGroupPersonaRow = {
  persona_id: string
  known_json?: string
  blind_spots_json?: string
  strengths_json?: string
  hobbies_json?: string
  source_names_json?: string
  source_accounts_json?: string
}

const parseStringArray = (
  raw: string | undefined,
  fallback: readonly string[]
): string[] => {
  if (!raw) return [...fallback]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("JSON 值不是数组")
    }
    return parsed.filter((item): item is string => typeof item === "string")
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析人物字符串数组失败：${detail}`, { tag: "ai-personas" })
    throw new PublicOperationError(500, `人物配置数据损坏：${detail}`)
  }
}

const parseSourceAccounts = (
  raw: string | undefined,
  fallback: readonly AiPersonaSourceAccount[]
): AiPersonaSourceAccount[] => {
  if (!raw) return [...fallback]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("JSON 值不是数组")
    }
    return parsed.map((item) => AiPersonaSourceAccountSchema.parse(item))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析人物账号映射失败：${detail}`, { tag: "ai-personas" })
    throw new PublicOperationError(500, `人物账号配置损坏：${detail}`)
  }
}

const parseHourlyWeights = (raw: string | undefined): number[] => {
  if (!raw) return [...DEFAULT_HOURLY_WEIGHTS]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length !== 24) {
      throw new Error("作息权重数组长度不为 24")
    }
    return parsed.map((n) => {
      if (typeof n !== "number" || !Number.isFinite(n)) {
        throw new Error("作息权重包含非数值元素")
      }
      return Math.max(0, Math.min(100, n))
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析人物作息权重失败：${detail}`, { tag: "ai-personas" })
    throw new PublicOperationError(500, `人物作息配置损坏：${detail}`)
  }
}

const toPersona = (row: PersonaRow): AiPersona => {
  const originParsed = AiPersonaOriginSchema.safeParse(row.origin)
  const moodParsed = AiPersonaMoodSchema.safeParse(row.default_mood)
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    avatarColor: row.avatar_color,
    badge: row.badge,
    origin: originParsed.success ? originParsed.data : "both",
    tagline: row.tagline,
    gender: row.gender,
    age: row.age,
    city: row.city,
    occupation: row.occupation,
    privacyStyle: row.privacy_style,
    stylePrompt: row.style_prompt,
    antiBaitHint: row.anti_bait_hint,
    inlineFaceHint: row.inline_face_hint,
    known: parseStringArray(row.known_json, []),
    blindSpots: parseStringArray(row.blind_spots_json, []),
    strengths: parseStringArray(row.strengths_json, []),
    hobbies: parseStringArray(row.hobbies_json, []),
    catchphrases: parseStringArray(row.catchphrases_json, []),
    keywords: parseStringArray(row.keywords_json, []),
    examples: parseStringArray(row.examples_json, []),
    sourceNames: parseStringArray(row.source_names_json, []),
    sourceAccounts: parseSourceAccounts(row.source_accounts_json, []),
    hourlyWeights: parseHourlyWeights(row.hourly_weights_json),
    peakHours: row.peak_hours,
    medianLen: row.median_len,
    burstProb: row.burst_prob,
    quoteProb: row.quote_prob,
    stickerProb: row.sticker_prob,
    useInlineFaces: row.use_inline_faces === 1,
    allowPeriod: row.allow_period === 1,
    defaultMood: moodParsed.success ? moodParsed.data : "正常",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const readLegacyGroupPersonaMap = (
  conn: DatabaseSync
): Map<string, LegacyGroupPersonaRow> => {
  const map = new Map<string, LegacyGroupPersonaRow>()
  const exists = conn
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='ai_group_persona_states'"
    )
    .get() as { name: string } | undefined
  if (!exists) return map

  const cols = conn
    .prepare("PRAGMA table_info(ai_group_persona_states)")
    .all() as Array<{ name: string }>
  const colNames = new Set(cols.map((c) => c.name))
  const selectable = [
    "persona_id",
    "known_json",
    "blind_spots_json",
    "strengths_json",
    "hobbies_json",
    "source_names_json",
    "source_accounts_json",
  ].filter((col) => colNames.has(col))
  if (selectable.length <= 1) return map

  const rows = conn
    .prepare(`SELECT ${selectable.join(", ")} FROM ai_group_persona_states`)
    .all() as LegacyGroupPersonaRow[]
  for (const row of rows) {
    map.set(row.persona_id, row)
  }
  return map
}

const seedAndMigrateIfNeeded = (conn: DatabaseSync): void => {
  const marker = conn
    .prepare("SELECT value FROM ai_personas_meta WHERE key='seeded_v1'")
    .get() as { value: string } | undefined
  if (marker) return

  const legacyById = readLegacyGroupPersonaMap(conn)
  const baseTime = Date.now()
  const insertStmt = conn.prepare(`
    INSERT INTO ai_personas (
      id, name, short_name, avatar_color, badge, origin, tagline,
      gender, age, city, occupation, privacy_style, style_prompt,
      anti_bait_hint, inline_face_hint,
      known_json, blind_spots_json, strengths_json, hobbies_json,
      catchphrases_json, keywords_json, examples_json,
      source_names_json, source_accounts_json,
      hourly_weights_json, peak_hours, median_len,
      burst_prob, quote_prob, sticker_prob,
      use_inline_faces, allow_period, default_mood,
      created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?
    )
    ON CONFLICT(id) DO NOTHING
  `)

  conn.exec("BEGIN IMMEDIATE")
  try {
    for (let i = 0; i < DEFAULT_AI_PERSONA_SEEDS.length; i++) {
      const seed = DEFAULT_AI_PERSONA_SEEDS[i]
      if (!seed) continue
      const legacy = legacyById.get(seed.id)
      const known = legacy?.known_json
        ? parseStringArray(legacy.known_json, seed.known)
        : [...seed.known]
      const blindSpots = legacy?.blind_spots_json
        ? parseStringArray(legacy.blind_spots_json, seed.blindSpots)
        : [...seed.blindSpots]
      const strengths = legacy?.strengths_json
        ? parseStringArray(legacy.strengths_json, seed.strengths)
        : [...seed.strengths]
      const hobbies = legacy?.hobbies_json
        ? parseStringArray(legacy.hobbies_json, seed.hobbies)
        : [...seed.hobbies]
      const sourceNames = legacy?.source_names_json
        ? parseStringArray(legacy.source_names_json, seed.sourceNames)
        : [...seed.sourceNames]
      const legacyAccounts = legacy?.source_accounts_json
        ? parseSourceAccounts(legacy.source_accounts_json, seed.sourceAccounts)
        : []
      const sourceAccounts =
        legacyAccounts.length > 0 ? legacyAccounts : [...seed.sourceAccounts]
      const ts = baseTime + i
      insertStmt.run(
        seed.id,
        seed.name,
        seed.shortName,
        seed.avatarColor,
        seed.badge,
        seed.origin,
        seed.tagline,
        seed.gender,
        seed.age,
        seed.city,
        seed.occupation,
        seed.privacyStyle,
        seed.stylePrompt,
        seed.antiBaitHint,
        seed.inlineFaceHint,
        JSON.stringify(known),
        JSON.stringify(blindSpots),
        JSON.stringify(strengths),
        JSON.stringify(hobbies),
        JSON.stringify(seed.catchphrases),
        JSON.stringify(seed.keywords),
        JSON.stringify(seed.examples),
        JSON.stringify(sourceNames),
        JSON.stringify(sourceAccounts),
        JSON.stringify(seed.hourlyWeights),
        seed.peakHours,
        seed.medianLen,
        seed.burstProb,
        seed.quoteProb,
        seed.stickerProb,
        seed.useInlineFaces ? 1 : 0,
        seed.allowPeriod ? 1 : 0,
        seed.defaultMood,
        ts,
        ts
      )
    }
    conn
      .prepare(
        `INSERT INTO ai_personas_meta(key, value) VALUES ('seeded_v1', ?)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value`
      )
      .run(String(baseTime))
    conn.exec("COMMIT")
  } catch (error) {
    conn.exec("ROLLBACK")
    throw error
  }
}

const normalizeShortName = (name: string, shortName?: string): string => {
  const trimmed = shortName?.trim()
  if (trimmed) return trimmed.slice(0, 4)
  return name.trim().slice(0, 1) || "角"
}

export class AiPersonaStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec(
      `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;${SCHEMA}`
    )
    seedAndMigrateIfNeeded(this.db)
  }

  list(): AiPersona[] {
    const rows = this.db
      .prepare("SELECT * FROM ai_personas ORDER BY created_at ASC, id ASC")
      .all() as PersonaRow[]
    return rows.map(toPersona)
  }

  get(personaId: string): AiPersona | null {
    const row = this.db
      .prepare("SELECT * FROM ai_personas WHERE id = ?")
      .get(personaId) as PersonaRow | undefined
    return row ? toPersona(row) : null
  }

  require(personaId: string): AiPersona {
    const persona = this.get(personaId)
    if (!persona) {
      throw new PublicOperationError(404, `AI 角色不存在：${personaId}`)
    }
    return persona
  }

  create(input: AiPersonaCreate): AiPersona {
    const parsed = AiPersonaCreateSchema.parse(input)
    const id = parsed.id ?? `persona-${randomUUID().slice(0, 8)}`
    if (this.get(id)) {
      throw new PublicOperationError(409, `角色 ID 已存在：${id}`)
    }
    const now = Date.now()
    const shortName = normalizeShortName(parsed.name, parsed.shortName)
    this.db
      .prepare(`
        INSERT INTO ai_personas (
          id, name, short_name, avatar_color, badge, origin, tagline,
          gender, age, city, occupation, privacy_style, style_prompt,
          anti_bait_hint, inline_face_hint,
          known_json, blind_spots_json, strengths_json, hobbies_json,
          catchphrases_json, keywords_json, examples_json,
          source_names_json, source_accounts_json,
          hourly_weights_json, peak_hours, median_len,
          burst_prob, quote_prob, sticker_prob,
          use_inline_faces, allow_period, default_mood,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?
        )
      `)
      .run(
        id,
        parsed.name,
        shortName,
        parsed.avatarColor,
        parsed.badge,
        parsed.origin,
        parsed.tagline,
        parsed.gender,
        parsed.age,
        parsed.city,
        parsed.occupation,
        parsed.privacyStyle,
        parsed.stylePrompt,
        parsed.antiBaitHint,
        parsed.inlineFaceHint,
        JSON.stringify(parsed.known),
        JSON.stringify(parsed.blindSpots),
        JSON.stringify(parsed.strengths),
        JSON.stringify(parsed.hobbies),
        JSON.stringify(parsed.catchphrases),
        JSON.stringify(parsed.keywords),
        JSON.stringify(parsed.examples),
        JSON.stringify(parsed.sourceNames),
        JSON.stringify(parsed.sourceAccounts),
        JSON.stringify(parsed.hourlyWeights),
        parsed.peakHours,
        parsed.medianLen,
        parsed.burstProb,
        parsed.quoteProb,
        parsed.stickerProb,
        parsed.useInlineFaces ? 1 : 0,
        parsed.allowPeriod ? 1 : 0,
        parsed.defaultMood,
        now,
        now
      )
    return this.require(id)
  }

  update(personaId: string, input: AiPersonaUpdate): AiPersona {
    const current = this.require(personaId)
    const parsed = AiPersonaUpdateSchema.parse(input)
    const nextName = parsed.name ?? current.name
    const nextShortName = normalizeShortName(
      nextName,
      parsed.shortName !== undefined ? parsed.shortName : current.shortName
    )
    const nextOrigin: AiPersonaOrigin = parsed.origin ?? current.origin
    const nextDefaultMood: AiPersonaMood =
      parsed.defaultMood ?? current.defaultMood
    this.db
      .prepare(`
        UPDATE ai_personas SET
          name=?, short_name=?, avatar_color=?, badge=?, origin=?, tagline=?,
          gender=?, age=?, city=?, occupation=?, privacy_style=?, style_prompt=?,
          anti_bait_hint=?, inline_face_hint=?,
          known_json=?, blind_spots_json=?, strengths_json=?, hobbies_json=?,
          catchphrases_json=?, keywords_json=?, examples_json=?,
          source_names_json=?, source_accounts_json=?,
          hourly_weights_json=?, peak_hours=?, median_len=?,
          burst_prob=?, quote_prob=?, sticker_prob=?,
          use_inline_faces=?, allow_period=?, default_mood=?,
          updated_at=?
        WHERE id=?
      `)
      .run(
        nextName,
        nextShortName,
        parsed.avatarColor ?? current.avatarColor,
        parsed.badge ?? current.badge,
        nextOrigin,
        parsed.tagline ?? current.tagline,
        parsed.gender ?? current.gender,
        parsed.age ?? current.age,
        parsed.city ?? current.city,
        parsed.occupation ?? current.occupation,
        parsed.privacyStyle ?? current.privacyStyle,
        parsed.stylePrompt ?? current.stylePrompt,
        parsed.antiBaitHint ?? current.antiBaitHint,
        parsed.inlineFaceHint ?? current.inlineFaceHint,
        JSON.stringify(parsed.known ?? current.known),
        JSON.stringify(parsed.blindSpots ?? current.blindSpots),
        JSON.stringify(parsed.strengths ?? current.strengths),
        JSON.stringify(parsed.hobbies ?? current.hobbies),
        JSON.stringify(parsed.catchphrases ?? current.catchphrases),
        JSON.stringify(parsed.keywords ?? current.keywords),
        JSON.stringify(parsed.examples ?? current.examples),
        JSON.stringify(parsed.sourceNames ?? current.sourceNames),
        JSON.stringify(parsed.sourceAccounts ?? current.sourceAccounts),
        JSON.stringify(parsed.hourlyWeights ?? current.hourlyWeights),
        parsed.peakHours ?? current.peakHours,
        parsed.medianLen ?? current.medianLen,
        parsed.burstProb ?? current.burstProb,
        parsed.quoteProb ?? current.quoteProb,
        parsed.stickerProb ?? current.stickerProb,
        (parsed.useInlineFaces ?? current.useInlineFaces) ? 1 : 0,
        (parsed.allowPeriod ?? current.allowPeriod) ? 1 : 0,
        nextDefaultMood,
        Date.now(),
        personaId
      )
    return this.require(personaId)
  }

  delete(personaId: string): void {
    const res = this.db
      .prepare("DELETE FROM ai_personas WHERE id = ?")
      .run(personaId)
    if (res.changes === 0) {
      throw new PublicOperationError(404, `AI 角色不存在：${personaId}`)
    }
  }

  close(): void {
    this.db.close()
  }
}

let sharedStore: AiPersonaStore | null = null

export const getAiPersonaStore = (): AiPersonaStore => {
  sharedStore ??= new AiPersonaStore(SETTINGS_DATABASE_FILE)
  return sharedStore
}

export const listAiPersonas = (): AiPersona[] => getAiPersonaStore().list()

export const getAiPersona = (personaId: string): AiPersona | null =>
  getAiPersonaStore().get(personaId)

export const requireAiPersona = (personaId: string): AiPersona =>
  getAiPersonaStore().require(personaId)

export const createAiPersona = (input: AiPersonaCreate): AiPersona =>
  getAiPersonaStore().create(input)

export const updateAiPersona = (
  personaId: string,
  input: AiPersonaUpdate
): AiPersona => getAiPersonaStore().update(personaId, input)

export const deleteAiPersona = (personaId: string): void =>
  getAiPersonaStore().delete(personaId)
