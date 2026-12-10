import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { FS_INDEX_DIR } from "@server/env"
import type { FsIndexSettings } from "@shared/api-contract"
import { FsIndexSettingsSchema } from "@shared/api-contract/schemas/fs-index"
import { DEFAULT_FOLDED_NAMES, defaultScanConfig } from "./scanner"

export const defaultFsIndexSettings = (): FsIndexSettings => {
  const scan = defaultScanConfig()
  return {
    prunePaths: [...scan.prunePaths],
    foldedNames: [...DEFAULT_FOLDED_NAMES],
    statWorkers: scan.statWorkers,
    inlineMutationLimit: 2000,
    mutationWalkBudget: 50000,
    keepSnapshots: 12,
    defaultSearchLimit: 50,
  }
}

const normalizeList = (items: readonly string[]): string[] =>
  Array.from(
    new Set(items.map((item) => item.trim()).filter((item) => item.length > 0))
  )

export const normalizeFsIndexSettings = (
  input: FsIndexSettings
): FsIndexSettings => ({
  prunePaths: normalizeList(input.prunePaths),
  foldedNames: normalizeList(input.foldedNames),
  statWorkers: input.statWorkers,
  inlineMutationLimit: input.inlineMutationLimit,
  mutationWalkBudget: input.mutationWalkBudget,
  keepSnapshots: input.keepSnapshots,
  defaultSearchLimit: input.defaultSearchLimit,
})

export const readFsIndexSettings = (
  dir: string = FS_INDEX_DIR
): FsIndexSettings => {
  const filePath = path.join(dir, "config.json")
  const fallback = defaultFsIndexSettings()
  if (!existsSync(filePath)) return fallback
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown
    const parsed = FsIndexSettingsSchema.safeParse({
      ...fallback,
      ...(typeof raw === "object" && raw !== null ? raw : {}),
    })
    return parsed.success ? normalizeFsIndexSettings(parsed.data) : fallback
  } catch {
    return fallback
  }
}

export const writeFsIndexSettings = (
  settings: FsIndexSettings,
  dir: string = FS_INDEX_DIR
): FsIndexSettings => {
  const normalized = normalizeFsIndexSettings(settings)
  const filePath = path.join(dir, "config.json")
  mkdirSync(path.dirname(filePath), { recursive: true })
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, JSON.stringify(normalized, null, 2), "utf8")
  renameSync(temp, filePath)
  return normalized
}
