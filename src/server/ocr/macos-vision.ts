import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type { OcrTextItem } from "@shared/api-contract"

const execFileAsync = promisify(execFile)

/**
 * macOS 原生 Apple Vision 中文 OCR 工具源码。
 * 通过编译缓存为单个二进制，避免每次识别重复编译或依赖 Python/Tesseract。
 */
const VISION_SWIFT_SOURCE = `
import Foundation
import Vision
import AppKit

struct OcrBounds: Codable {
  let left: Int
  let top: Int
  let right: Int
  let bottom: Int
  let cx: Int
  let cy: Int
}

struct OcrItem: Codable {
  let text: String
  let score: Double
  let bounds: OcrBounds
}

struct OcrOutput: Codable {
  let width: Int
  let height: Int
  let items: [OcrItem]
}

guard CommandLine.arguments.count >= 2 else {
  fputs("usage: hostdeck-vision-ocr <imagePath> [lang1,lang2,...]\\n", stderr)
  exit(2)
}

let imagePath = CommandLine.arguments[1]
let langs: [String]
if CommandLine.arguments.count >= 3 && !CommandLine.arguments[2].isEmpty {
  langs = CommandLine.arguments[2].split(separator: ",").map { String($0) }
} else {
  langs = ["zh-Hans", "zh-Hant", "en-US"]
}

let url = URL(fileURLWithPath: imagePath)
guard let nsImage = NSImage(contentsOf: url),
      let tiff = nsImage.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let cgImage = bitmap.cgImage else {
  fputs("failed to load image\\n", stderr)
  exit(3)
}

let imgW = cgImage.width
let imgH = cgImage.height

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
request.recognitionLanguages = langs

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
  try handler.perform([request])
} catch {
  fputs("vision error: \\(error.localizedDescription)\\n", stderr)
  exit(4)
}

var items: [OcrItem] = []
for obs in request.results ?? [] {
  guard let top = obs.topCandidates(1).first else { continue }
  let box = obs.boundingBox
  // Vision 使用左下角原点归一化坐标，转为左上角原点像素坐标。
  let left = max(0, min(imgW, Int((box.minX * Double(imgW)).rounded())))
  let right = max(left, min(imgW, Int((box.maxX * Double(imgW)).rounded())))
  let topPx = max(0, min(imgH, Int(((1.0 - box.maxY) * Double(imgH)).rounded())))
  let bottomPx = max(topPx, min(imgH, Int(((1.0 - box.minY) * Double(imgH)).rounded())))
  items.append(OcrItem(
    text: top.string,
    score: Double(top.confidence),
    bounds: OcrBounds(
      left: left,
      top: topPx,
      right: right,
      bottom: bottomPx,
      cx: (left + right) / 2,
      cy: (topPx + bottomPx) / 2
    )
  ))
}

items.sort { a, b in
  if abs(a.bounds.cy - b.bounds.cy) > 12 {
    return a.bounds.cy < b.bounds.cy
  }
  return a.bounds.left < b.bounds.left
}

let encoder = JSONEncoder()
let data = try encoder.encode(OcrOutput(width: imgW, height: imgH, items: items))
FileHandle.standardOutput.write(data)
`

const SOURCE_HASH = createHash("sha256")
  .update(VISION_SWIFT_SOURCE)
  .digest("hex")
  .slice(0, 12)

const getOcrDir = () => path.join(DATA_DIR, "ocr")
export const getVisionBinaryPath = () =>
  path.join(getOcrDir(), `hostdeck-vision-ocr-${SOURCE_HASH}`)

let compilePromise: Promise<string> | null = null

const checkSwiftcAvailable = async (): Promise<boolean> => {
  try {
    await execFileAsync("swiftc", ["--version"], { timeout: 5_000 })
    return true
  } catch {
    return false
  }
}

export const getMacVisionStatus = async (): Promise<{
  ready: boolean
  detail: string
  binaryPath: string | null
}> => {
  const binPath = getVisionBinaryPath()
  if (existsSync(binPath)) {
    return {
      ready: true,
      detail: "Apple Vision 原生 OCR 已编译就绪",
      binaryPath: binPath,
    }
  }
  const hasSwiftc = await checkSwiftcAvailable()
  if (!hasSwiftc) {
    return {
      ready: false,
      detail: "未检测到 swiftc（请安装 Xcode Command Line Tools）",
      binaryPath: null,
    }
  }
  return {
    ready: true,
    detail: "Apple Vision 可用，首次识图时自动编译并缓存",
    binaryPath: binPath,
  }
}

export const ensureVisionBinary = async (): Promise<string> => {
  const binPath = getVisionBinaryPath()
  if (existsSync(binPath)) return binPath
  if (compilePromise) return compilePromise

  compilePromise = (async () => {
    const dir = getOcrDir()
    mkdirSync(dir, { recursive: true })
    const srcPath = path.join(dir, `hostdeck-vision-ocr-${SOURCE_HASH}.swift`)
    writeFileSync(srcPath, VISION_SWIFT_SOURCE, "utf8")
    try {
      await execFileAsync(
        "swiftc",
        [
          "-O",
          srcPath,
          "-framework",
          "Vision",
          "-framework",
          "AppKit",
          "-o",
          binPath,
        ],
        { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
      )
      return binPath
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new PublicOperationError(
        500,
        `编译 Apple Vision OCR 工具失败：${detail}`
      )
    } finally {
      compilePromise = null
    }
  })()

  return compilePromise
}

export const runMacVisionOcr = async (
  imagePath: string,
  languages?: string[]
): Promise<{ width: number; height: number; items: OcrTextItem[] }> => {
  const binPath = await ensureVisionBinary()
  const args = [imagePath]
  if (languages && languages.length > 0) {
    args.push(languages.join(","))
  }
  try {
    const { stdout } = await execFileAsync(binPath, args, {
      timeout: 15_000,
      maxBuffer: 8 * 1024 * 1024,
    })
    return JSON.parse(stdout) as {
      width: number
      height: number
      items: OcrTextItem[]
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(500, `Apple Vision 识图失败：${detail}`)
  }
}
