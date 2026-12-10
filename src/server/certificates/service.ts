import { execFile } from "node:child_process"
import { X509Certificate } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { isIP } from "node:net"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import type {
  CertificatesListResponse,
  DeleteCertificateBody,
  GenerateCertificateBody,
  GenerateCertificateResponse,
  ImportCertificateBody,
  ImportCertificateResponse,
  MachineCertificate,
  UpdateCertificateTrustBody,
  VerifyCertificateBody,
  VerifyCertificateResponse,
} from "@shared/api-contract"
import {
  CERTIFICATE_KEYCHAIN_LABELS,
  CERTIFICATE_SHA256_REGEX,
  type CertificateKeychain,
  type CertificateTrustAction,
  computeExpiryStatus,
  escapeAppleScriptString,
  extractCnFromDistinguishedName,
  type ParsedIdentityEntry,
  type ParsedTrustEntry,
  parseDumpTrustSettings,
  parseFindIdentityOutput,
  parseSecurityAttrLabels,
  parseSecurityPemDump,
  sanitizeDownloadFilename,
  shellQuote,
  summarizeTrustEntry,
} from "@shared/certificates"

const execFileAsync = promisify(execFile)

const SECURITY_BIN = "/usr/bin/security"
const OPENSSL_BIN = "/usr/bin/openssl"
const OSASCRIPT_BIN = "/usr/bin/osascript"
const MAX_BUFFER_BYTES = 32 * 1024 * 1024
const MAX_IMPORT_BYTES = 2 * 1024 * 1024

export type ExecResult = {
  exitCode: number
  stdout: string
  stderr: string
  timedOut?: boolean
}

export type CertificateCli = {
  platform: NodeJS.Platform
  homeDir: string
  exec: (
    bin: string,
    args: string[],
    options?: { timeoutMs?: number }
  ) => Promise<ExecResult>
  exists: (targetPath: string) => boolean
}

const defaultExec = async (
  bin: string,
  args: string[],
  options?: { timeoutMs?: number }
): Promise<ExecResult> => {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: options?.timeoutMs ?? 20_000,
      maxBuffer: MAX_BUFFER_BYTES,
      encoding: "utf8",
    })
    return { exitCode: 0, stdout: stdout ?? "", stderr: stderr ?? "" }
  } catch (error) {
    const err = error as {
      code?: unknown
      stdout?: unknown
      stderr?: unknown
      killed?: unknown
      signal?: unknown
      message?: unknown
    }
    const timedOut = Boolean(err.killed && err.signal === "SIGTERM")
    const exitCode = typeof err.code === "number" ? err.code : 1
    const stdout = typeof err.stdout === "string" ? err.stdout : ""
    const stderr =
      typeof err.stderr === "string" && err.stderr.trim()
        ? err.stderr
        : typeof err.message === "string"
          ? err.message
          : ""
    return { exitCode, stdout, stderr, timedOut }
  }
}

export const defaultCertificateCli: CertificateCli = {
  platform: process.platform,
  homeDir: os.homedir(),
  exec: defaultExec,
  exists: existsSync,
}

export const resolveKeychainPath = (
  scope: CertificateKeychain,
  homeDir = os.homedir()
): string => {
  switch (scope) {
    case "login":
      return path.join(homeDir, "Library/Keychains/login.keychain-db")
    case "system":
      return "/Library/Keychains/System.keychain"
    case "system-roots":
      return "/System/Library/Keychains/SystemRootCertificates.keychain"
  }
}

const isWritableKeychain = (
  scope: CertificateKeychain
): scope is "login" | "system" => scope === "login" || scope === "system"

const assertMacOs = (cli: CertificateCli): void => {
  if (cli.platform !== "darwin") {
    throw new PublicOperationError(400, "本机证书管理仅支持 macOS 钥匙串")
  }
}

const parseSubjectAltNames = (raw: string | undefined): string[] => {
  if (!raw) return []
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

const toIsoOrNull = (value: string | undefined): string | null => {
  if (!value) return null
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return value
  return new Date(ms).toISOString()
}

const isValidSha256 = (sha256: string): boolean =>
  CERTIFICATE_SHA256_REGEX.test(sha256)

const findMatchingTrustEntry = (
  entries: ParsedTrustEntry[],
  label: string,
  commonName: string
): ParsedTrustEntry | undefined =>
  entries.find((item) => item.label === label) ??
  entries.find((item) => item.label === commonName)

const splitPemCertificates = (text: string): string[] =>
  text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ??
  []

const withTempDir = async <T>(
  prefix: string,
  fn: (dir: string) => Promise<T>
): Promise<T> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

const formatCommandLine = (bin: string, args: string[]): string =>
  [bin, ...args.map(shellQuote)].join(" ")

const runPrivilegedShell = async (
  cli: CertificateCli,
  shellCommand: string,
  timeoutMs = 60_000
): Promise<ExecResult> => {
  const script = `do shell script "${escapeAppleScriptString(shellCommand)}" with administrator privileges`
  return cli.exec(OSASCRIPT_BIN, ["-e", script], { timeoutMs })
}

const isUserCanceledAuth = (text: string): boolean =>
  /(-128|User canceled|用户已取消|canceled|authorization was denied)/i.test(
    text
  )

const explainSecurityError = (
  result: ExecResult,
  actionLabel: string,
  manualCommand?: string
): string => {
  const detail = [result.stderr, result.stdout]
    .filter((part) => part.trim().length > 0)
    .join(" ")
    .trim()
  const cmdSuffix = manualCommand ? `；可在本机终端执行：${manualCommand}` : ""
  if (result.timedOut) {
    return `${actionLabel}等待本机桌面授权超时${cmdSuffix}`
  }
  if (isUserCanceledAuth(detail)) {
    return `${actionLabel}未获桌面授权或已取消${cmdSuffix}`
  }
  return `${actionLabel}失败${detail ? `：${detail}` : ""}${cmdSuffix}`
}

const buildTrustArgs = (input: {
  action: CertificateTrustAction
  domain: "user" | "admin"
  isCa: boolean
  certFile: string
}): string[] => {
  const isAdmin = input.domain === "admin"
  if (input.action === "reset") {
    return ["remove-trusted-cert", ...(isAdmin ? ["-d"] : []), input.certFile]
  }
  const resultType =
    input.action === "deny" ? "deny" : input.isCa ? "trustRoot" : "trustAsRoot"
  const policyArgs =
    input.action === "trust_ssl"
      ? ["-p", "ssl"]
      : input.action === "trust_codesign"
        ? ["-p", "codeSign"]
        : []
  return [
    "add-trusted-cert",
    ...(isAdmin ? ["-d"] : []),
    "-r",
    resultType,
    ...policyArgs,
    input.certFile,
  ]
}

const applyTrustWithFile = async (
  cli: CertificateCli,
  input: {
    action: CertificateTrustAction
    domain: "user" | "admin"
    isCa: boolean
    certFile: string
  }
): Promise<{
  ok: boolean
  error: string | null
  manualCommand: string
}> => {
  const args = buildTrustArgs(input)
  const displayArgs = buildTrustArgs({
    ...input,
    certFile: "<cert.crt>",
  })
  const manualCommand =
    input.domain === "admin"
      ? `sudo ${formatCommandLine(SECURITY_BIN, displayArgs)}`
      : formatCommandLine(SECURITY_BIN, displayArgs)

  if (input.domain === "admin") {
    const res = await runPrivilegedShell(
      cli,
      formatCommandLine(SECURITY_BIN, args)
    )
    if (res.exitCode === 0) {
      return { ok: true, error: null, manualCommand }
    }
    return {
      ok: false,
      error: explainSecurityError(res, "写入系统信任设置", manualCommand),
      manualCommand,
    }
  }

  const directRes = await cli.exec(SECURITY_BIN, args, { timeoutMs: 45_000 })
  if (directRes.exitCode === 0) {
    return { ok: true, error: null, manualCommand }
  }
  return {
    ok: false,
    error: explainSecurityError(directRes, "更新用户信任设置", manualCommand),
    manualCommand,
  }
}

export type CertificatesService = ReturnType<typeof createCertificatesService>

export const createCertificatesService = (
  cli: CertificateCli = defaultCertificateCli
) => {
  const readKeychainEntries = async (
    scope: CertificateKeychain,
    userTrustEntries: ParsedTrustEntry[],
    adminTrustEntries: ParsedTrustEntry[],
    identityMap: Map<string, ParsedIdentityEntry>
  ): Promise<{ loaded: boolean; items: MachineCertificate[] }> => {
    const kcPath = resolveKeychainPath(scope, cli.homeDir)
    if (!cli.exists(kcPath)) {
      return { loaded: false, items: [] }
    }

    const [pemDumpRes, attrDumpRes] = await Promise.all([
      cli.exec(SECURITY_BIN, ["find-certificate", "-a", "-Z", "-p", kcPath]),
      cli.exec(SECURITY_BIN, ["find-certificate", "-a", "-Z", kcPath]),
    ])

    if (pemDumpRes.exitCode !== 0 && !pemDumpRes.stdout.trim()) {
      return { loaded: false, items: [] }
    }

    const pemEntries = parseSecurityPemDump(pemDumpRes.stdout)
    const labelMap = parseSecurityAttrLabels(attrDumpRes.stdout)
    const nowMs = Date.now()
    const items: MachineCertificate[] = []

    for (const entry of pemEntries) {
      try {
        const cert = new X509Certificate(entry.pem)
        const sha256 = (
          entry.sha256 ?? cert.fingerprint256.replace(/:/g, "")
        ).toUpperCase()
        const sha1 = (
          entry.sha1 ?? cert.fingerprint.replace(/:/g, "")
        ).toUpperCase()
        const commonName =
          extractCnFromDistinguishedName(cert.subject) ??
          labelMap.get(sha256) ??
          (sha256.slice(0, 12) || "未命名证书")
        const label = labelMap.get(sha256) ?? commonName
        const validFrom = toIsoOrNull(cert.validFrom)
        const validTo = toIsoOrNull(cert.validTo)
        const { daysRemaining, expiryStatus } = computeExpiryStatus(
          validTo,
          nowMs
        )
        const identity = identityMap.get(sha1)
        const userTrust = summarizeTrustEntry(
          findMatchingTrustEntry(userTrustEntries, label, commonName)
        )
        const adminTrust = summarizeTrustEntry(
          findMatchingTrustEntry(adminTrustEntries, label, commonName)
        )

        items.push({
          id: `${scope}:${sha256}`,
          keychain: scope,
          keychainLabel: CERTIFICATE_KEYCHAIN_LABELS[scope],
          keychainPath: kcPath,
          writable: isWritableKeychain(scope),
          label,
          commonName,
          subject: cert.subject || "",
          issuer: cert.issuer || "",
          issuerCommonName: extractCnFromDistinguishedName(cert.issuer),
          serialNumber: cert.serialNumber || "",
          sha256,
          sha1,
          fingerprint256: cert.fingerprint256 || sha256,
          subjectAltNames: parseSubjectAltNames(cert.subjectAltName),
          validFrom,
          validTo,
          daysRemaining,
          expiryStatus,
          isCa: cert.ca,
          isSelfSigned: cert.checkIssued(cert),
          keyUsage: [...(cert.keyUsage ?? [])],
          hasPrivateKey: Boolean(identity),
          identityIssues: identity?.issues ?? [],
          userTrust,
          adminTrust,
          pem: entry.pem,
        })
      } catch {
        // 单张异常编码证书跳过，不阻塞整份钥匙串展示
      }
    }

    return { loaded: true, items }
  }

  const findSingleCertificate = async (
    scope: CertificateKeychain,
    sha256: string
  ): Promise<MachineCertificate> => {
    assertMacOs(cli)
    if (!isValidSha256(sha256)) {
      throw new PublicOperationError(400, "证书 SHA-256 指纹格式无效")
    }
    const kcPath = resolveKeychainPath(scope, cli.homeDir)
    if (!cli.exists(kcPath)) {
      throw new PublicOperationError(404, "目标钥匙串文件不存在")
    }

    const [pemDumpRes, attrDumpRes, userTrustRes, adminTrustRes, basicIdRes] =
      await Promise.all([
        cli.exec(SECURITY_BIN, ["find-certificate", "-a", "-Z", "-p", kcPath]),
        cli.exec(SECURITY_BIN, ["find-certificate", "-a", "-Z", kcPath]),
        cli.exec(SECURITY_BIN, ["dump-trust-settings"]),
        cli.exec(SECURITY_BIN, ["dump-trust-settings", "-d"]),
        cli.exec(SECURITY_BIN, ["find-identity"]),
      ])

    const targetSha = sha256.toUpperCase()
    const pemEntry = parseSecurityPemDump(pemDumpRes.stdout).find((item) => {
      if (item.sha256?.toUpperCase() === targetSha) return true
      try {
        const parsed = new X509Certificate(item.pem)
        return (
          parsed.fingerprint256.replace(/:/g, "").toUpperCase() === targetSha
        )
      } catch {
        return false
      }
    })
    if (!pemEntry) {
      throw new PublicOperationError(404, "在指定钥匙串中找不到该证书")
    }

    const labelMap = parseSecurityAttrLabels(attrDumpRes.stdout)
    const userTrustEntries =
      userTrustRes.exitCode === 0
        ? parseDumpTrustSettings(userTrustRes.stdout)
        : []
    const adminTrustEntries =
      adminTrustRes.exitCode === 0
        ? parseDumpTrustSettings(adminTrustRes.stdout)
        : []
    const identityMap = parseFindIdentityOutput(basicIdRes.stdout)

    const cert = new X509Certificate(pemEntry.pem)
    const normalizedSha256 = (
      pemEntry.sha256 ?? cert.fingerprint256.replace(/:/g, "")
    ).toUpperCase()
    const normalizedSha1 = (
      pemEntry.sha1 ?? cert.fingerprint.replace(/:/g, "")
    ).toUpperCase()
    const commonName =
      extractCnFromDistinguishedName(cert.subject) ??
      labelMap.get(normalizedSha256) ??
      normalizedSha256.slice(0, 12)
    const label = labelMap.get(normalizedSha256) ?? commonName
    const validFrom = toIsoOrNull(cert.validFrom)
    const validTo = toIsoOrNull(cert.validTo)
    const { daysRemaining, expiryStatus } = computeExpiryStatus(validTo)
    const identity = identityMap.get(normalizedSha1)

    return {
      id: `${scope}:${normalizedSha256}`,
      keychain: scope,
      keychainLabel: CERTIFICATE_KEYCHAIN_LABELS[scope],
      keychainPath: kcPath,
      writable: isWritableKeychain(scope),
      label,
      commonName,
      subject: cert.subject || "",
      issuer: cert.issuer || "",
      issuerCommonName: extractCnFromDistinguishedName(cert.issuer),
      serialNumber: cert.serialNumber || "",
      sha256: normalizedSha256,
      sha1: normalizedSha1,
      fingerprint256: cert.fingerprint256 || normalizedSha256,
      subjectAltNames: parseSubjectAltNames(cert.subjectAltName),
      validFrom,
      validTo,
      daysRemaining,
      expiryStatus,
      isCa: cert.ca,
      isSelfSigned: cert.checkIssued(cert),
      keyUsage: [...(cert.keyUsage ?? [])],
      hasPrivateKey: Boolean(identity),
      identityIssues: identity?.issues ?? [],
      userTrust: summarizeTrustEntry(
        findMatchingTrustEntry(userTrustEntries, label, commonName)
      ),
      adminTrust: summarizeTrustEntry(
        findMatchingTrustEntry(adminTrustEntries, label, commonName)
      ),
      pem: pemEntry.pem,
    }
  }

  const listCertificates = async (
    includeSystemRoots: boolean
  ): Promise<CertificatesListResponse> => {
    const readAt = Math.floor(Date.now() / 1000)
    if (cli.platform !== "darwin") {
      return {
        supported: false,
        unsupportedReason: "本机证书管理仅支持 macOS（读取系统钥匙串）",
        readAt,
        includeSystemRoots,
        keychains: [],
        summary: {
          total: 0,
          loginCount: 0,
          systemCount: 0,
          systemRootsCount: 0,
          expiredCount: 0,
          expiringSoonCount: 0,
          withPrivateKeyCount: 0,
          trustedCount: 0,
        },
        certificates: [],
      }
    }

    const [userTrustRes, adminTrustRes, basicIdRes, codesignIdRes] =
      await Promise.all([
        cli.exec(SECURITY_BIN, ["dump-trust-settings"]),
        cli.exec(SECURITY_BIN, ["dump-trust-settings", "-d"]),
        cli.exec(SECURITY_BIN, ["find-identity"]),
        cli.exec(SECURITY_BIN, ["find-identity", "-p", "codesigning"]),
      ])

    const userTrustEntries =
      userTrustRes.exitCode === 0
        ? parseDumpTrustSettings(userTrustRes.stdout)
        : []
    const adminTrustEntries =
      adminTrustRes.exitCode === 0
        ? parseDumpTrustSettings(adminTrustRes.stdout)
        : []

    const identityMap = parseFindIdentityOutput(basicIdRes.stdout)
    for (const [sha1, csEntry] of parseFindIdentityOutput(
      codesignIdRes.stdout
    )) {
      const existing = identityMap.get(sha1)
      if (!existing) {
        identityMap.set(sha1, csEntry)
      } else {
        for (const issue of csEntry.issues) {
          if (!existing.issues.includes(issue)) existing.issues.push(issue)
        }
      }
    }

    const scopes: CertificateKeychain[] = includeSystemRoots
      ? ["login", "system", "system-roots"]
      : ["login", "system"]

    const reads = await Promise.all(
      scopes.map(async (scope) => {
        const result = await readKeychainEntries(
          scope,
          userTrustEntries,
          adminTrustEntries,
          identityMap
        )
        return { scope, ...result }
      })
    )

    const certificates = reads
      .flatMap((entry) => entry.items)
      .sort((a, b) => {
        const scopeRank = (s: CertificateKeychain) =>
          s === "login" ? 0 : s === "system" ? 1 : 2
        const sr = scopeRank(a.keychain) - scopeRank(b.keychain)
        if (sr !== 0) return sr
        const expiryRank = (e: MachineCertificate["expiryStatus"]) =>
          e === "expired" ? 0 : e === "expiring_soon" ? 1 : 2
        const er = expiryRank(a.expiryStatus) - expiryRank(b.expiryStatus)
        if (er !== 0) return er
        if (a.hasPrivateKey !== b.hasPrivateKey) return a.hasPrivateKey ? -1 : 1
        return a.commonName.localeCompare(b.commonName, "zh-CN")
      })

    const keychains = reads.map((entry) => ({
      scope: entry.scope,
      label: CERTIFICATE_KEYCHAIN_LABELS[entry.scope],
      path: resolveKeychainPath(entry.scope, cli.homeDir),
      writable: isWritableKeychain(entry.scope),
      count: entry.items.length,
      loaded: entry.loaded,
    }))

    const countByScope = (scope: CertificateKeychain) =>
      reads.find((r) => r.scope === scope)?.items.length ?? 0

    const nonRootCerts = certificates.filter(
      (c) => c.keychain !== "system-roots"
    )

    return {
      supported: true,
      unsupportedReason: null,
      readAt,
      includeSystemRoots,
      keychains,
      summary: {
        total: certificates.length,
        loginCount: countByScope("login"),
        systemCount: countByScope("system"),
        systemRootsCount: countByScope("system-roots"),
        expiredCount: certificates.filter((c) => c.expiryStatus === "expired")
          .length,
        expiringSoonCount: certificates.filter(
          (c) => c.expiryStatus === "expiring_soon"
        ).length,
        withPrivateKeyCount: certificates.filter((c) => c.hasPrivateKey).length,
        trustedCount: nonRootCerts.filter(
          (c) =>
            c.userTrust.summary === "always_trust" ||
            c.userTrust.summary === "custom" ||
            c.adminTrust.summary === "always_trust" ||
            c.adminTrust.summary === "custom"
        ).length,
      },
      certificates,
    }
  }

  const verifyCertificate = async (
    input: VerifyCertificateBody
  ): Promise<VerifyCertificateResponse> => {
    const cert = await findSingleCertificate(input.keychain, input.sha256)
    const hostName = input.hostName?.trim() || null
    if (hostName && /[\r\n\0]/.test(hostName)) {
      throw new PublicOperationError(400, "主机名不能包含控制字符")
    }

    return withTempDir("hostdeck-cert-verify-", async (dir) => {
      const certFile = path.join(dir, "cert.pem")
      await writeFile(certFile, cert.pem, "utf8")
      const args = [
        "verify-cert",
        "-c",
        certFile,
        ...(cert.isCa ? ["-l"] : []),
        "-p",
        input.policy,
        ...(hostName ? ["-n", hostName] : []),
        "-v",
      ]
      const res = await cli.exec(SECURITY_BIN, args, { timeoutMs: 15_000 })
      const output = [res.stdout, res.stderr]
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n")
      const displayArgs = [
        "verify-cert",
        "-c",
        "<cert.crt>",
        ...(cert.isCa ? ["-l"] : []),
        "-p",
        input.policy,
        ...(hostName ? ["-n", hostName] : []),
        "-v",
      ]

      return {
        valid: res.exitCode === 0,
        exitCode: res.exitCode,
        policy: input.policy,
        hostName,
        output: output || (res.exitCode === 0 ? "验证通过" : "验证未通过"),
        manualCommand: formatCommandLine(SECURITY_BIN, displayArgs),
      }
    })
  }

  const importIntoKeychain = async (input: {
    targetKeychain: "login" | "system"
    filePath: string
    argsForSecurity: string[]
    manualArgsDisplay: string[]
    actionLabel: string
  }): Promise<void> => {
    if (input.targetKeychain === "system") {
      const cmd = formatCommandLine(SECURITY_BIN, input.argsForSecurity)
      const manual = `sudo ${formatCommandLine(SECURITY_BIN, input.manualArgsDisplay)}`
      const res = await runPrivilegedShell(cli, cmd)
      if (res.exitCode !== 0) {
        const detail = `${res.stderr}\n${res.stdout}`
        if (/already exists|CSSMERR_DL_INVALID/i.test(detail)) {
          throw new PublicOperationError(409, "该证书已存在于系统钥匙串中")
        }
        throw new PublicOperationError(
          403,
          explainSecurityError(res, input.actionLabel, manual)
        )
      }
      return
    }

    const res = await cli.exec(SECURITY_BIN, input.argsForSecurity, {
      timeoutMs: 30_000,
    })
    if (res.exitCode !== 0) {
      const detail = `${res.stderr}\n${res.stdout}`
      if (/already exists/i.test(detail)) {
        throw new PublicOperationError(409, "该证书已存在于登录钥匙串中")
      }
      if (/wrong password|MAC verify error|Passphrase/i.test(detail)) {
        throw new PublicOperationError(400, "证书包密码错误或格式无效")
      }
      throw new PublicOperationError(
        500,
        explainSecurityError(
          res,
          input.actionLabel,
          formatCommandLine(SECURITY_BIN, input.manualArgsDisplay)
        )
      )
    }
  }

  const importCertificate = async (
    input: ImportCertificateBody
  ): Promise<ImportCertificateResponse> => {
    assertMacOs(cli)
    const targetPath = resolveKeychainPath(input.targetKeychain, cli.homeDir)
    if (!cli.exists(targetPath)) {
      throw new PublicOperationError(404, "目标钥匙串文件不存在")
    }
    if (/[\0]/.test(input.passphrase)) {
      throw new PublicOperationError(400, "密码不能包含空字符")
    }

    const rawBuffer = input.contentBase64?.trim()
      ? Buffer.from(input.contentBase64.trim(), "base64")
      : Buffer.from(input.pemText ?? "", "utf8")

    if (rawBuffer.length === 0) {
      throw new PublicOperationError(400, "证书内容为空")
    }
    if (rawBuffer.length > MAX_IMPORT_BYTES) {
      throw new PublicOperationError(400, "证书文件不能超过 2 MB")
    }

    const textSample = rawBuffer.toString("utf8")
    const pemCerts = splitPemCertificates(textSample)
    const detectedFormat =
      input.format !== "auto"
        ? input.format
        : pemCerts.length > 0
          ? "pem"
          : (() => {
              try {
                new X509Certificate(rawBuffer)
                return "der"
              } catch {
                return "p12"
              }
            })()

    return withTempDir("hostdeck-cert-import-", async (dir) => {
      let normalizedPemForTrust: { pem: string; isCa: boolean } | null = null
      const sha256List: string[] = []

      if (detectedFormat === "pem" || detectedFormat === "der") {
        const blocks =
          detectedFormat === "pem"
            ? pemCerts
            : [new X509Certificate(rawBuffer).toString()]
        if (blocks.length === 0) {
          throw new PublicOperationError(400, "未在内容中找到有效的 X.509 证书")
        }

        const parsedFirst = new X509Certificate(blocks[0] ?? "")
        normalizedPemForTrust = {
          pem: blocks[0] ?? "",
          isCa: parsedFirst.ca,
        }
        for (const block of blocks) {
          const parsed = new X509Certificate(block)
          sha256List.push(parsed.fingerprint256.replace(/:/g, "").toUpperCase())
        }

        const certFile = path.join(dir, "import.pem")
        await writeFile(certFile, `${blocks.join("\n")}\n`, "utf8")

        const args = ["add-certificates", "-k", targetPath, certFile]
        const manualArgs = ["add-certificates", "-k", targetPath, "<cert.crt>"]
        await importIntoKeychain({
          targetKeychain: input.targetKeychain,
          filePath: certFile,
          argsForSecurity: args,
          manualArgsDisplay: manualArgs,
          actionLabel: `导入证书到${CERTIFICATE_KEYCHAIN_LABELS[input.targetKeychain]}`,
        })
      } else {
        const p12File = path.join(dir, "bundle.p12")
        const passFile = path.join(dir, "pass.txt")
        await writeFile(p12File, rawBuffer)
        await writeFile(passFile, input.passphrase, { mode: 0o600 })

        const inspectRes = await cli.exec(OPENSSL_BIN, [
          "pkcs12",
          "-in",
          p12File,
          "-nokeys",
          "-passin",
          `file:${passFile}`,
        ])
        if (inspectRes.exitCode !== 0) {
          throw new PublicOperationError(
            400,
            "PKCS#12 证书包密码错误或无法解析（若为传统加密算法请确认可用）"
          )
        }
        const blocks = splitPemCertificates(inspectRes.stdout)
        for (const block of blocks) {
          const parsed = new X509Certificate(block)
          sha256List.push(parsed.fingerprint256.replace(/:/g, "").toUpperCase())
        }
        if (blocks[0]) {
          const parsed = new X509Certificate(blocks[0])
          normalizedPemForTrust = { pem: blocks[0], isCa: parsed.ca }
        }

        const args = [
          "import",
          p12File,
          "-k",
          targetPath,
          "-f",
          "pkcs12",
          "-P",
          input.passphrase,
          "-T",
          "/usr/bin/codesign",
          "-T",
          SECURITY_BIN,
          "-A",
        ]
        const manualArgs = [
          "import",
          "<bundle.p12>",
          "-k",
          targetPath,
          "-f",
          "pkcs12",
          "-P",
          "<passphrase>",
          "-A",
        ]
        await importIntoKeychain({
          targetKeychain: input.targetKeychain,
          filePath: p12File,
          argsForSecurity: args,
          manualArgsDisplay: manualArgs,
          actionLabel: `导入 PKCS#12 证书包到${CERTIFICATE_KEYCHAIN_LABELS[input.targetKeychain]}`,
        })
      }

      let trustApplied = false
      let trustError: string | null = null
      let manualTrustCommand: string | null = null

      if (input.trustAction !== "none" && normalizedPemForTrust) {
        const trustCertFile = path.join(dir, "trust.pem")
        await writeFile(trustCertFile, normalizedPemForTrust.pem, "utf8")
        const trustRes = await applyTrustWithFile(cli, {
          action: input.trustAction,
          domain: input.trustDomain,
          isCa: normalizedPemForTrust.isCa,
          certFile: trustCertFile,
        })
        trustApplied = trustRes.ok
        trustError = trustRes.error
        manualTrustCommand = trustRes.manualCommand
      }

      const importedCount = Math.max(sha256List.length, 1)
      const msg =
        input.trustAction === "none"
          ? `已导入 ${importedCount} 张证书到${CERTIFICATE_KEYCHAIN_LABELS[input.targetKeychain]}`
          : trustApplied
            ? `已导入 ${importedCount} 张证书并设置信任`
            : `证书已导入${CERTIFICATE_KEYCHAIN_LABELS[input.targetKeychain]}，但信任设置未完成`

      return {
        message: msg,
        importedCount,
        targetKeychain: input.targetKeychain,
        sha256List,
        trustApplied,
        trustError,
        manualTrustCommand,
      }
    })
  }

  const generateCertificate = async (
    input: GenerateCertificateBody
  ): Promise<GenerateCertificateResponse> => {
    assertMacOs(cli)
    const commonName = input.commonName.trim()
    if (/[\r\n\0/\\="]/.test(commonName)) {
      throw new PublicOperationError(
        400,
        "证书通用名不能包含换行、斜杠、等号或引号"
      )
    }

    const targetPath = resolveKeychainPath(input.targetKeychain, cli.homeDir)
    if (!cli.exists(targetPath)) {
      throw new PublicOperationError(404, "目标钥匙串文件不存在")
    }

    const dnsList: string[] = []
    const ipList: string[] = []

    if (input.purpose === "https") {
      for (const raw of input.dnsNames) {
        const trimmed = raw.trim()
        if (!trimmed) continue
        if (/[\s\r\n\0,=]/.test(trimmed)) {
          throw new PublicOperationError(400, `无效域名 SAN：${trimmed}`)
        }
        dnsList.push(trimmed)
      }
      for (const raw of input.ipAddresses) {
        const trimmed = raw.trim()
        if (!trimmed) continue
        if (isIP(trimmed) === 0) {
          throw new PublicOperationError(400, `无效 IP 地址 SAN：${trimmed}`)
        }
        ipList.push(trimmed)
      }
      if (dnsList.length === 0 && ipList.length === 0) {
        if (isIP(commonName) !== 0) {
          ipList.push(commonName)
        } else {
          dnsList.push(commonName)
        }
      }
    }

    const altEntries = [
      ...dnsList.map((d, idx) => `DNS.${idx + 1} = ${d}`),
      ...ipList.map((ip, idx) => `IP.${idx + 1} = ${ip}`),
    ]

    const cnfLines = [
      "[req]",
      "prompt = no",
      "distinguished_name = dn",
      "x509_extensions = v3_ext",
      "",
      "[dn]",
      `CN = ${commonName}`,
      "",
      "[v3_ext]",
      "subjectKeyIdentifier = hash",
      "basicConstraints = critical, CA:FALSE",
      ...(input.purpose === "codesign"
        ? [
            "keyUsage = critical, digitalSignature",
            "extendedKeyUsage = codeSigning",
          ]
        : [
            "keyUsage = critical, digitalSignature, keyEncipherment",
            "extendedKeyUsage = serverAuth",
            "subjectAltName = @alt_names",
            "",
            "[alt_names]",
            ...altEntries,
          ]),
      "",
    ]

    return withTempDir("hostdeck-cert-gen-", async (dir) => {
      const cnfFile = path.join(dir, "openssl.cnf")
      const keyFile = path.join(dir, "key.pem")
      const certFile = path.join(dir, "cert.pem")
      const p12File = path.join(dir, "cert.p12")
      const passFile = path.join(dir, "pass.txt")
      const ephemeralPass = "hostdeck-ephemeral"

      await writeFile(cnfFile, cnfLines.join("\n"), "utf8")
      await writeFile(passFile, ephemeralPass, { mode: 0o600 })

      const genRes = await cli.exec(OPENSSL_BIN, [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyFile,
        "-out",
        certFile,
        "-days",
        String(input.validityDays),
        "-config",
        cnfFile,
      ])
      if (genRes.exitCode !== 0) {
        throw new PublicOperationError(
          500,
          `生成自签证书失败：${genRes.stderr.trim() || "openssl 异常"}`
        )
      }

      const p12Res = await cli.exec(OPENSSL_BIN, [
        "pkcs12",
        "-export",
        "-out",
        p12File,
        "-inkey",
        keyFile,
        "-in",
        certFile,
        "-name",
        commonName,
        "-passout",
        `file:${passFile}`,
      ])
      if (p12Res.exitCode !== 0) {
        throw new PublicOperationError(
          500,
          `打包 PKCS#12 失败：${p12Res.stderr.trim() || "openssl 异常"}`
        )
      }

      const certPem = await readFile(certFile, "utf8")
      const parsed = new X509Certificate(certPem)
      const sha256 = parsed.fingerprint256.replace(/:/g, "").toUpperCase()

      const args = [
        "import",
        p12File,
        "-k",
        targetPath,
        "-f",
        "pkcs12",
        "-P",
        ephemeralPass,
        "-T",
        "/usr/bin/codesign",
        "-T",
        SECURITY_BIN,
        "-A",
      ]
      const manualArgs = [
        "import",
        "<cert.p12>",
        "-k",
        targetPath,
        "-f",
        "pkcs12",
        "-A",
      ]

      await importIntoKeychain({
        targetKeychain: input.targetKeychain,
        filePath: p12File,
        argsForSecurity: args,
        manualArgsDisplay: manualArgs,
        actionLabel: `导入新生成证书到${CERTIFICATE_KEYCHAIN_LABELS[input.targetKeychain]}`,
      })

      let trustApplied = false
      let trustError: string | null = null
      let manualTrustCommand: string | null = null

      if (input.trustAction !== "none") {
        const trustRes = await applyTrustWithFile(cli, {
          action: input.trustAction,
          domain: input.trustDomain,
          isCa: false,
          certFile,
        })
        trustApplied = trustRes.ok
        trustError = trustRes.error
        manualTrustCommand = trustRes.manualCommand
      }

      const message =
        input.trustAction === "none"
          ? `已生成并导入「${commonName}」到${CERTIFICATE_KEYCHAIN_LABELS[input.targetKeychain]}`
          : trustApplied
            ? `已生成「${commonName}」、导入钥匙串并完成信任设置`
            : `已生成并导入「${commonName}」，但信任设置未完成`

      return {
        message,
        commonName,
        sha256,
        targetKeychain: input.targetKeychain,
        trustApplied,
        trustError,
        manualTrustCommand,
      }
    })
  }

  const updateCertificateTrust = async (
    input: UpdateCertificateTrustBody
  ): Promise<{ message: string }> => {
    const cert = await findSingleCertificate(input.keychain, input.sha256)
    return withTempDir("hostdeck-cert-trust-", async (dir) => {
      const certFile = path.join(dir, "cert.pem")
      await writeFile(certFile, cert.pem, "utf8")
      const res = await applyTrustWithFile(cli, {
        action: input.action,
        domain: input.domain,
        isCa: cert.isCa,
        certFile,
      })
      if (!res.ok) {
        throw new PublicOperationError(
          403,
          res.error ?? "修改证书信任设置未完成"
        )
      }
      const actionNames: Record<CertificateTrustAction, string> = {
        trust_all: "设为始终信任（全部策略）",
        trust_ssl: "设为始终信任（SSL/TLS）",
        trust_codesign: "设为始终信任（代码签名）",
        deny: "设为永不信任",
        reset: "清除自定义信任设置",
      }
      const domainLabel =
        input.domain === "admin" ? "系统信任域" : "当前用户信任域"
      return {
        message: `已将「${cert.commonName}」在${domainLabel}${actionNames[input.action]}`,
      }
    })
  }

  const deleteCertificate = async (
    input: DeleteCertificateBody
  ): Promise<{ message: string }> => {
    assertMacOs(cli)
    if (input.keychain === "system-roots") {
      throw new PublicOperationError(
        403,
        "系统自带根证书受 macOS SIP 保护，无法删除"
      )
    }

    const cert = await findSingleCertificate(input.keychain, input.sha256)
    const kcPath = resolveKeychainPath(input.keychain, cli.homeDir)
    const args = [
      "delete-certificate",
      ...(input.alsoRemoveTrust ? ["-t"] : []),
      "-Z",
      cert.sha256,
      kcPath,
    ]
    const cmd = formatCommandLine(SECURITY_BIN, args)

    if (input.keychain === "system") {
      const res = await runPrivilegedShell(cli, cmd)
      if (res.exitCode !== 0) {
        throw new PublicOperationError(
          403,
          explainSecurityError(res, "从系统钥匙串删除证书", `sudo ${cmd}`)
        )
      }
    } else {
      const res = await cli.exec(SECURITY_BIN, args, { timeoutMs: 20_000 })
      if (res.exitCode !== 0) {
        throw new PublicOperationError(
          500,
          explainSecurityError(res, "从登录钥匙串删除证书", cmd)
        )
      }
    }

    return {
      message: `已从${CERTIFICATE_KEYCHAIN_LABELS[input.keychain]}删除「${cert.commonName}」`,
    }
  }

  const exportCertificate = async (
    scope: CertificateKeychain,
    sha256: string
  ): Promise<{ pem: string; filename: string }> => {
    const cert = await findSingleCertificate(scope, sha256)
    return {
      pem: cert.pem,
      filename: sanitizeDownloadFilename(cert.commonName),
    }
  }

  return {
    listCertificates,
    verifyCertificate,
    importCertificate,
    generateCertificate,
    updateCertificateTrust,
    deleteCertificate,
    exportCertificate,
  }
}
