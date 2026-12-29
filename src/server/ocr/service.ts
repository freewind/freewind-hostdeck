import { randomUUID } from "node:crypto"
import { unlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import type {
  OcrRecognizeResponse,
  OcrRegion,
  OcrStatusResponse,
} from "@shared/api-contract"
import { getRapidOcrStatus, runRapidOcr } from "./linux-rapidocr"
import { getMacVisionStatus, runMacVisionOcr } from "./macos-vision"
import { filterOcrItemsByRegion } from "./utils"

export type RecognizeOptions = {
  languages?: string[]
  region?: OcrRegion
}

export const getOcrStatus = async (): Promise<OcrStatusResponse> => {
  if (process.platform === "darwin") {
    const mac = await getMacVisionStatus()
    return {
      platform: process.platform,
      engine: mac.ready ? "apple-vision" : "unavailable",
      ready: mac.ready,
      detail: mac.detail,
      pythonPath: null,
      binaryPath: mac.binaryPath,
    }
  }
  const rapid = await getRapidOcrStatus()
  return {
    platform: process.platform,
    engine: rapid.ready ? "rapidocr-onnx" : "unavailable",
    ready: rapid.ready,
    detail: rapid.detail,
    pythonPath: rapid.pythonPath,
    binaryPath: null,
  }
}

/**
 * 统一跨平台本地 OCR 入口：
 * - macOS：原生 Apple Vision（编译缓存 Swift 二进制）
 * - Linux / 其他：RapidOCR ONNX（常驻 Python worker）
 */
export const recognizeImageBuffer = async (
  imageBuffer: Buffer,
  options: RecognizeOptions = {}
): Promise<OcrRecognizeResponse> => {
  if (imageBuffer.length === 0) {
    throw new PublicOperationError(400, "待识别图片为空")
  }
  const startedAt = Date.now()
  const tmpFile = path.join(os.tmpdir(), `hostdeck-ocr-${randomUUID()}.png`)
  writeFileSync(tmpFile, imageBuffer)
  try {
    if (process.platform === "darwin") {
      const raw = await runMacVisionOcr(tmpFile, options.languages)
      return {
        engine: "apple-vision",
        platform: process.platform,
        width: raw.width,
        height: raw.height,
        durationMs: Date.now() - startedAt,
        items: filterOcrItemsByRegion(
          raw.items,
          raw.width,
          raw.height,
          options.region
        ),
      }
    }
    const raw = await runRapidOcr(tmpFile)
    return {
      engine: "rapidocr-onnx",
      platform: process.platform,
      width: raw.width,
      height: raw.height,
      durationMs: Date.now() - startedAt,
      items: filterOcrItemsByRegion(
        raw.items,
        raw.width,
        raw.height,
        options.region
      ),
    }
  } finally {
    try {
      unlinkSync(tmpFile)
    } catch {
      // 忽略临时文件清理失败
    }
  }
}
