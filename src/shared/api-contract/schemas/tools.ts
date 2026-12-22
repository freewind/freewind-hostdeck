import { z } from "zod"

export const ToolCategorySchema = z.enum([
  "search",
  "media",
  "container",
  "network",
  "system",
  "dev",
  "archive",
])

export const ToolPackageManagerSchema = z.enum([
  "brew",
  "apt",
  "dnf",
  "pacman",
  "apk",
  "none",
])

export const ToolPlatformSchema = z.enum(["darwin", "linux"])

export const ToolStatusItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  bin: z.string(),
  category: ToolCategorySchema,
  description: z.string(),
  /** 是否被 HostDeck 服务端实际调用。 */
  usedByProject: z.boolean(),
  /** 使用该工具的 HostDeck 功能名称清单。 */
  usedBy: z.array(z.string()),
  /** 仅限特定操作系统；null 表示跨平台通用。 */
  platforms: z.array(ToolPlatformSchema).nullable(),
  /** 当前主机系统是否适用该工具。 */
  applicable: z.boolean(),
  installed: z.boolean(),
  path: z.string().nullable(),
  version: z.string().nullable(),
  /** 当前主机是否支持一键安装。 */
  installable: z.boolean(),
  installManager: ToolPackageManagerSchema,
  /** 可复制或直接执行的安装命令说明（无包名或系统内置时为 null）。 */
  installCommand: z.string().nullable(),
  /** 安装说明或不能自动安装的原因。 */
  installNote: z.string().nullable(),
})

export const ToolsSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  installed: z.number().int().nonnegative(),
  missing: z.number().int().nonnegative(),
  notApplicable: z.number().int().nonnegative(),
  projectTotal: z.number().int().nonnegative(),
  projectInstalled: z.number().int().nonnegative(),
  projectMissing: z.number().int().nonnegative(),
})

export const ToolsOverviewSchema = z.object({
  platform: z.string(),
  osLabel: z.string(),
  sampledAt: z.number().int(),
  packageManager: ToolPackageManagerSchema,
  hasSudo: z.boolean(),
  summary: ToolsSummarySchema,
  tools: z.array(ToolStatusItemSchema),
})

export const InstallToolBodySchema = z.object({
  id: z.string().min(1),
})

export const InstallToolResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  installed: z.boolean(),
  path: z.string().nullable(),
  version: z.string().nullable(),
  command: z.string(),
  output: z.string(),
  message: z.string(),
})
