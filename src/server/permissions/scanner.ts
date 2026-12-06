import { execFile } from "node:child_process"
import { accessSync, constants, existsSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import type { PermissionMatrixResponse } from "@shared/api-contract"
import {
  buildPermissionMatrixRows,
  type CollectedAppInput,
  PERM_DEFINITIONS,
  type PermId,
  type TccAccessRowInput,
} from "@shared/permissions"
import {
  type CsreqVerifyInput,
  isPermissionHelperAvailable,
  verifyCsreqOutdatedKeys,
} from "./helper"

const execFileAsync = promisify(execFile)

export const assertMacOsPermissions = (): void => {
  if (process.platform !== "darwin") {
    throw new PublicOperationError(400, "权限矩阵仅支持 macOS 主机")
  }
}

export const getAppScanRoots = (): string[] => [
  "/Applications",
  "/Applications/Utilities",
  path.join(os.homedir(), "Applications"),
]

const readPlistJson = async (
  plistPath: string
): Promise<Record<string, unknown> | null> => {
  try {
    const { stdout } = await execFileAsync(
      "/usr/bin/plutil",
      ["-convert", "json", "-o", "-", plistPath],
      { timeout: 3_000, maxBuffer: 2 * 1024 * 1024 }
    )
    const parsed = JSON.parse(stdout) as unknown
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const worker = async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++
      const item = items[idx]
      if (item === undefined) break
      results[idx] = await fn(item)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  )
  return results
}

export const collectInstalledApps = async (): Promise<CollectedAppInput[]> => {
  const candidates: { appPath: string; entryName: string }[] = []
  const seenPaths = new Set<string>()

  for (const root of getAppScanRoots()) {
    let entries: string[]
    try {
      entries = readdirSync(root)
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.endsWith(".app")) continue
      const appPath = path.join(root, entry)
      if (seenPaths.has(appPath)) continue
      seenPaths.add(appPath)
      candidates.push({ appPath, entryName: entry })
    }
  }

  const parsed = await mapWithConcurrency(
    candidates,
    8,
    async ({ appPath, entryName }) => {
      const plistPath = path.join(appPath, "Contents", "Info.plist")
      const info = existsSync(plistPath) ? await readPlistJson(plistPath) : null
      const bundleId =
        typeof info?.CFBundleIdentifier === "string"
          ? info.CFBundleIdentifier
          : null
      const name =
        (typeof info?.CFBundleDisplayName === "string" &&
          info.CFBundleDisplayName) ||
        (typeof info?.CFBundleName === "string" && info.CFBundleName) ||
        entryName.replace(/\.app$/, "")

      const declared: PermId[] = []
      if (info) {
        for (const perm of PERM_DEFINITIONS) {
          if (perm.plistKeys.length === 0) continue
          if (perm.plistKeys.some((key) => info[key] !== undefined)) {
            declared.push(perm.id)
          }
        }
      }
      return {
        path: appPath,
        name,
        bundleId,
        declared,
      }
    }
  )

  const seenBundleIds = new Set<string>()
  const deduped: CollectedAppInput[] = []
  for (const item of parsed) {
    if (item.bundleId) {
      if (seenBundleIds.has(item.bundleId)) continue
      seenBundleIds.add(item.bundleId)
    }
    deduped.push(item)
  }
  return deduped
}

type RawTccRow = {
  service: string
  client: string
  auth_value: number
  client_type: number
  csreq: Uint8Array | Buffer | null
}

const queryTccSqlite = async (dbPath: string): Promise<RawTccRow[] | null> => {
  if (!existsSync(dbPath)) return []
  try {
    accessSync(dbPath, constants.R_OK)
  } catch {
    return null
  }

  // 优先 node:sqlite readOnly；若系统级目录只读导致无法建 -shm，退回 sqlite3 immutable 查询。
  for (const target of [dbPath, `file:${encodeURI(dbPath)}?immutable=1`]) {
    try {
      const db = new DatabaseSync(target, { readOnly: true })
      try {
        return db
          .prepare(
            "SELECT service, client, auth_value, client_type, csreq FROM access"
          )
          .all() as RawTccRow[]
      } finally {
        db.close()
      }
    } catch {
      // 尝试下一方式
    }
  }
  return null
}

export const loadTccData = async (
  apps: readonly CollectedAppInput[]
): Promise<{
  tccRows: TccAccessRowInput[]
  readable: boolean
}> => {
  const tccPaths = [
    path.join(
      os.homedir(),
      "Library",
      "Application Support",
      "com.apple.TCC",
      "TCC.db"
    ),
    "/Library/Application Support/com.apple.TCC/TCC.db",
  ]

  let readable = false
  const rawRows: {
    service: string
    client: string
    authValue: number
    clientType: number
    csreqBase64: string | null
  }[] = []

  for (const dbPath of tccPaths) {
    const rows = await queryTccSqlite(dbPath)
    if (rows === null) continue
    readable = true
    for (const row of rows) {
      if (typeof row.service !== "string" || typeof row.client !== "string") {
        continue
      }
      const csreqBase64 =
        row.csreq && row.csreq.length > 0
          ? Buffer.from(row.csreq).toString("base64")
          : null
      rawRows.push({
        service: row.service,
        client: row.client,
        authValue: Number(row.auth_value),
        clientType: Number(row.client_type),
        csreqBase64,
      })
    }
  }

  const appPathByBundle = new Map<string, string>()
  for (const app of apps) {
    if (app.bundleId) appPathByBundle.set(app.bundleId, app.path)
  }

  const csreqChecks: CsreqVerifyInput[] = []
  for (const row of rawRows) {
    if (!row.csreqBase64) continue
    const targetPath = row.client.includes("/")
      ? row.client
      : appPathByBundle.get(row.client)
    if (!targetPath || !existsSync(targetPath)) continue
    csreqChecks.push({
      key: `${row.service}|${row.client}`,
      path: targetPath,
      csreqBase64: row.csreqBase64,
    })
  }

  const outdatedKeys = await verifyCsreqOutdatedKeys(csreqChecks)

  const tccRows: TccAccessRowInput[] = rawRows.map((row) => ({
    service: row.service,
    client: row.client,
    authValue: row.authValue,
    clientType: row.clientType,
    outdated: outdatedKeys.has(`${row.service}|${row.client}`),
  }))

  return { tccRows, readable }
}

/** 采集当前运行进程命令行，同时索引真实可执行路径与所属 .app 包路径。 */
export const probeRunningCommands = async (): Promise<
  Record<string, string[]>
> => {
  const result: Record<string, string[]> = {}
  const append = (key: string, cmd: string) => {
    const list = result[key] ?? []
    list.push(cmd)
    result[key] = list
  }

  try {
    const [commOut, cmdOut] = await Promise.all([
      execFileAsync("/bin/ps", ["-Ao", "pid=,comm="], {
        timeout: 4_000,
        maxBuffer: 4 * 1024 * 1024,
      }),
      execFileAsync("/bin/ps", ["-Ao", "pid=,command="], {
        timeout: 4_000,
        maxBuffer: 4 * 1024 * 1024,
      }),
    ])

    const commByPid = new Map<string, string>()
    for (const line of commOut.stdout.split("\n")) {
      const trimmed = line.trimStart()
      const spaceIdx = trimmed.indexOf(" ")
      if (spaceIdx === -1) continue
      const pid = trimmed.slice(0, spaceIdx)
      const comm = trimmed.slice(spaceIdx + 1).trim()
      if (pid && comm) commByPid.set(pid, comm)
    }

    for (const line of cmdOut.stdout.split("\n")) {
      const trimmed = line.trimStart()
      const spaceIdx = trimmed.indexOf(" ")
      if (spaceIdx === -1) continue
      const pid = trimmed.slice(0, spaceIdx)
      const command = trimmed.slice(spaceIdx + 1).trim()
      if (!pid || !command) continue
      const exePath = commByPid.get(pid)
      if (!exePath) continue
      append(exePath, command)
      const appMarker = exePath.indexOf(".app/")
      if (appMarker !== -1) {
        append(exePath.slice(0, appMarker + 4), command)
      }
    }
  } catch {
    // 采集失败不影响主权限列表返回
  }

  return result
}

export const scanPermissionMatrix =
  async (): Promise<PermissionMatrixResponse> => {
    assertMacOsPermissions()
    const [collectedApps, commandsByPath] = await Promise.all([
      collectInstalledApps(),
      probeRunningCommands(),
    ])
    const { tccRows, readable } = await loadTccData(collectedApps)
    const built = buildPermissionMatrixRows({
      collectedApps,
      tccRows,
      commandsByPath,
    })

    return {
      tccAccess: readable ? "granted" : "denied",
      tccRecordCount: built.tccRecordCount,
      outdatedCount: built.outdatedCount,
      helperAvailable: isPermissionHelperAvailable(),
      scannedAt: Date.now(),
      rows: built.rows,
    }
  }
