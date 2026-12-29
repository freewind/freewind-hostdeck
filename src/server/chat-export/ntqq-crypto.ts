import crypto from "node:crypto"

export const NTQQ_HEADER_SIZE = 1024
export const NTQQ_PAGE_SIZE = 4096
export const NTQQ_RESERVE_SIZE = 48
export const NTQQ_HMAC_SIZE = 20
export const NTQQ_KDF_ITER = 4000

const SQLITE_HEADER_MAGIC = Buffer.from("SQLite format 3\x00", "ascii")
const NTQQ_DB_MARKER = Buffer.from("QQ_NT DB", "ascii")
const WAL_MAGIC_BE = 0x377f0682
const WAL_MAGIC_LE = 0x377f0683

export type NtqqHeaderInfo = {
  rand: string
  version: string
  hmacAlgorithm: string
  timestamp: number | null
}

const md5Hex = (input: string): string =>
  crypto.createHash("md5").update(input, "utf8").digest("hex")

/** 计算 NTQQ 账号数据库目录哈希：md5(md5(uid) + "nt_kernel")。 */
export const deriveNtqqPathHash = (uid: string): string => {
  const first = md5Hex(uid)
  return md5Hex(`${first}nt_kernel`)
}

/** 计算 Android NTQQ 数据库 SQLCipher 密钥：md5(md5(uid) + rand)。 */
export const deriveNtqqDbKey = (uid: string, rand: string): string => {
  const first = md5Hex(uid)
  return md5Hex(`${first}${rand}`)
}

const readVarint = (
  buf: Buffer,
  start: number
): { value: number; next: number } | null => {
  let value = 0
  let shift = 0
  let pos = start
  while (pos < buf.length) {
    const byte = buf[pos]
    pos += 1
    value += (byte & 0x7f) * 2 ** shift
    if ((byte & 0x80) === 0) {
      return { value, next: pos }
    }
    shift += 7
    if (shift > 56) return null
  }
  return null
}

/** 解析 NTQQ 1024 字节自定义文件头中的 QQ_NT DB protobuf 元数据。 */
export const parseNtqqHeader = (buffer: Buffer): NtqqHeaderInfo | null => {
  if (buffer.length < NTQQ_HEADER_SIZE) return null
  const idx = buffer.indexOf(NTQQ_DB_MARKER)
  if (idx < 0 || idx + 12 > NTQQ_HEADER_SIZE) return null
  const pbLen = buffer.readUInt32LE(idx + 8)
  const pbEnd = Math.min(NTQQ_HEADER_SIZE, idx + 12 + pbLen)
  const pb = buffer.subarray(idx + 12, pbEnd)

  let pos = 0
  let rand = ""
  let version = ""
  let hmacAlgorithm = ""
  let timestamp: number | null = null

  while (pos < pb.length) {
    const tagRes = readVarint(pb, pos)
    if (!tagRes || tagRes.value === 0) break
    pos = tagRes.next
    const fieldNumber = tagRes.value >>> 3
    const wireType = tagRes.value & 7

    if (wireType === 2) {
      const lenRes = readVarint(pb, pos)
      if (!lenRes) break
      pos = lenRes.next
      const slice = pb.subarray(pos, pos + lenRes.value)
      pos += lenRes.value
      const text = slice.toString("utf8")
      if (fieldNumber === 2) rand = text
      else if (fieldNumber === 3) version = text
      else if (fieldNumber === 4) hmacAlgorithm = text
    } else if (wireType === 0) {
      const valRes = readVarint(pb, pos)
      if (!valRes) break
      pos = valRes.next
      if (fieldNumber === 5) timestamp = valRes.value
    } else {
      break
    }
  }

  if (!rand) return null
  return { rand, version, hmacAlgorithm, timestamp }
}

const verifyAndDecryptPage = (
  pageData: Buffer,
  pageNo: number,
  encKey: Buffer,
  macKey: Buffer
): Buffer => {
  const ctStart = pageNo === 1 ? 16 : 0
  const ctEnd = NTQQ_PAGE_SIZE - NTQQ_RESERVE_SIZE
  const iv = pageData.subarray(ctEnd, ctEnd + 16)
  const storedMac = pageData.subarray(ctEnd + 16, ctEnd + 16 + NTQQ_HMAC_SIZE)
  const macContent = pageData.subarray(ctStart, ctEnd + 16)

  const pageNoLe = Buffer.alloc(4)
  pageNoLe.writeUInt32LE(pageNo, 0)
  const computedMac = crypto
    .createHmac("sha1", macKey)
    .update(macContent)
    .update(pageNoLe)
    .digest()

  if (!computedMac.equals(storedMac)) {
    throw new Error(`NTQQ 数据库第 ${pageNo} 页 HMAC 校验失败`)
  }

  const ciphertext = pageData.subarray(ctStart, ctEnd)
  const decipher = crypto.createDecipheriv("aes-256-cbc", encKey, iv)
  decipher.setAutoPadding(false)
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ])

  const out = Buffer.alloc(NTQQ_PAGE_SIZE)
  if (pageNo === 1) {
    SQLITE_HEADER_MAGIC.copy(out, 0)
    plaintext.copy(out, 16)
  } else {
    plaintext.copy(out, 0)
  }
  return out
}

export type DecryptNtqqResult = {
  data: Buffer
  basePages: number
  walFramesApplied: number
  totalPages: number
  rand: string
  version: string
}

/**
 * 解密 Android NTQQ SQLCipher 数据库（含可选 WAL 已提交帧合并）。
 * 解密后将 page 1 的 WAL 标志置为普通回滚模式（1, 1），便于 node:sqlite 单文件只读打开。
 */
export const decryptNtqqDb = (
  dbBuffer: Buffer,
  walBuffer: Buffer | null,
  uid: string
): DecryptNtqqResult => {
  if (dbBuffer.length < NTQQ_HEADER_SIZE + NTQQ_PAGE_SIZE) {
    throw new Error(`NTQQ 数据库文件过小：${dbBuffer.length} 字节`)
  }
  const header = parseNtqqHeader(dbBuffer)
  if (!header) {
    throw new Error("未识别到 QQ_NT DB 加密头")
  }

  const keyAscii = Buffer.from(deriveNtqqDbKey(uid, header.rand), "ascii")
  const body = dbBuffer.subarray(NTQQ_HEADER_SIZE)
  const salt = body.subarray(0, 16)
  const encKey = crypto.pbkdf2Sync(keyAscii, salt, NTQQ_KDF_ITER, 32, "sha512")
  const macSalt = Buffer.alloc(16)
  for (let i = 0; i < 16; i += 1) {
    macSalt[i] = salt[i] ^ 0x3a
  }
  const macKey = crypto.pbkdf2Sync(encKey, macSalt, 2, 32, "sha512")

  const basePages = Math.floor(body.length / NTQQ_PAGE_SIZE)
  const pages = new Map<number, Buffer>()
  for (let pno = 1; pno <= basePages; pno += 1) {
    const start = (pno - 1) * NTQQ_PAGE_SIZE
    const chunk = body.subarray(start, start + NTQQ_PAGE_SIZE)
    pages.set(pno, verifyAndDecryptPage(chunk, pno, encKey, macKey))
  }

  let walFramesApplied = 0
  if (walBuffer && walBuffer.length >= 32) {
    const magic = walBuffer.readUInt32BE(0)
    const pageSize = walBuffer.readUInt32BE(8)
    const salt1 = walBuffer.readUInt32BE(16)
    const salt2 = walBuffer.readUInt32BE(20)
    if (
      (magic === WAL_MAGIC_BE || magic === WAL_MAGIC_LE) &&
      pageSize === NTQQ_PAGE_SIZE
    ) {
      let off = 32
      let lastCommittedSize = basePages
      const txFrames = new Map<number, Buffer>()

      while (off + 24 + NTQQ_PAGE_SIZE <= walBuffer.length) {
        const pgno = walBuffer.readUInt32BE(off)
        const dbSize = walBuffer.readUInt32BE(off + 4)
        const frameSalt1 = walBuffer.readUInt32BE(off + 8)
        const frameSalt2 = walBuffer.readUInt32BE(off + 12)
        if (frameSalt1 !== salt1 || frameSalt2 !== salt2 || pgno === 0) break

        const frameData = walBuffer.subarray(
          off + 24,
          off + 24 + NTQQ_PAGE_SIZE
        )
        off += 24 + NTQQ_PAGE_SIZE

        let decrypted: Buffer
        try {
          decrypted = verifyAndDecryptPage(frameData, pgno, encKey, macKey)
        } catch {
          // 并发读取时末尾帧可能尚未写完，忽略未完整事务。
          break
        }
        txFrames.set(pgno, decrypted)
        if (dbSize !== 0) {
          for (const [k, v] of txFrames.entries()) {
            pages.set(k, v)
            walFramesApplied += 1
          }
          lastCommittedSize = dbSize
          txFrames.clear()
        }
      }

      for (const key of pages.keys()) {
        if (key > lastCommittedSize) {
          pages.delete(key)
        }
      }
    }
  }

  const page1 = pages.get(1)
  if (!page1) {
    throw new Error("解密结果缺少第 1 页")
  }
  page1[18] = 1
  page1[19] = 1

  let totalPages = basePages
  for (const key of pages.keys()) {
    if (key > totalPages) totalPages = key
  }

  const out = Buffer.alloc(totalPages * NTQQ_PAGE_SIZE)
  for (let pno = 1; pno <= totalPages; pno += 1) {
    const page = pages.get(pno)
    if (page) page.copy(out, (pno - 1) * NTQQ_PAGE_SIZE)
  }

  return {
    data: out,
    basePages,
    walFramesApplied,
    totalPages,
    rand: header.rand,
    version: header.version,
  }
}
