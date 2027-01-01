import { z } from "@hono/zod-openapi"

export const EgoLiteProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  spaceCount: z.number().int(),
})

export const EgoLiteSpaceSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  ownership: z.string(),
  profileId: z.string(),
  profileName: z.string().nullable(),
  state: z.string(),
  createdBy: z.string(),
  recentTabTitles: z.array(z.string()),
})

export const EgoLiteVersionSchema = z.object({
  egoBrowser: z.string().nullable(),
  chromium: z.string().nullable(),
  node: z.string().nullable(),
})

export const EgoLiteStatusSchema = z.object({
  available: z.boolean(),
  binaryPath: z.string().nullable(),
  version: EgoLiteVersionSchema,
  profiles: z.array(EgoLiteProfileSchema),
  spaces: z.array(EgoLiteSpaceSchema),
  error: z.string().nullable(),
})

export const EgoLiteCreateProfileBodySchema = z.object({
  name: z.string().trim().min(1).max(40),
})

export const EgoLiteCreateProfileResponseSchema = z.object({
  profileId: z.string(),
  name: z.string(),
  message: z.string(),
})

export const EgoLiteProfileIdParamsSchema = z.object({
  profileId: z.string().trim().min(1),
})

export const EgoLiteImportableProfileSchema = z.object({
  dirName: z.string(),
  displayName: z.string(),
  email: z.string(),
  isDefault: z.boolean(),
})

export const EgoLiteImportSourceSchema = z.object({
  browserSource: z.string(),
  displayName: z.string(),
  sourceVersion: z.string().nullable(),
  isDefaultBrowser: z.boolean(),
  profiles: z.array(EgoLiteImportableProfileSchema),
})

export const EgoLiteImportSourcesResponseSchema = z.object({
  sources: z.array(EgoLiteImportSourceSchema),
})

export const EgoLiteImportProfileBodySchema = z.object({
  browser: z.string().trim().min(1),
  profileDirName: z.string().trim().min(1),
})

export const EgoLiteImportProfileResponseSchema = z.object({
  profileId: z.string(),
  browser: z.string(),
  sourceProfile: z.string(),
  message: z.string(),
})

export const EgoLiteOpenSpaceBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  profileId: z.string().trim().min(1),
  url: z.string().trim().optional(),
})

export const EgoLiteOpenSpaceResponseSchema = z.object({
  spaceName: z.string(),
  profileId: z.string(),
  url: z.string(),
  message: z.string(),
})

export const EgoLiteCloseSpaceBodySchema = z.object({
  idOrName: z.union([z.number().int(), z.string().trim().min(1)]),
})

export type EgoLiteProfile = z.infer<typeof EgoLiteProfileSchema>
export type EgoLiteSpace = z.infer<typeof EgoLiteSpaceSchema>
export type EgoLiteVersion = z.infer<typeof EgoLiteVersionSchema>
export type EgoLiteStatus = z.infer<typeof EgoLiteStatusSchema>
export type EgoLiteCreateProfileBody = z.infer<
  typeof EgoLiteCreateProfileBodySchema
>
export type EgoLiteCreateProfileResponse = z.infer<
  typeof EgoLiteCreateProfileResponseSchema
>
export type EgoLiteImportableProfile = z.infer<
  typeof EgoLiteImportableProfileSchema
>
export type EgoLiteImportSource = z.infer<typeof EgoLiteImportSourceSchema>
export type EgoLiteImportSourcesResponse = z.infer<
  typeof EgoLiteImportSourcesResponseSchema
>
export type EgoLiteImportProfileBody = z.infer<
  typeof EgoLiteImportProfileBodySchema
>
export type EgoLiteImportProfileResponse = z.infer<
  typeof EgoLiteImportProfileResponseSchema
>
export type EgoLiteOpenSpaceBody = z.infer<typeof EgoLiteOpenSpaceBodySchema>
export type EgoLiteOpenSpaceResponse = z.infer<
  typeof EgoLiteOpenSpaceResponseSchema
>
export type EgoLiteCloseSpaceBody = z.infer<typeof EgoLiteCloseSpaceBodySchema>
