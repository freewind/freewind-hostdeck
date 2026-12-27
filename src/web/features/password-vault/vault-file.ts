export const ENCRYPTED_VAULT_FORMAT_ID = "freewind-password-encrypted-vault"

export type VaultValidationResult =
  | {
      ok: true
      normalizedText: string
      byteSize: number
      cipher: string | null
    }
  | {
      ok: false
      message: string
    }

/** 前端上传前预校验：只接受 version=1 的端到端加密密文 JSON，避免误传明文。 */
export const validateEncryptedVaultText = (
  text: string
): VaultValidationResult => {
  const trimmed = text.trim()
  if (!trimmed) {
    return { ok: false, message: "密文内容不能为空" }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, message: "内容不是有效的 JSON 密文文件" }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, message: "密文顶层必须是 JSON 对象" }
  }
  const record = parsed as Record<string, unknown>
  if (record.format !== ENCRYPTED_VAULT_FORMAT_ID) {
    return {
      ok: false,
      message: `仅接受加密后的密文文件（format=${ENCRYPTED_VAULT_FORMAT_ID}），已拒绝非密文内容`,
    }
  }
  if (record.version !== 1) {
    return { ok: false, message: "不支持的密文格式版本（仅支持 version=1）" }
  }
  if (
    !record.payload ||
    typeof record.payload !== "object" ||
    Array.isArray(record.payload)
  ) {
    return { ok: false, message: "密文文件缺少有效的 payload 字段" }
  }
  return {
    ok: true,
    normalizedText: text,
    byteSize: new TextEncoder().encode(text).byteLength,
    cipher: typeof record.cipher === "string" ? record.cipher : null,
  }
}

export const formatShortEtag = (etag: string | null): string => {
  if (!etag) return "—"
  if (etag.length <= 20) return etag
  return `${etag.slice(0, 12)}…${etag.slice(-8)}`
}

export const formatIsoDateTime = (value: string | null): string => {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number): string => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export const extractConflictEtag = (body: unknown): string | null => {
  if (body && typeof body === "object" && "etag" in body) {
    const value = (body as { etag: unknown }).etag
    return typeof value === "string" && value.trim() ? value.trim() : null
  }
  return null
}

export type HostVaultComparison =
  | "base"
  | "match"
  | "diff"
  | "remote-only"
  | "missing"
  | "unreachable"

/** 按当前主机的 ETag 对比其他主机的密文状态。 */
export const compareVaultEtag = (params: {
  isActive: boolean
  activeEtag: string | null
  activeLoaded: boolean
  targetLoaded: boolean
  targetExists: boolean
  targetEtag: string | null
}): HostVaultComparison => {
  if (!params.targetLoaded) return "unreachable"
  if (!params.targetExists || !params.targetEtag) return "missing"
  if (params.isActive) return "base"
  if (!params.activeLoaded || !params.activeEtag) return "remote-only"
  return params.targetEtag === params.activeEtag ? "match" : "diff"
}
