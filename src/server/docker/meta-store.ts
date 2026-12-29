import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { DockerContainerDisplayNameResponse } from "@shared/api-contract"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS docker_container_meta (
    container_name TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

/**
 * Docker 容器在 HostDeck 内的显示名存储（仅存设置库，不修改容器本身）。
 * 按 container_name 为主键，便于重建同名容器后保留原有别名。
 */
export class DockerMetaStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  listDisplayNames(): Map<string, string> {
    const rows = this.db
      .prepare("SELECT container_name, display_name FROM docker_container_meta")
      .all() as { container_name: string; display_name: string }[]
    const map = new Map<string, string>()
    for (const row of rows) {
      map.set(row.container_name, row.display_name)
    }
    return map
  }

  setDisplayName(
    containerName: string,
    rawDisplayName: string
  ): DockerContainerDisplayNameResponse {
    const trimmed = rawDisplayName.trim()
    if (!trimmed) {
      this.db
        .prepare("DELETE FROM docker_container_meta WHERE container_name = ?")
        .run(containerName)
      return { containerName, displayName: null }
    }
    this.db
      .prepare(
        `INSERT INTO docker_container_meta (container_name, display_name, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(container_name) DO UPDATE SET
           display_name = excluded.display_name,
           updated_at = excluded.updated_at`
      )
      .run(containerName, trimmed, Date.now())
    return { containerName, displayName: trimmed }
  }
}

let singleton: DockerMetaStore | null = null

export const getDockerMetaStore = (): DockerMetaStore => {
  if (!singleton) singleton = new DockerMetaStore()
  return singleton
}
