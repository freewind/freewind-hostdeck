/** macOS 钥匙串范围：登录、系统、以及系统只读根证书。 */
export const CERTIFICATE_KEYCHAINS = [
  "login",
  "system",
  "system-roots",
] as const

export type CertificateKeychain = (typeof CERTIFICATE_KEYCHAINS)[number]

export const CERTIFICATE_KEYCHAIN_LABELS: Record<CertificateKeychain, string> =
  {
    login: "登录钥匙串",
    system: "系统钥匙串",
    "system-roots": "系统自带根证书",
  }

export const CERTIFICATE_TRUST_ACTIONS = [
  "trust_all",
  "trust_ssl",
  "trust_codesign",
  "deny",
  "reset",
] as const

export type CertificateTrustAction = (typeof CERTIFICATE_TRUST_ACTIONS)[number]

export const CERTIFICATE_VERIFY_POLICIES = ["basic", "ssl", "codeSign"] as const

export type CertificateVerifyPolicy =
  (typeof CERTIFICATE_VERIFY_POLICIES)[number]

export const CERTIFICATE_GENERATE_PURPOSES = ["https", "codesign"] as const

export type CertificateGeneratePurpose =
  (typeof CERTIFICATE_GENERATE_PURPOSES)[number]

export type ParsedPemEntry = {
  sha256: string | null
  sha1: string | null
  pem: string
}

export type ParsedTrustPolicy = {
  policy: string | null
  resultType: string | null
  allowedErrors: string[]
}

export type ParsedTrustEntry = {
  label: string
  policies: ParsedTrustPolicy[]
}

export type TrustDomainSummaryKind = "always_trust" | "deny" | "custom" | "none"

export type ParsedIdentityEntry = {
  sha1: string
  label: string
  issues: string[]
}

export const CERTIFICATE_SHA256_REGEX = /^[0-9A-F]{64}$/i

const unescapeDnValue = (value: string): string =>
  value.replace(/\\([,=+<>#;\\"])/g, "$1")

/** 从 OpenSSL/Node X.509 主题串（换行分隔或斜杠分隔）中提取 CN。 */
export const extractCnFromDistinguishedName = (dn: string): string | null => {
  if (!dn) return null
  for (const line of dn.split(/\r?\n/)) {
    const trimmed = line.trim()
    const match = trimmed.match(/^CN\s*=\s*(.+)$/)
    if (match?.[1]?.trim()) return unescapeDnValue(match[1].trim())
  }
  const slashMatch = dn.match(/(?:^|\/)CN=([^/\n]+)/)
  return slashMatch?.[1]?.trim() ? unescapeDnValue(slashMatch[1].trim()) : null
}

/** 拆解 `security find-certificate -a -Z -p` 输出的哈希与 PEM 块。 */
export const parseSecurityPemDump = (raw: string): ParsedPemEntry[] => {
  const entries: ParsedPemEntry[] = []
  let currentSha256: string | null = null
  let currentSha1: string | null = null
  let pemLines: string[] | null = null

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    if (pemLines !== null) {
      pemLines.push(line)
      if (line.trim() === "-----END CERTIFICATE-----") {
        entries.push({
          sha256: currentSha256,
          sha1: currentSha1,
          pem: `${pemLines.join("\n")}\n`,
        })
        currentSha256 = null
        currentSha1 = null
        pemLines = null
      }
      continue
    }

    const sha256Match = line.match(/^SHA-256 hash:\s*([0-9A-Fa-f]{64})\s*$/)
    if (sha256Match?.[1]) {
      currentSha256 = sha256Match[1].toUpperCase()
      continue
    }

    const sha1Match = line.match(/^SHA-1 hash:\s*([0-9A-Fa-f]{40})\s*$/)
    if (sha1Match?.[1]) {
      currentSha1 = sha1Match[1].toUpperCase()
      continue
    }

    if (line.trim() === "-----BEGIN CERTIFICATE-----") {
      pemLines = ["-----BEGIN CERTIFICATE-----"]
    }
  }

  return entries
}

/**
 * 解码 `security` 输出中的 `"..."` 属性字符串；
 * 含非 ASCII 字节时 `security` 会使用 `\344\270\255` 八进制转义。
 */
export const decodeSecurityBlobString = (raw: string): string => {
  const bytes: number[] = []
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (ch === "\\" && i + 3 < raw.length) {
      const oct = raw.slice(i + 1, i + 4)
      if (/^[0-7]{3}$/.test(oct)) {
        bytes.push(Number.parseInt(oct, 8))
        i += 3
        continue
      }
    }
    const encoded = new TextEncoder().encode(ch)
    for (const byte of encoded) bytes.push(byte)
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(
    Uint8Array.from(bytes)
  )
}

/** 解析 `security find-certificate -a -Z` 中的 `SHA-256 -> "labl"` 映射。 */
export const parseSecurityAttrLabels = (raw: string): Map<string, string> => {
  const map = new Map<string, string>()
  let currentSha256: string | null = null

  for (const line of raw.split(/\r?\n/)) {
    const sha256Match = line.match(/^SHA-256 hash:\s*([0-9A-Fa-f]{64})\s*$/)
    if (sha256Match?.[1]) {
      currentSha256 = sha256Match[1].toUpperCase()
      continue
    }
    if (!currentSha256) continue
    const labelMatch = line.match(/^\s*"labl"<blob>="(.*)"\s*$/)
    if (labelMatch?.[1] !== undefined) {
      const decoded = decodeSecurityBlobString(labelMatch[1]).trim()
      if (decoded && !map.has(currentSha256)) {
        map.set(currentSha256, decoded)
      }
    }
  }

  return map
}

/** 解析 `security dump-trust-settings [-d]` 文本输出。 */
export const parseDumpTrustSettings = (raw: string): ParsedTrustEntry[] => {
  const entries: ParsedTrustEntry[] = []
  let currentEntry: ParsedTrustEntry | null = null
  let currentPolicy: ParsedTrustPolicy | null = null

  const flushPolicy = () => {
    if (currentEntry && currentPolicy) {
      currentEntry.policies.push(currentPolicy)
      currentPolicy = null
    }
  }

  const flushEntry = () => {
    flushPolicy()
    if (currentEntry) {
      entries.push(currentEntry)
      currentEntry = null
    }
  }

  for (const line of raw.split(/\r?\n/)) {
    const certMatch = line.match(/^Cert\s+\d+:\s*(.+?)\s*$/)
    if (certMatch?.[1]) {
      flushEntry()
      currentEntry = {
        label: decodeSecurityBlobString(certMatch[1]),
        policies: [],
      }
      continue
    }

    if (!currentEntry) continue

    if (/^\s*Trust Setting\s+\d+:/.test(line)) {
      flushPolicy()
      currentPolicy = { policy: null, resultType: null, allowedErrors: [] }
      continue
    }

    if (!currentPolicy) continue

    const kvMatch = line.match(/^\s*([^:]+?)\s*:\s*(.+?)\s*$/)
    if (!kvMatch) continue
    const key = kvMatch[1]?.trim()
    const val = kvMatch[2]?.trim() ?? ""
    if (key === "Policy OID") currentPolicy.policy = val
    else if (key === "Result Type") currentPolicy.resultType = val
    else if (key === "Allowed Error" && val) {
      currentPolicy.allowedErrors.push(val)
    }
  }

  flushEntry()
  return entries
}

/** 汇总单域信任配置状态：macOS 里 trust settings 为 0 条表示所有策略始终信任。 */
export const summarizeTrustEntry = (
  entry: ParsedTrustEntry | null | undefined
): {
  configured: boolean
  summary: TrustDomainSummaryKind
  policies: ParsedTrustPolicy[]
} => {
  if (!entry) {
    return { configured: false, summary: "none", policies: [] }
  }
  if (entry.policies.length === 0) {
    return { configured: true, summary: "always_trust", policies: [] }
  }
  const hasDeny = entry.policies.some((p) => p.resultType === "deny")
  const allTrustRoot = entry.policies.every(
    (p) =>
      p.resultType === null ||
      p.resultType === "trustRoot" ||
      p.resultType === "trustAsRoot"
  )
  const summary: TrustDomainSummaryKind = hasDeny
    ? "deny"
    : allTrustRoot
      ? "custom"
      : "custom"
  return { configured: true, summary, policies: entry.policies }
}

/** 解析 `security find-identity` 输出中的 SHA-1 身份与异常标记（如 `CSSMERR_TP_NOT_TRUSTED`）。 */
export const parseFindIdentityOutput = (
  raw: string
): Map<string, ParsedIdentityEntry> => {
  const map = new Map<string, ParsedIdentityEntry>()
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(
      /^\s*\d+\)\s*([0-9A-Fa-f]{40})\s+"([^"]*)"(?:\s+\(([^)]+)\))?\s*$/
    )
    if (!match?.[1]) continue
    const sha1 = match[1].toUpperCase()
    const label = decodeSecurityBlobString(match[2] ?? "")
    const issue = match[3]?.trim()
    const prev = map.get(sha1)
    if (prev) {
      if (issue && !prev.issues.includes(issue)) prev.issues.push(issue)
    } else {
      map.set(sha1, {
        sha1,
        label,
        issues: issue ? [issue] : [],
      })
    }
  }
  return map
}

export const computeExpiryStatus = (
  validToIso: string | null,
  nowMs = Date.now()
): {
  daysRemaining: number | null
  expiryStatus: "valid" | "expiring_soon" | "expired" | "unknown"
} => {
  if (!validToIso) return { daysRemaining: null, expiryStatus: "unknown" }
  const targetMs = Date.parse(validToIso)
  if (!Number.isFinite(targetMs)) {
    return { daysRemaining: null, expiryStatus: "unknown" }
  }
  const daysRemaining = Math.floor((targetMs - nowMs) / 86_400_000)
  if (targetMs <= nowMs) {
    return { daysRemaining, expiryStatus: "expired" }
  }
  if (daysRemaining <= 30) {
    return { daysRemaining, expiryStatus: "expiring_soon" }
  }
  return { daysRemaining, expiryStatus: "valid" }
}

/** 构造安全的单引号 POSIX shell 参数字符串。 */
export const shellQuote = (value: string): string =>
  `'${value.replace(/'/g, `'\\''`)}'`

/** 转义 AppleScript 字符串字面量，防止引号或反斜杠破坏语句边界。 */
export const escapeAppleScriptString = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')

/** 净化证书下载文件名，避免路径分隔符或特殊字符破坏 Content-Disposition。 */
export const sanitizeDownloadFilename = (name: string): string => {
  const cleaned = name
    .trim()
    .replace(/\.{2,}/g, "_")
    .replace(/[^\w.\-\u4e00-\u9fff]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
  return `${cleaned || "certificate"}.crt`
}
