import type { ChatExportQqMessageElement } from "@shared/api-contract"

type PbField =
  | { fieldNumber: number; wireType: 0; value: bigint }
  | { fieldNumber: number; wireType: 2; value: Buffer }
  | { fieldNumber: number; wireType: 1 | 5; value: Buffer }

const readVarintBigInt = (
  buf: Buffer,
  start: number
): { value: bigint; next: number } | null => {
  let result = 0n
  let shift = 0n
  let pos = start
  while (pos < buf.length) {
    const byte = buf[pos]
    pos += 1
    result |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) {
      return { value: result, next: pos }
    }
    shift += 7n
    if (shift > 70n) return null
  }
  return null
}

export const parseProtobufFields = (buf: Buffer): PbField[] => {
  const out: PbField[] = []
  let pos = 0
  while (pos < buf.length) {
    const tagRes = readVarintBigInt(buf, pos)
    if (!tagRes) break
    pos = tagRes.next
    const fieldNumber = Number(tagRes.value >> 3n)
    const wireType = Number(tagRes.value & 7n)

    if (wireType === 0) {
      const valRes = readVarintBigInt(buf, pos)
      if (!valRes) break
      pos = valRes.next
      out.push({ fieldNumber, wireType: 0, value: valRes.value })
    } else if (wireType === 2) {
      const lenRes = readVarintBigInt(buf, pos)
      if (!lenRes) break
      const length = Number(lenRes.value)
      pos = lenRes.next
      if (length < 0 || pos + length > buf.length) break
      out.push({
        fieldNumber,
        wireType: 2,
        value: buf.subarray(pos, pos + length),
      })
      pos += length
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) break
      out.push({ fieldNumber, wireType: 1, value: buf.subarray(pos, pos + 8) })
      pos += 8
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) break
      out.push({ fieldNumber, wireType: 5, value: buf.subarray(pos, pos + 4) })
      pos += 4
    } else {
      break
    }
  }
  return out
}

const getFirstString = (fields: PbField[], num: number): string => {
  for (const f of fields) {
    if (f.fieldNumber === num && f.wireType === 2) {
      return f.value.toString("utf8")
    }
  }
  return ""
}

const getFirstInt = (fields: PbField[], num: number): number => {
  for (const f of fields) {
    if (f.fieldNumber === num && f.wireType === 0) {
      return Number(f.value)
    }
  }
  return 0
}

const getFirstBytes = (fields: PbField[], num: number): Buffer | null => {
  for (const f of fields) {
    if (f.fieldNumber === num && f.wireType === 2) {
      return f.value
    }
  }
  return null
}

const getAllStrings = (fields: PbField[], num: number): string[] => {
  const values: string[] = []
  for (const f of fields) {
    if (f.fieldNumber === num && f.wireType === 2) {
      const text = f.value.toString("utf8").trim()
      if (text) values.push(text)
    }
  }
  return values
}

const extractArkSummary = (rawJson: string): string => {
  if (!rawJson.trim()) return "[卡片消息]"
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>
    if (typeof parsed.prompt === "string" && parsed.prompt.trim()) {
      return parsed.prompt.trim()
    }
    const meta = parsed.meta as Record<string, unknown> | undefined
    if (meta && typeof meta === "object") {
      for (const value of Object.values(meta)) {
        if (value && typeof value === "object") {
          const inner = value as Record<string, unknown>
          const title =
            typeof inner.title === "string"
              ? inner.title
              : typeof inner.desc === "string"
                ? inner.desc
                : ""
          if (title.trim()) return `[卡片] ${title.trim()}`
        }
      }
    }
  } catch {
    // 非标准 JSON 时回退到截断文本
  }
  return `[卡片] ${rawJson.slice(0, 120)}`
}

const hasControlChars = (input: string): boolean => {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code <= 0x08 || (code >= 0x0e && code <= 0x1f)) return true
  }
  return false
}

const extractGrayTipText = (fields: PbField[]): string => {
  const direct = getFirstString(fields, 47703) || getFirstString(fields, 47704)
  if (direct.trim()) return direct.trim()

  const pieces: string[] = []
  for (const raw of [
    ...getAllStrings(fields, 48210),
    ...getAllStrings(fields, 48217),
  ]) {
    if (raw.startsWith("{") && raw.endsWith("}")) {
      try {
        const obj = JSON.parse(raw) as Record<string, unknown>
        if (typeof obj.txt === "string" && obj.txt.trim()) {
          pieces.push(obj.txt.trim())
          continue
        }
      } catch {
        // 忽略 JSON 解析失败，保留原串或跳过二进制
      }
    }
    // 跳过包含控制字符的嵌套 protobuf 片段
    if (!hasControlChars(raw)) {
      pieces.push(raw)
    }
  }
  if (pieces.length > 0) return pieces.join(" ").trim()
  return "[系统提示]"
}

const parseSingleElement = (
  elemBuf: Buffer
): ChatExportQqMessageElement | null => {
  const fields = parseProtobufFields(elemBuf)
  const elemType = getFirstInt(fields, 45002)

  switch (elemType) {
    case 1: {
      const content = getFirstString(fields, 45101)
      const atType = getFirstInt(fields, 45102)
      if (!content && atType === 0) return null
      if (atType !== 0) {
        const atUid = getFirstString(fields, 45105)
        const atUin = getFirstInt(fields, 45104)
        return {
          type: "at",
          text: content || (atType === 1 ? "@全体成员" : "@某人"),
          meta: {
            atType,
            ...(atUin > 0 ? { uin: String(atUin) } : {}),
            ...(atUid ? { uid: atUid } : {}),
          },
        }
      }
      return { type: "text", text: content }
    }
    case 2: {
      const fileName = getFirstString(fields, 45402)
      const fileSize = getFirstInt(fields, 45405)
      const width = getFirstInt(fields, 45411)
      const height = getFirstInt(fields, 45412)
      const summary = getFirstString(fields, 45424)
      return {
        type: "image",
        text: summary || (fileName ? `[图片: ${fileName}]` : "[图片]"),
        meta: {
          ...(fileName ? { fileName } : {}),
          ...(fileSize > 0 ? { fileSize } : {}),
          ...(width > 0 ? { width } : {}),
          ...(height > 0 ? { height } : {}),
        },
      }
    }
    case 3: {
      const fileName = getFirstString(fields, 45402)
      const fileSize = getFirstInt(fields, 45405)
      return {
        type: "file",
        text: fileName ? `[文件: ${fileName}]` : "[文件]",
        meta: {
          ...(fileName ? { fileName } : {}),
          ...(fileSize > 0 ? { fileSize } : {}),
        },
      }
    }
    case 4: {
      const duration = getFirstInt(fields, 45410)
      return {
        type: "voice",
        text: duration > 0 ? `[语音 ${duration}s]` : "[语音]",
        meta: duration > 0 ? { duration } : undefined,
      }
    }
    case 5: {
      const fileName = getFirstString(fields, 45402)
      const duration = getFirstInt(fields, 45410)
      const fileSize = getFirstInt(fields, 45405)
      return {
        type: "video",
        text:
          duration > 0
            ? `[视频 ${duration}s${fileName ? `: ${fileName}` : ""}]`
            : `[视频${fileName ? `: ${fileName}` : ""}]`,
        meta: {
          ...(fileName ? { fileName } : {}),
          ...(duration > 0 ? { duration } : {}),
          ...(fileSize > 0 ? { fileSize } : {}),
        },
      }
    }
    case 6: {
      const faceIndex = getFirstInt(fields, 47601)
      const faceText = getFirstString(fields, 47602)
      return {
        type: "face",
        text: faceText
          ? `[表情: ${faceText}]`
          : faceIndex > 0
            ? `[表情#${faceIndex}]`
            : "[表情]",
        meta: faceIndex > 0 ? { faceIndex } : undefined,
      }
    }
    case 7: {
      const replySeq = getFirstInt(fields, 47402)
      const replyBytes = getFirstBytes(fields, 47423)
      let preview = ""
      if (replyBytes) {
        const inner = parseNtqqMessageElements(replyBytes)
        preview = inner.text.replaceAll(/\s+/g, " ").trim().slice(0, 80)
      }
      return {
        type: "reply",
        text: preview ? `[回复: ${preview}]` : "[回复消息]",
        meta: replySeq > 0 ? { replySeq } : undefined,
      }
    }
    case 8: {
      return {
        type: "gray_tip",
        text: extractGrayTipText(fields),
      }
    }
    case 10: {
      const rawJson = getFirstString(fields, 47901)
      return {
        type: "card",
        text: extractArkSummary(rawJson),
      }
    }
    case 14: {
      const md = getFirstString(fields, 48701)
      return {
        type: "markdown",
        text: md || "[Markdown]",
      }
    }
    default: {
      if (elemType <= 0) return null
      return {
        type: "other",
        text: `[元素 type=${elemType}]`,
        meta: { elemType },
      }
    }
  }
}

/**
 * 解析 NTQQ nt_msg.db 中 40800 BLOB 列的消息元素列表。
 * 兼容顶层 repeated 40800 包装与直接元素字节流两种嵌套形态。
 */
export const parseNtqqMessageElements = (
  blob: Uint8Array | Buffer | null | undefined
): { text: string; elements: ChatExportQqMessageElement[] } => {
  if (!blob || blob.length === 0) {
    return { text: "", elements: [] }
  }
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob)
  const topFields = parseProtobufFields(buf)
  const elements: ChatExportQqMessageElement[] = []

  const wrappedElems = topFields.filter(
    (f): f is { fieldNumber: number; wireType: 2; value: Buffer } =>
      f.fieldNumber === 40800 && f.wireType === 2
  )

  if (wrappedElems.length > 0) {
    for (const field of wrappedElems) {
      const elem = parseSingleElement(field.value)
      if (elem) elements.push(elem)
    }
  } else {
    const elem = parseSingleElement(buf)
    if (elem) elements.push(elem)
  }

  const text = elements
    .map((el) => el.text)
    .filter((s) => s.length > 0)
    .join("")
    .trim()

  return { text, elements }
}
