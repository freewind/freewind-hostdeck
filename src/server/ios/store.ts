import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  IosCommandHistoryItem,
  IosDevice,
  IosDeviceInput,
  IosDeviceUpdate,
  IosJailbreakType,
  IosVncEngine,
} from "@shared/api-contract"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS ios_devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22,
    username TEXT NOT NULL DEFAULT 'root',
    ssh_alias TEXT,
    identity_file TEXT,
    jailbreak_type TEXT NOT NULL DEFAULT 'auto',
    vnc_engine TEXT NOT NULL DEFAULT 'none',
    vnc_port INTEGER,
    vnc_web_port INTEGER,
    model_hint TEXT,
    os_hint TEXT,
    notes TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ios_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ios_command_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    command TEXT NOT NULL,
    exit_code INTEGER,
    duration_ms INTEGER NOT NULL,
    timed_out INTEGER NOT NULL DEFAULT 0,
    executed_at INTEGER NOT NULL,
    FOREIGN KEY (device_id) REFERENCES ios_devices(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_ios_command_history_device
    ON ios_command_history (device_id, executed_at DESC);
`

const MAX_HISTORY_PER_DEVICE = 30
const SEEDED_META_KEY = "seeded_defaults_v1"
const SEEDED_IPHONE6P_META_KEY = "seeded_iphone_6_plus_v1"
const MIGRATED_VNC_META_KEY = "migrated_vnc_defaults_v1"

const VNC_DEFAULTS_BY_ID: Record<
  string,
  { vncEngine: IosVncEngine; vncPort: number; vncWebPort: number | null }
> = {
  "ipad-air-2": { vncEngine: "trollvnc", vncPort: 5901, vncWebPort: 5801 },
  "iphone-6-plus": { vncEngine: "screendump", vncPort: 5900, vncWebPort: null },
  "ipad-mini-2": { vncEngine: "screendump", vncPort: 5900, vncWebPort: null },
}

const IPHONE_6_PLUS_DEVICE: Omit<IosDevice, "createdAt" | "updatedAt"> = {
  id: "iphone-6-plus",
  name: "iPhone 6 Plus",
  host: "192.168.1.88",
  port: 22,
  username: "root",
  sshAlias: "iphone-6-plus",
  identityFile: "~/.ssh/id_ed25519",
  jailbreakType: "rootful",
  vncEngine: "screendump",
  vncPort: 5900,
  vncWebPort: null,
  modelHint: "iPhone7,1",
  osHint: "iOS 12.1.4",
  notes: "Chimera rootful 越狱，OpenSSH 9.7，screendump13 VNC",
}

const DEFAULT_DEVICES: readonly Omit<IosDevice, "createdAt" | "updatedAt">[] = [
  {
    id: "ipad-air-2",
    name: "iPad Air 2",
    host: "192.168.1.87",
    port: 22,
    username: "root",
    sshAlias: "ipad-air-2",
    identityFile: "~/.ssh/id_ed25519",
    jailbreakType: "rootless",
    vncEngine: "trollvnc",
    vncPort: 5901,
    vncWebPort: 5801,
    modelHint: "iPad5,3",
    osHint: "iPadOS 15.7.1",
    notes: "TrollStore + Dopamine rootless 越狱，TrollVNC (5901/noVNC 5801)",
  },
  {
    id: "ipad-mini-2",
    name: "iPad mini 2",
    host: "192.168.1.84",
    port: 22,
    username: "root",
    sshAlias: "ipad-mini-2",
    identityFile: "~/.ssh/id_ed25519",
    jailbreakType: "rootful",
    vncEngine: "screendump",
    vncPort: 5900,
    vncWebPort: null,
    modelHint: "iPad4,4",
    osHint: "iOS 12.5.8",
    notes: "Chimera rootful 越狱，OpenSSH 9.7，screendump13 VNC",
  },
  IPHONE_6_PLUS_DEVICE,
]

type DeviceRow = {
  id: string
  name: string
  host: string
  port: number
  username: string
  ssh_alias: string | null
  identity_file: string | null
  jailbreak_type: string
  vnc_engine: string | null
  vnc_port: number | null
  vnc_web_port: number | null
  model_hint: string | null
  os_hint: string | null
  notes: string | null
  created_at: number
  updated_at: number
}

type HistoryRow = {
  id: number
  device_id: string
  command: string
  exit_code: number | null
  duration_ms: number
  timed_out: number
  executed_at: number
}

const normalizeOptional = (val: string | null | undefined): string | null => {
  if (val === undefined || val === null) return null
  const trimmed = val.trim()
  return trimmed.length > 0 ? trimmed : null
}

const toJailbreakType = (raw: string): IosJailbreakType => {
  if (raw === "rootful" || raw === "rootless") return raw
  return "auto"
}

const toVncEngine = (raw: string | null | undefined): IosVncEngine => {
  if (raw === "trollvnc" || raw === "screendump") return raw
  return "none"
}

const mapDeviceRow = (row: DeviceRow): IosDevice => ({
  id: row.id,
  name: row.name,
  host: row.host,
  port: row.port,
  username: row.username,
  sshAlias: row.ssh_alias,
  identityFile: row.identity_file,
  jailbreakType: toJailbreakType(row.jailbreak_type),
  vncEngine: toVncEngine(row.vnc_engine),
  vncPort: row.vnc_port ?? null,
  vncWebPort: row.vnc_web_port ?? null,
  modelHint: row.model_hint,
  osHint: row.os_hint,
  notes: row.notes,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapHistoryRow = (row: HistoryRow): IosCommandHistoryItem => ({
  id: row.id,
  deviceId: row.device_id,
  command: row.command,
  exitCode: row.exit_code,
  durationMs: row.duration_ms,
  timedOut: row.timed_out === 1,
  executedAt: row.executed_at,
})

const slugifyDeviceId = (name: string, host: string): string => {
  const base = (name || host)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (base.length > 0) return base.slice(0, 48)
  return `ios-${Date.now().toString(36)}`
}

export class IosStore {
  private readonly db: DatabaseSync

  constructor(
    filePath: string = SETTINGS_DATABASE_FILE,
    options?: { seedDefaults?: boolean }
  ) {
    if (filePath !== ":memory:") {
      mkdirSync(path.dirname(filePath), { recursive: true })
    }
    this.db = new DatabaseSync(filePath)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec("PRAGMA foreign_keys=ON;")
    this.db.exec(SCHEMA)
    this.ensureVncColumns()
    if (options?.seedDefaults !== false) {
      this.seedDefaultsOnce()
      this.migrateVncDefaultsOnce()
    }
  }

  private ensureVncColumns(): void {
    const cols = this.db
      .prepare("PRAGMA table_info(ios_devices)")
      .all() as Array<{ name: string }>
    const names = new Set(cols.map((c) => c.name))
    if (!names.has("vnc_engine")) {
      this.db.exec(
        "ALTER TABLE ios_devices ADD COLUMN vnc_engine TEXT NOT NULL DEFAULT 'none';"
      )
    }
    if (!names.has("vnc_port")) {
      this.db.exec("ALTER TABLE ios_devices ADD COLUMN vnc_port INTEGER;")
    }
    if (!names.has("vnc_web_port")) {
      this.db.exec("ALTER TABLE ios_devices ADD COLUMN vnc_web_port INTEGER;")
    }
  }

  private migrateVncDefaultsOnce(): void {
    const marker = this.db
      .prepare("SELECT value FROM ios_meta WHERE key = ?")
      .get(MIGRATED_VNC_META_KEY) as { value: string } | undefined
    if (marker) return

    const updateStmt = this.db.prepare(`
      UPDATE ios_devices
      SET vnc_engine = ?, vnc_port = ?, vnc_web_port = ?, updated_at = ?
      WHERE id = ? AND vnc_port IS NULL
    `)
    const now = Date.now()
    this.db.exec("BEGIN")
    try {
      for (const [id, cfg] of Object.entries(VNC_DEFAULTS_BY_ID)) {
        updateStmt.run(cfg.vncEngine, cfg.vncPort, cfg.vncWebPort, now, id)
      }
      this.db
        .prepare("INSERT OR REPLACE INTO ios_meta (key, value) VALUES (?, ?)")
        .run(MIGRATED_VNC_META_KEY, "1")
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  private seedDefaultsOnce(): void {
    const now = Date.now()
    const insertDevice = this.db.prepare(`
      INSERT OR IGNORE INTO ios_devices (
        id, name, host, port, username, ssh_alias, identity_file,
        jailbreak_type, vnc_engine, vnc_port, vnc_web_port,
        model_hint, os_hint, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const marker = this.db
      .prepare("SELECT value FROM ios_meta WHERE key = ?")
      .get(SEEDED_META_KEY) as { value: string } | undefined

    this.db.exec("BEGIN")
    try {
      if (!marker) {
        const existing = this.db
          .prepare("SELECT COUNT(*) AS count FROM ios_devices")
          .get() as { count: number }
        if (existing.count === 0) {
          for (const item of DEFAULT_DEVICES) {
            insertDevice.run(
              item.id,
              item.name,
              item.host,
              item.port,
              item.username,
              item.sshAlias,
              item.identityFile,
              item.jailbreakType,
              item.vncEngine,
              item.vncPort,
              item.vncWebPort,
              item.modelHint,
              item.osHint,
              item.notes,
              now,
              now
            )
          }
        }
        this.db
          .prepare("INSERT OR REPLACE INTO ios_meta (key, value) VALUES (?, ?)")
          .run(SEEDED_META_KEY, "1")
        this.db
          .prepare("INSERT OR REPLACE INTO ios_meta (key, value) VALUES (?, ?)")
          .run(SEEDED_IPHONE6P_META_KEY, "1")
      } else {
        const iphoneMarker = this.db
          .prepare("SELECT value FROM ios_meta WHERE key = ?")
          .get(SEEDED_IPHONE6P_META_KEY) as { value: string } | undefined
        if (!iphoneMarker) {
          insertDevice.run(
            IPHONE_6_PLUS_DEVICE.id,
            IPHONE_6_PLUS_DEVICE.name,
            IPHONE_6_PLUS_DEVICE.host,
            IPHONE_6_PLUS_DEVICE.port,
            IPHONE_6_PLUS_DEVICE.username,
            IPHONE_6_PLUS_DEVICE.sshAlias,
            IPHONE_6_PLUS_DEVICE.identityFile,
            IPHONE_6_PLUS_DEVICE.jailbreakType,
            IPHONE_6_PLUS_DEVICE.vncEngine,
            IPHONE_6_PLUS_DEVICE.vncPort,
            IPHONE_6_PLUS_DEVICE.vncWebPort,
            IPHONE_6_PLUS_DEVICE.modelHint,
            IPHONE_6_PLUS_DEVICE.osHint,
            IPHONE_6_PLUS_DEVICE.notes,
            now,
            now
          )
          this.db
            .prepare(
              "INSERT OR REPLACE INTO ios_meta (key, value) VALUES (?, ?)"
            )
            .run(SEEDED_IPHONE6P_META_KEY, "1")
        }
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  listDevices(): IosDevice[] {
    const rows = this.db
      .prepare("SELECT * FROM ios_devices ORDER BY created_at ASC, name ASC")
      .all() as DeviceRow[]
    return rows.map(mapDeviceRow)
  }

  getDevice(id: string): IosDevice | null {
    const row = this.db
      .prepare("SELECT * FROM ios_devices WHERE id = ?")
      .get(id) as DeviceRow | undefined
    return row ? mapDeviceRow(row) : null
  }

  requireDevice(id: string): IosDevice {
    const device = this.getDevice(id)
    if (!device) {
      throw new PublicOperationError(404, `未找到 iOS 设备：${id}`)
    }
    return device
  }

  createDevice(input: IosDeviceInput): IosDevice {
    let id = input.id?.trim() || slugifyDeviceId(input.name, input.host)
    if (this.getDevice(id)) {
      if (input.id) {
        throw new PublicOperationError(409, `设备 ID 已存在：${id}`)
      }
      id = `${id}-${Date.now().toString(36).slice(-4)}`
    }
    const now = Date.now()
    this.db
      .prepare(`
        INSERT INTO ios_devices (
          id, name, host, port, username, ssh_alias, identity_file,
          jailbreak_type, vnc_engine, vnc_port, vnc_web_port,
          model_hint, os_hint, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.name.trim(),
        input.host.trim(),
        input.port ?? 22,
        input.username?.trim() || "root",
        normalizeOptional(input.sshAlias),
        normalizeOptional(input.identityFile),
        input.jailbreakType ?? "auto",
        input.vncEngine ?? "none",
        input.vncPort ?? null,
        input.vncWebPort ?? null,
        normalizeOptional(input.modelHint),
        normalizeOptional(input.osHint),
        normalizeOptional(input.notes),
        now,
        now
      )
    return this.requireDevice(id)
  }

  updateDevice(id: string, input: IosDeviceUpdate): IosDevice {
    const existing = this.requireDevice(id)
    const now = Date.now()
    const next = {
      name: input.name !== undefined ? input.name.trim() : existing.name,
      host: input.host !== undefined ? input.host.trim() : existing.host,
      port: input.port !== undefined ? input.port : existing.port,
      username:
        input.username !== undefined
          ? input.username.trim()
          : existing.username,
      sshAlias:
        input.sshAlias !== undefined
          ? normalizeOptional(input.sshAlias)
          : existing.sshAlias,
      identityFile:
        input.identityFile !== undefined
          ? normalizeOptional(input.identityFile)
          : existing.identityFile,
      jailbreakType:
        input.jailbreakType !== undefined
          ? input.jailbreakType
          : existing.jailbreakType,
      vncEngine:
        input.vncEngine !== undefined ? input.vncEngine : existing.vncEngine,
      vncPort: input.vncPort !== undefined ? input.vncPort : existing.vncPort,
      vncWebPort:
        input.vncWebPort !== undefined ? input.vncWebPort : existing.vncWebPort,
      modelHint:
        input.modelHint !== undefined
          ? normalizeOptional(input.modelHint)
          : existing.modelHint,
      osHint:
        input.osHint !== undefined
          ? normalizeOptional(input.osHint)
          : existing.osHint,
      notes:
        input.notes !== undefined
          ? normalizeOptional(input.notes)
          : existing.notes,
    }
    this.db
      .prepare(`
        UPDATE ios_devices
        SET name = ?, host = ?, port = ?, username = ?, ssh_alias = ?,
            identity_file = ?, jailbreak_type = ?, vnc_engine = ?,
            vnc_port = ?, vnc_web_port = ?, model_hint = ?, os_hint = ?,
            notes = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        next.name,
        next.host,
        next.port,
        next.username,
        next.sshAlias,
        next.identityFile,
        next.jailbreakType,
        next.vncEngine,
        next.vncPort,
        next.vncWebPort,
        next.modelHint,
        next.osHint,
        next.notes,
        now,
        id
      )
    return this.requireDevice(id)
  }

  deleteDevice(id: string): void {
    this.requireDevice(id)
    this.db.prepare("DELETE FROM ios_devices WHERE id = ?").run(id)
  }

  recordCommandHistory(entry: {
    deviceId: string
    command: string
    exitCode: number | null
    durationMs: number
    timedOut: boolean
    executedAt: number
  }): void {
    this.db.exec("BEGIN")
    try {
      this.db
        .prepare(`
          INSERT INTO ios_command_history (
            device_id, command, exit_code, duration_ms, timed_out, executed_at
          ) VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(
          entry.deviceId,
          entry.command.slice(0, 4000),
          entry.exitCode,
          entry.durationMs,
          entry.timedOut ? 1 : 0,
          entry.executedAt
        )
      this.db
        .prepare(`
          DELETE FROM ios_command_history
          WHERE device_id = ?
            AND id NOT IN (
              SELECT id FROM ios_command_history
              WHERE device_id = ?
              ORDER BY executed_at DESC, id DESC
              LIMIT ?
            )
        `)
        .run(entry.deviceId, entry.deviceId, MAX_HISTORY_PER_DEVICE)
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  listCommandHistory(deviceId: string): IosCommandHistoryItem[] {
    this.requireDevice(deviceId)
    const rows = this.db
      .prepare(`
        SELECT id, device_id, command, exit_code, duration_ms, timed_out, executed_at
        FROM ios_command_history
        WHERE device_id = ?
        ORDER BY executed_at DESC, id DESC
        LIMIT ?
      `)
      .all(deviceId, MAX_HISTORY_PER_DEVICE) as HistoryRow[]
    return rows.map(mapHistoryRow)
  }

  close(): void {
    this.db.close()
  }
}

let sharedStore: IosStore | null = null

export const getIosStore = (): IosStore => {
  sharedStore ??= new IosStore()
  return sharedStore
}
