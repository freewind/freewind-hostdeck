import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  OcrRecognizeBodySchema,
  OcrRecognizeResponseSchema,
  OcrStatusResponseSchema,
} from "../schemas/ocr"

export const ocrRoutes = {
  getOcrStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.ocrStatus),
    summary: "获取当前主机本地 OCR（识图）引擎状态",
    responses: {
      200: jsonContent(OcrStatusResponseSchema, "OCR 引擎状态"),
      ...commonErrorResponses,
    },
  }),
  recognizeImage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.ocrRecognize),
    summary:
      "调用本机统一 OCR 接口识别图片文字与坐标（macOS Vision / Linux RapidOCR）",
    request: { body: jsonBody(OcrRecognizeBodySchema) },
    responses: {
      200: jsonContent(OcrRecognizeResponseSchema, "识别出的文字与像素坐标"),
      ...errorResponses(400, 409, 500),
      ...commonErrorResponses,
    },
  }),
} as const
