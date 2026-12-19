import { closeSync, openSync, readSync } from "node:fs"

const EXIF_HEADER_READ_BYTES = 64 * 1024
const MIN_EXIF_THUMB_BYTES = 100

/**
 * 从 JPEG 文件头部 APP1 (Exif) 段直接提取内嵌缩略图（零解码，< 1ms）。
 * 找不到、格式异常或非 JPEG 压缩缩略图时返回 null，交由 sharp 常规路径处理。
 */
export const extractJpegExifThumbnail = (filePath: string): Buffer | null => {
  let fd: number
  let buf: Buffer
  try {
    fd = openSync(filePath, "r")
    try {
      const raw = Buffer.allocUnsafe(EXIF_HEADER_READ_BYTES)
      const bytesRead = readSync(fd, raw, 0, EXIF_HEADER_READ_BYTES, 0)
      if (bytesRead < 32) return null
      buf = raw.subarray(0, bytesRead)
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }

  // 检查 JPEG SOI 魔数 0xFF 0xD8
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null

  let offset = 2
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) return null
    const marker = buf[offset + 1]
    if (marker === undefined) return null
    // 跳过填充 0xFF
    if (marker === 0xff) {
      offset += 1
      continue
    }
    // SOS / EOI 说明头部元数据结束
    if (marker === 0xda || marker === 0xd9) return null

    const segLen = buf.readUInt16BE(offset + 2)
    if (segLen < 2) return null
    const segStart = offset + 4
    const segEnd = offset + 2 + segLen
    if (segEnd > buf.length) return null

    // APP1 = 0xE1，头部标识 "Exif\0\0"
    if (
      marker === 0xe1 &&
      segLen >= 16 &&
      buf[segStart] === 0x45 &&
      buf[segStart + 1] === 0x78 &&
      buf[segStart + 2] === 0x69 &&
      buf[segStart + 3] === 0x66 &&
      buf[segStart + 4] === 0x00 &&
      buf[segStart + 5] === 0x00
    ) {
      return parseTiffThumbnail(buf.subarray(segStart + 6, segEnd))
    }

    offset = segEnd
  }
  return null
}

const parseTiffThumbnail = (tiff: Buffer): Buffer | null => {
  if (tiff.length < 8) return null
  const littleEndian =
    tiff[0] === 0x49 && tiff[1] === 0x49
      ? true
      : tiff[0] === 0x4d && tiff[1] === 0x4d
        ? false
        : null
  if (littleEndian === null) return null

  const readU16 = (pos: number): number =>
    littleEndian ? tiff.readUInt16LE(pos) : tiff.readUInt16BE(pos)
  const readU32 = (pos: number): number =>
    littleEndian ? tiff.readUInt32LE(pos) : tiff.readUInt32BE(pos)

  if (readU16(2) !== 42) return null
  const ifd0Offset = readU32(4)
  if (ifd0Offset + 2 > tiff.length) return null

  const ifd0Count = readU16(ifd0Offset)
  const nextIfdPtrPos = ifd0Offset + 2 + ifd0Count * 12
  if (nextIfdPtrPos + 4 > tiff.length) return null

  const ifd1Offset = readU32(nextIfdPtrPos)
  if (ifd1Offset === 0 || ifd1Offset + 2 > tiff.length) return null

  const ifd1Count = readU16(ifd1Offset)
  let thumbOffset = 0
  let thumbLength = 0
  let compression: number | null = null

  for (let i = 0; i < ifd1Count; i += 1) {
    const entry = ifd1Offset + 2 + i * 12
    if (entry + 12 > tiff.length) break
    const tag = readU16(entry)
    if (tag === 0x0103) {
      compression = readU16(entry + 8)
    } else if (tag === 0x0201) {
      thumbOffset = readU32(entry + 8)
    } else if (tag === 0x0202) {
      thumbLength = readU32(entry + 8)
    }
  }

  // compression === 6 表示 JPEG 压缩；部分相机省略此 tag，按魔数兜底校验
  if (compression !== null && compression !== 6) return null
  if (thumbOffset === 0 || thumbLength < MIN_EXIF_THUMB_BYTES) return null
  if (thumbOffset + thumbLength > tiff.length) return null

  const thumb = tiff.subarray(thumbOffset, thumbOffset + thumbLength)
  if (thumb[0] !== 0xff || thumb[1] !== 0xd8) return null
  if (thumb[thumb.length - 2] !== 0xff || thumb[thumb.length - 1] !== 0xd9) {
    return null
  }
  return Buffer.from(thumb)
}
