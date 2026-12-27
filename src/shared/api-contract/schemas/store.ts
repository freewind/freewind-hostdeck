import { z } from "zod"

export const StoreAppKindSchema = z.enum([
  "macos-app",
  "android-apk",
  "cli",
  "web",
])
export type StoreAppKind = z.infer<typeof StoreAppKindSchema>

export const StorePlatformSchema = z.enum([
  "darwin",
  "android",
  "linux",
  "windows",
  "web",
])
export type StorePlatform = z.infer<typeof StorePlatformSchema>

export const StoreArchSchema = z.enum(["arm64", "x64", "universal", "any"])
export type StoreArch = z.infer<typeof StoreArchSchema>

export const StoreConfigSchema = z.object({
  /** 本机是否作为应用商店源站（仅 router 等中心主机开启存放）。 */
  isSource: z.boolean(),
  /** 制品文件根目录（vfat 等盘仅存制品文件，元数据在 SQLite 设置库）。 */
  storageDir: z.string(),
  /** 每个应用+平台+架构最多保留的历史版本数。 */
  keepVersions: z.number().int().min(1).max(20),
  /** 非源站主机拉取清单与下载制品的源站地址（如 http://192.168.1.2:51510）。 */
  sourceUrl: z.string(),
})
export type StoreConfig = z.infer<typeof StoreConfigSchema>

export const UpdateStoreConfigBodySchema = z.object({
  isSource: z.boolean().optional(),
  storageDir: z.string().trim().max(512).optional(),
  keepVersions: z.number().int().min(1).max(20).optional(),
  sourceUrl: z.string().trim().max(512).optional(),
})
export type UpdateStoreConfigBody = z.infer<typeof UpdateStoreConfigBodySchema>

export const StoreStorageStatusSchema = z.object({
  storageDir: z.string(),
  exists: z.boolean(),
  writable: z.boolean(),
  mounted: z.boolean(),
  freeBytes: z.number().nullable(),
  totalBytes: z.number().nullable(),
  message: z.string().nullable(),
})
export type StoreStorageStatus = z.infer<typeof StoreStorageStatusSchema>

export const StoreReleaseSchema = z.object({
  id: z.string(),
  appId: z.string(),
  platform: StorePlatformSchema,
  arch: StoreArchSchema,
  version: z.string(),
  buildCode: z.number().int(),
  filename: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string(),
  notes: z.string(),
  createdAt: z.number(),
})
export type StoreRelease = z.infer<typeof StoreReleaseSchema>

export const StoreAppSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: StoreAppKindSchema,
  description: z.string(),
  /** macOS CFBundleIdentifier */
  bundleId: z.string().nullable(),
  /** Android packageName */
  packageName: z.string().nullable(),
  /** CLI 可执行文件名 */
  cliName: z.string().nullable(),
  /** Web 入口地址 */
  webUrl: z.string().nullable(),
  /** macOS 可选重新启动的进程/应用名 */
  appName: z.string().nullable(),
  updatedAt: z.number(),
  releases: z.array(StoreReleaseSchema),
})
export type StoreApp = z.infer<typeof StoreAppSchema>

export const UpsertStoreAppBodySchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "应用 ID 仅支持小写字母、数字、._-"),
  name: z.string().trim().min(1).max(120),
  kind: StoreAppKindSchema,
  description: z.string().trim().max(500).default(""),
  bundleId: z.string().trim().max(200).nullable().default(null),
  packageName: z.string().trim().max(200).nullable().default(null),
  cliName: z.string().trim().max(120).nullable().default(null),
  webUrl: z.string().trim().max(512).nullable().default(null),
  appName: z.string().trim().max(120).nullable().default(null),
})
export type UpsertStoreAppBody = z.infer<typeof UpsertStoreAppBodySchema>

export const StoreCatalogResponseSchema = z.object({
  sourceMode: z.enum(["local", "remote", "unconfigured"]),
  sourceUrl: z.string(),
  config: StoreConfigSchema,
  storageStatus: StoreStorageStatusSchema.nullable(),
  apps: z.array(StoreAppSchema),
  fetchedAt: z.number(),
})
export type StoreCatalogResponse = z.infer<typeof StoreCatalogResponseSchema>

export const StoreLocalInstallStateSchema = z.object({
  appId: z.string(),
  installed: z.boolean(),
  installedVersion: z.string().nullable(),
  installedBuildCode: z.number().int().nullable(),
  installedPath: z.string().nullable(),
  latestRelease: StoreReleaseSchema.nullable(),
  hasUpdate: z.boolean(),
})
export type StoreLocalInstallState = z.infer<
  typeof StoreLocalInstallStateSchema
>

export const StoreLocalStatusResponseSchema = z.object({
  platform: StorePlatformSchema,
  arch: StoreArchSchema,
  hostPlatform: z.string(),
  checkedAt: z.number(),
  items: z.array(StoreLocalInstallStateSchema),
})
export type StoreLocalStatusResponse = z.infer<
  typeof StoreLocalStatusResponseSchema
>

export const StoreInstallBodySchema = z.object({
  appId: z.string().min(1),
  releaseId: z.string().min(1),
  relaunch: z.boolean().optional(),
})
export type StoreInstallBody = z.infer<typeof StoreInstallBodySchema>

export const StoreInstallResponseSchema = z.object({
  mode: z.enum(["silent", "prompt", "replaced"]),
  message: z.string(),
  installedVersion: z.string(),
  installedPath: z.string().nullable(),
})
export type StoreInstallResponse = z.infer<typeof StoreInstallResponseSchema>

export const StoreActionResponseSchema = z.object({
  message: z.string(),
})
export type StoreActionResponse = z.infer<typeof StoreActionResponseSchema>
