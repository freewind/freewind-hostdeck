import { z } from "zod"

export const PasswordVaultMetaSchema = z.object({
  exists: z.boolean(),
  fileName: z.string(),
  etag: z.string().nullable(),
  size: z.number().int().nonnegative(),
  updatedAt: z.string().nullable(),
})

export const PasswordVaultPutResponseSchema = z.object({
  fileName: z.string(),
  etag: z.string(),
  size: z.number().int().nonnegative(),
  updatedAt: z.string(),
})

export type PasswordVaultMeta = z.infer<typeof PasswordVaultMetaSchema>
export type PasswordVaultPutResponse = z.infer<
  typeof PasswordVaultPutResponseSchema
>
