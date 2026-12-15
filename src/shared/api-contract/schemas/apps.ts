import { z } from "zod"

export const AppEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  bundleId: z.string().nullable(),
  version: z.string().nullable(),
  description: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  source: z.enum(["applications", "user", "system", "package"]),
  kind: z.enum(["macos-app", "linux-package"]),
  deletable: z.boolean(),
})

export const AppsOverviewSchema = z.object({
  platform: z.string(),
  sampledAt: z.number(),
  backend: z.string(),
  entries: z.array(AppEntrySchema),
  note: z.string().nullable(),
})

export const UninstallAppBodySchema = z.object({ id: z.string().min(1) })
export const RevealAppBodySchema = z.object({ id: z.string().min(1) })
export const AppsActionResponseSchema = z.object({ message: z.string() })
