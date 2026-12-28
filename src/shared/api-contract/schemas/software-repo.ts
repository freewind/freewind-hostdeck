import { z } from "../openapi"

export const SoftwareRepoItemSchema = z.object({
  name: z.string(),
  relativePath: z.string(),
  /** 平台目录下的子分组（如 google-suite）；根目录文件为空字符串。 */
  group: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  modifiedAt: z.number().int().nonnegative(),
})

export const SoftwareRepoPlatformSchema = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string(),
  fileCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  items: z.array(SoftwareRepoItemSchema),
})

export const SoftwareRepoOverviewSchema = z.object({
  rootDir: z.string(),
  available: z.boolean(),
  message: z.string().nullable(),
  totalFiles: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  hasSha256Sums: z.boolean(),
  platforms: z.array(SoftwareRepoPlatformSchema),
})

export type SoftwareRepoItem = z.infer<typeof SoftwareRepoItemSchema>
export type SoftwareRepoPlatform = z.infer<typeof SoftwareRepoPlatformSchema>
export type SoftwareRepoOverview = z.infer<typeof SoftwareRepoOverviewSchema>
