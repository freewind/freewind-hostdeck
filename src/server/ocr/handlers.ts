import { createDomainApp, respondPublicError } from "@server/common/hono"
import { ocrRoutes } from "@shared/api-contract/routes/ocr"
import { getOcrStatus, recognizeImageBuffer } from "./service"
import { decodeImageBase64 } from "./utils"

export const createOcrApp = () =>
  createDomainApp()
    .openapi(ocrRoutes.getOcrStatus, async (c) => {
      return c.json(await getOcrStatus(), 200)
    })
    .openapi(ocrRoutes.recognizeImage, async (c) => {
      const body = c.req.valid("json")
      try {
        const buffer = decodeImageBase64(body.imageBase64)
        const result = await recognizeImageBuffer(buffer, {
          languages: body.languages,
          region: body.region,
        })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
