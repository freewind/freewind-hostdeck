import type {
  OcrRecognizeBody,
  OcrRecognizeResponse,
  OcrStatusResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const ocrApi = createDomainClient<"ocr">()

export const fetchOcrStatus = async (): Promise<OcrStatusResponse> =>
  unwrapResponse<OcrStatusResponse>(await ocrApi.api.ocr.status.$get())

export const recognizeOcrImage = async (
  body: OcrRecognizeBody
): Promise<OcrRecognizeResponse> =>
  unwrapResponse<OcrRecognizeResponse>(
    await ocrApi.api.ocr.recognize.$post({ json: body })
  )
