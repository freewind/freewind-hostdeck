import { z } from "@hono/zod-openapi"

export const OcrBoundsSchema = z.object({
  left: z.number().int(),
  top: z.number().int(),
  right: z.number().int(),
  bottom: z.number().int(),
  cx: z.number().int(),
  cy: z.number().int(),
})

export const OcrRegionSchema = z.object({
  /** 归一化区域 [0, 1]（可选，仅保留落在该区域内的文字块）。 */
  left: z.number().min(0).max(1),
  top: z.number().min(0).max(1),
  right: z.number().min(0).max(1),
  bottom: z.number().min(0).max(1),
})

export const OcrTextItemSchema = z.object({
  text: z.string(),
  score: z.number().min(0).max(1),
  bounds: OcrBoundsSchema,
})

export const OcrEngineKindSchema = z.enum([
  "apple-vision",
  "rapidocr-onnx",
  "unavailable",
])

export const OcrStatusResponseSchema = z.object({
  platform: z.string(),
  engine: OcrEngineKindSchema,
  ready: z.boolean(),
  detail: z.string(),
  pythonPath: z.string().nullable(),
  binaryPath: z.string().nullable(),
})

export const OcrRecognizeBodySchema = z.object({
  /** PNG/JPEG 图片 base64（允许带 data:image/...;base64, 前缀）。 */
  imageBase64: z.string().trim().min(1, "请提供待识别图片").max(20_000_000),
  languages: z.array(z.string().trim().min(1).max(20)).max(6).optional(),
  region: OcrRegionSchema.optional(),
})

export const OcrRecognizeResponseSchema = z.object({
  engine: OcrEngineKindSchema,
  platform: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  durationMs: z.number().int(),
  items: z.array(OcrTextItemSchema),
})

export type OcrBounds = z.infer<typeof OcrBoundsSchema>
export type OcrRegion = z.infer<typeof OcrRegionSchema>
export type OcrTextItem = z.infer<typeof OcrTextItemSchema>
export type OcrEngineKind = z.infer<typeof OcrEngineKindSchema>
export type OcrStatusResponse = z.infer<typeof OcrStatusResponseSchema>
export type OcrRecognizeBody = z.infer<typeof OcrRecognizeBodySchema>
export type OcrRecognizeResponse = z.infer<typeof OcrRecognizeResponseSchema>
