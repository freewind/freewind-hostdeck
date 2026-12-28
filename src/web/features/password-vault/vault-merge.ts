import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { argon2idAsync } from "@noble/hashes/argon2.js"
import { ENCRYPTED_VAULT_FORMAT_ID } from "./vault-file"

const CIPHER_XCHACHA20_POLY1305 = "xchacha20-poly1305"
const DEK_LEN = 32
const NONCE_LEN = 24
const MAX_HISTORY_ITEMS = 20

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const AAD_WRAP_PASSWORD = encoder.encode("fwpw-v1-wrap-password")
const AAD_PAYLOAD = encoder.encode("fwpw-v1-payload")

export type CipherBlob = {
  nonce: string
  ciphertext: string
}

export type VaultKdfParams = {
  algorithm: string
  mem_kib: number
  iterations: number
  parallelism: number
  salt: string
}

export type EncryptedVaultFile = {
  format: string
  version: number
  kdf: VaultKdfParams
  cipher: string
  wrapped_dek_by_password: CipherBlob
  wrapped_dek_by_recovery: CipherBlob
  payload: CipherBlob
}

type PasswordHistoryItem = {
  password: string
  last_used_date?: string
  [key: string]: unknown
}

type EntryRevision = {
  title: string
  saved_at: number
  [key: string]: unknown
}

export type VaultEntry = {
  id: string
  updated_at?: number
  created_at?: number
  deleted_at?: number | null
  password_history?: PasswordHistoryItem[]
  change_history?: EntryRevision[]
  [key: string]: unknown
}

export type DecryptedVault = {
  entries: VaultEntry[]
  [key: string]: unknown
}

export type VaultMergeStats = {
  added: number
  updated: number
  deleted: number
  unchanged: number
}

const decodeBase64Flexible = (input: string): Uint8Array => {
  const cleaned = input.trim().replaceAll("-", "+").replaceAll("_", "/")
  const padLen = (4 - (cleaned.length % 4)) % 4
  const padded = cleaned + "=".repeat(padLen)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

const encodeBase64UrlNoPad = (bytes: Uint8Array): string => {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0)
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "")
}

export const parseEncryptedVaultFile = (text: string): EncryptedVaultFile => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text.trim())
  } catch {
    throw new Error("密文文件不是有效的 JSON")
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("密文文件顶层必须是 JSON 对象")
  }
  const file = parsed as EncryptedVaultFile
  if (file.format !== ENCRYPTED_VAULT_FORMAT_ID) {
    throw new Error(`不支持的加密库格式：${String(file.format)}`)
  }
  if (file.version !== 1) {
    throw new Error(`不支持的加密库版本：${String(file.version)}`)
  }
  if (file.cipher !== CIPHER_XCHACHA20_POLY1305) {
    throw new Error(`不支持的加密算法：${String(file.cipher)}`)
  }
  if (
    !file.kdf ||
    typeof file.kdf.algorithm !== "string" ||
    file.kdf.algorithm.toLowerCase() !== "argon2id"
  ) {
    throw new Error(`不支持的 KDF 算法：${String(file.kdf?.algorithm)}`)
  }
  return file
}

const derivePasswordKek = async (
  masterPassword: string,
  kdf: VaultKdfParams
): Promise<Uint8Array> => {
  const salt = decodeBase64Flexible(kdf.salt)
  if (salt.length < 8) {
    throw new Error("KDF salt 长度无效")
  }
  return argon2idAsync(encoder.encode(masterPassword), salt, {
    t: kdf.iterations,
    m: kdf.mem_kib,
    p: kdf.parallelism,
    dkLen: DEK_LEN,
    version: 0x13,
  })
}

const openBlob = (
  key: Uint8Array,
  blob: CipherBlob,
  aad: Uint8Array
): Uint8Array => {
  const nonce = decodeBase64Flexible(blob.nonce)
  if (nonce.length !== NONCE_LEN) {
    throw new Error("Nonce 长度无效")
  }
  const ciphertext = decodeBase64Flexible(blob.ciphertext)
  return xchacha20poly1305(key, nonce, aad).decrypt(ciphertext)
}

const sealBlob = (
  key: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array
): CipherBlob => {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN))
  const ciphertext = xchacha20poly1305(key, nonce, aad).encrypt(plaintext)
  return {
    nonce: encodeBase64UrlNoPad(nonce),
    ciphertext: encodeBase64UrlNoPad(ciphertext),
  }
}

export const unlockVaultWithPassword = async (
  file: EncryptedVaultFile,
  masterPassword: string
): Promise<{ dek: Uint8Array; vault: DecryptedVault }> => {
  if (!masterPassword) {
    throw new Error("请输入主密码")
  }
  const kek = await derivePasswordKek(masterPassword, file.kdf)
  let dek: Uint8Array
  try {
    dek = openBlob(kek, file.wrapped_dek_by_password, AAD_WRAP_PASSWORD)
  } catch {
    throw new Error("主密码错误或密文已损坏")
  } finally {
    kek.fill(0)
  }
  if (dek.length !== DEK_LEN) {
    dek.fill(0)
    throw new Error("DEK 长度无效")
  }
  let plaintext: Uint8Array
  try {
    plaintext = openBlob(dek, file.payload, AAD_PAYLOAD)
  } catch {
    dek.fill(0)
    throw new Error("解密密码库失败：密钥不匹配或文件已损坏")
  }
  const parsed = JSON.parse(decoder.decode(plaintext)) as DecryptedVault
  if (!parsed || !Array.isArray(parsed.entries)) {
    dek.fill(0)
    throw new Error("解密后的密码库结构无效")
  }
  return { dek, vault: parsed }
}

export const encryptVaultWithDek = (
  baseFile: EncryptedVaultFile,
  dek: Uint8Array,
  vault: DecryptedVault
): EncryptedVaultFile => {
  const plaintext = encoder.encode(JSON.stringify(vault))
  return {
    ...baseFile,
    payload: sealBlob(dek, plaintext, AAD_PAYLOAD),
  }
}

const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`
}

const isDeletedEntry = (entry: VaultEntry): boolean =>
  entry.deleted_at !== undefined && entry.deleted_at !== null

const mergePasswordHistory = (
  a: readonly PasswordHistoryItem[] = [],
  b: readonly PasswordHistoryItem[] = []
): PasswordHistoryItem[] => {
  const seen = new Set<string>()
  const out: PasswordHistoryItem[] = []
  for (const item of [...a, ...b]) {
    const key = canonicalJson(item)
    if (!seen.has(key)) {
      seen.add(key)
      out.push(item)
    }
  }
  out.sort((x, y) =>
    String(y.last_used_date ?? "").localeCompare(String(x.last_used_date ?? ""))
  )
  return out.slice(0, MAX_HISTORY_ITEMS)
}

const mergeChangeHistory = (
  a: readonly EntryRevision[] = [],
  b: readonly EntryRevision[] = []
): EntryRevision[] => {
  const seen = new Set<string>()
  const out: EntryRevision[] = []
  for (const item of [...a, ...b]) {
    const key = canonicalJson(item)
    if (!seen.has(key)) {
      seen.add(key)
      out.push(item)
    }
  }
  out.sort((x, y) => Number(y.saved_at ?? 0) - Number(x.saved_at ?? 0))
  return out.slice(0, MAX_HISTORY_ITEMS)
}

/** 按 freewind-password 的规则执行条目级双向合并（不丢字段）。 */
export const mergeVaults = (
  base: DecryptedVault,
  incoming: DecryptedVault
): { vault: DecryptedVault; stats: VaultMergeStats } => {
  const entries: VaultEntry[] = base.entries.map((entry) =>
    structuredClone(entry)
  )
  const indexById = new Map<string, number>()
  for (let i = 0; i < entries.length; i += 1) {
    const item = entries[i]
    if (item) indexById.set(item.id, i)
  }

  const stats: VaultMergeStats = {
    added: 0,
    updated: 0,
    deleted: 0,
    unchanged: 0,
  }

  for (const rem of incoming.entries) {
    const idx = indexById.get(rem.id)
    if (idx === undefined) {
      if (isDeletedEntry(rem)) {
        stats.deleted += 1
      } else {
        stats.added += 1
      }
      indexById.set(rem.id, entries.length)
      entries.push(structuredClone(rem))
      continue
    }

    const loc = entries[idx]
    if (!loc) continue
    if (canonicalJson(loc) === canonicalJson(rem)) {
      stats.unchanged += 1
      continue
    }

    const mergedPwHistory = mergePasswordHistory(
      loc.password_history,
      rem.password_history
    )
    const mergedChangeHistory = mergeChangeHistory(
      loc.change_history,
      rem.change_history
    )
    const historyChanged =
      canonicalJson(mergedPwHistory) !==
        canonicalJson(loc.password_history ?? []) ||
      canonicalJson(mergedChangeHistory) !==
        canonicalJson(loc.change_history ?? [])

    const remUpdated = Number(rem.updated_at ?? 0)
    const locUpdated = Number(loc.updated_at ?? 0)
    const remoteWins =
      remUpdated > locUpdated ||
      (remUpdated === locUpdated && isDeletedEntry(rem) && !isDeletedEntry(loc))

    if (remoteWins) {
      if (isDeletedEntry(rem) && !isDeletedEntry(loc)) {
        stats.deleted += 1
      } else {
        stats.updated += 1
      }
      const nextEntry = structuredClone(rem)
      if (mergedPwHistory.length > 0) {
        nextEntry.password_history = mergedPwHistory
      }
      if (mergedChangeHistory.length > 0) {
        nextEntry.change_history = mergedChangeHistory
      }
      entries[idx] = nextEntry
    } else if (historyChanged) {
      stats.updated += 1
      const nextEntry = structuredClone(loc)
      if (mergedPwHistory.length > 0) {
        nextEntry.password_history = mergedPwHistory
      }
      if (mergedChangeHistory.length > 0) {
        nextEntry.change_history = mergedChangeHistory
      }
      entries[idx] = nextEntry
    } else {
      stats.unchanged += 1
    }
  }

  return {
    vault: {
      ...base,
      entries,
    },
    stats,
  }
}

/**
 * 使用一次性主密码在内存中解密并合并多份加密密码库，
 * 输出可直接上传到各主机的合并后 JSON 密文文本（不修改/不持久化主密码）。
 */
export const decryptAndMergeEncryptedVaults = async (
  encryptedTexts: readonly string[],
  masterPassword: string
): Promise<{
  mergedText: string
  stats: VaultMergeStats
}> => {
  if (encryptedTexts.length === 0) {
    throw new Error("没有可合并的密码库密文")
  }
  const files = encryptedTexts.map(parseEncryptedVaultFile)
  const firstFile = files[0]
  if (!firstFile) {
    throw new Error("没有可合并的密码库密文")
  }

  const unlockedList: Array<{ dek: Uint8Array; vault: DecryptedVault }> = []
  try {
    for (const file of files) {
      unlockedList.push(await unlockVaultWithPassword(file, masterPassword))
    }
    const base = unlockedList[0]
    if (!base) {
      throw new Error("没有可合并的密码库密文")
    }
    let mergedVault = base.vault
    const totalStats: VaultMergeStats = {
      added: 0,
      updated: 0,
      deleted: 0,
      unchanged: 0,
    }
    for (let i = 1; i < unlockedList.length; i += 1) {
      const next = unlockedList[i]
      if (!next) continue
      const res = mergeVaults(mergedVault, next.vault)
      mergedVault = res.vault
      totalStats.added += res.stats.added
      totalStats.updated += res.stats.updated
      totalStats.deleted += res.stats.deleted
      totalStats.unchanged += res.stats.unchanged
    }

    const encrypted = encryptVaultWithDek(firstFile, base.dek, mergedVault)
    return {
      mergedText: JSON.stringify(encrypted),
      stats: totalStats,
    }
  } finally {
    for (const item of unlockedList) {
      item.dek.fill(0)
    }
  }
}
