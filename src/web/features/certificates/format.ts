import type {
  CertificateTrustDomain,
  MachineCertificate,
} from "@shared/api-contract"
import type {
  CertificateGeneratePurpose,
  CertificateKeychain,
  CertificateTrustAction,
  CertificateVerifyPolicy,
} from "@shared/certificates"

export const KEYCHAIN_FILTER_LABELS: Record<CertificateKeychain, string> = {
  login: "登录钥匙串",
  system: "系统钥匙串",
  "system-roots": "系统自带根证书",
}

export const VERIFY_POLICY_LABELS: Record<CertificateVerifyPolicy, string> = {
  basic: "通用（Basic X.509）",
  ssl: "HTTPS / SSL",
  codeSign: "代码签名（Code Signing）",
}

export const TRUST_ACTION_LABELS: Record<CertificateTrustAction, string> = {
  trust_all: "始终信任（全部策略）",
  trust_ssl: "始终信任 SSL",
  trust_codesign: "始终信任代码签名",
  deny: "永不信任",
  reset: "清除自定义信任",
}

export const GENERATE_PURPOSE_LABELS: Record<
  CertificateGeneratePurpose,
  string
> = {
  https: "本地 HTTPS 服务器证书",
  codesign: "本地代码签名证书",
}

export const formatCertDate = (iso: string | null): string => {
  if (!iso) return "—"
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return iso
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export const formatExpiryText = (cert: MachineCertificate): string => {
  if (cert.expiryStatus === "expired") {
    return cert.daysRemaining !== null
      ? `已过期 ${Math.abs(cert.daysRemaining)} 天`
      : "已过期"
  }
  if (cert.expiryStatus === "expiring_soon") {
    return cert.daysRemaining !== null
      ? `${cert.daysRemaining} 天后过期`
      : "即将过期"
  }
  if (cert.expiryStatus === "valid") {
    return cert.daysRemaining !== null
      ? `剩余 ${cert.daysRemaining} 天`
      : "有效"
  }
  return "有效期未知"
}

export const describeTrustDomain = (
  domain: CertificateTrustDomain,
  scope: CertificateKeychain
): string => {
  switch (domain.summary) {
    case "always_trust":
      return "始终信任"
    case "deny":
      return "永不信任"
    case "custom": {
      const policies = domain.policies
        .map((p) => p.policy ?? "默认策略")
        .join("、")
      return policies ? `自定义（${policies}）` : "自定义策略"
    }
    case "none":
      return scope === "system-roots" ? "系统内置信任" : "跟随系统默认"
  }
}

export const hasExplicitTrust = (cert: MachineCertificate): boolean =>
  cert.userTrust.summary === "always_trust" ||
  cert.userTrust.summary === "custom" ||
  cert.adminTrust.summary === "always_trust" ||
  cert.adminTrust.summary === "custom"

export const hasTrustWarning = (cert: MachineCertificate): boolean =>
  cert.expiryStatus === "expired" ||
  cert.identityIssues.length > 0 ||
  cert.userTrust.summary === "deny" ||
  cert.adminTrust.summary === "deny"
