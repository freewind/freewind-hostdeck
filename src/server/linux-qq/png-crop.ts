import { deflateSync, inflateSync } from "node:zlib"

export type CropRect = {
  x: number
  y: number
  w: number
  h: number
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

const crc32 = (buf: Buffer): number => {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    const byte = buf[i] ?? 0
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

const buildChunk = (type: string, data: Buffer): Buffer => {
  const typeBuf = Buffer.from(type, "ascii")
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, crcInput, crcBuf])
}

const paethPredictor = (a: number, b: number, c: number): number => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

const unfilterScanlines = (
  raw: Buffer,
  height: number,
  stride: number,
  bpp: number
): Buffer | null => {
  if (raw.length < height * (stride + 1)) return null
  const out = Buffer.alloc(height * stride)
  let inOffset = 0

  for (let y = 0; y < height; y += 1) {
    const filter = raw[inOffset] ?? 0
    inOffset += 1
    const rowStart = y * stride
    const prevRowStart = (y - 1) * stride

    for (let x = 0; x < stride; x += 1) {
      const value = raw[inOffset + x] ?? 0
      const a = x >= bpp ? (out[rowStart + x - bpp] ?? 0) : 0
      const b = y > 0 ? (out[prevRowStart + x] ?? 0) : 0
      const c = y > 0 && x >= bpp ? (out[prevRowStart + x - bpp] ?? 0) : 0

      let recon = value
      if (filter === 1) recon = (value + a) & 0xff
      else if (filter === 2) recon = (value + b) & 0xff
      else if (filter === 3) recon = (value + ((a + b) >> 1)) & 0xff
      else if (filter === 4) recon = (value + paethPredictor(a, b, c)) & 0xff
      else if (filter !== 0) return null

      out[rowStart + x] = recon
    }
    inOffset += stride
  }
  return out
}

const encodePng = (
  width: number,
  height: number,
  colorType: number,
  pixels: Buffer,
  bpp: number
): Buffer => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = colorType
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = width * bpp
  const raw = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y += 1) {
    const dst = y * (stride + 1)
    raw[dst] = 0 // filter None
    pixels.copy(raw, dst + 1, y * stride, (y + 1) * stride)
  }
  const idat = deflateSync(raw)
  return Buffer.concat([
    PNG_SIG,
    buildChunk("IHDR", ihdr),
    buildChunk("IDAT", idat),
    buildChunk("IEND", Buffer.alloc(0)),
  ])
}

/**
 * 零依赖裁剪标准 8-bit RGB/RGBA 非隔行 PNG（scrot 默认输出格式）。
 */
export const cropPngRect = (png: Buffer, rect: CropRect): Buffer | null => {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIG)) return null

  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  const idatChunks: Buffer[] = []

  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.subarray(offset + 4, offset + 8).toString("ascii")
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > png.length) return null

    if (type === "IHDR") {
      if (length < 13) return null
      width = png.readUInt32BE(dataStart)
      height = png.readUInt32BE(dataStart + 4)
      bitDepth = png[dataStart + 8] ?? 0
      colorType = png[dataStart + 9] ?? 0
      interlace = png[dataStart + 12] ?? 0
    } else if (type === "IDAT") {
      idatChunks.push(png.subarray(dataStart, dataEnd))
    } else if (type === "IEND") {
      break
    }
    offset = dataEnd + 4
  }

  if (
    width <= 0 ||
    height <= 0 ||
    bitDepth !== 8 ||
    interlace !== 0 ||
    (colorType !== 2 && colorType !== 6) ||
    idatChunks.length === 0
  ) {
    return null
  }

  const x0 = Math.max(0, Math.floor(rect.x))
  const y0 = Math.max(0, Math.floor(rect.y))
  const x1 = Math.min(width, Math.ceil(rect.x + rect.w))
  const y1 = Math.min(height, Math.ceil(rect.y + rect.h))
  const outW = x1 - x0
  const outH = y1 - y0
  if (outW <= 0 || outH <= 0) return null

  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  let raw: Buffer
  try {
    raw = inflateSync(Buffer.concat(idatChunks))
  } catch {
    return null
  }

  const pixels = unfilterScanlines(raw, height, stride, bpp)
  if (!pixels) return null

  const outStride = outW * bpp
  const cropped = Buffer.alloc(outH * outStride)
  for (let row = 0; row < outH; row += 1) {
    const srcStart = (y0 + row) * stride + x0 * bpp
    pixels.copy(cropped, row * outStride, srcStart, srcStart + outStride)
  }

  return encodePng(outW, outH, colorType, cropped, bpp)
}

export const pngToDataUrl = (buf: Buffer): string =>
  `data:image/png;base64,${buf.toString("base64")}`
