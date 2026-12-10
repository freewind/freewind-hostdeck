import {
  CERTIFICATE_GENERATE_PURPOSES,
  CERTIFICATE_KEYCHAINS,
  CERTIFICATE_SHA256_REGEX,
  CERTIFICATE_TRUST_ACTIONS,
  CERTIFICATE_VERIFY_POLICIES,
} from "@shared/certificates"
import { z } from "zod"

export const CertificateKeychainSchema = z.enum(CERTIFICATE_KEYCHAINS)
export const WritableCertificateKeychainSchema = z.enum(["login", "system"])
export const CertificateTrustActionSchema = z.enum(CERTIFICATE_TRUST_ACTIONS)
export const CertificateVerifyPolicySchema = z.enum(CERTIFICATE_VERIFY_POLICIES)
export const CertificateGeneratePurposeSchema = z.enum(
  CERTIFICATE_GENERATE_PURPOSES
)
export const TrustDomainSchema = z.enum(["user", "admin"])

export const CertificateTrustPolicySchema = z.object({
  policy: z.string().nullable(),
  resultType: z.string().nullable(),
  allowedErrors: z.array(z.string()),
})

export const CertificateTrustDomainSchema = z.object({
  configured: z.boolean(),
  summary: z.enum(["always_trust", "deny", "custom", "none"]),
  policies: z.array(CertificateTrustPolicySchema),
})

export const MachineCertificateSchema = z.object({
  id: z.string().min(1),
  keychain: CertificateKeychainSchema,
  keychainLabel: z.string(),
  keychainPath: z.string(),
  writable: z.boolean(),
  label: z.string(),
  commonName: z.string(),
  subject: z.string(),
  issuer: z.string(),
  issuerCommonName: z.string().nullable(),
  serialNumber: z.string(),
  sha256: z.string(),
  sha1: z.string(),
  fingerprint256: z.string(),
  subjectAltNames: z.array(z.string()),
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  daysRemaining: z.number().int().nullable(),
  expiryStatus: z.enum(["valid", "expiring_soon", "expired", "unknown"]),
  isCa: z.boolean(),
  isSelfSigned: z.boolean(),
  keyUsage: z.array(z.string()),
  hasPrivateKey: z.boolean(),
  identityIssues: z.array(z.string()),
  userTrust: CertificateTrustDomainSchema,
  adminTrust: CertificateTrustDomainSchema,
  pem: z.string(),
})

export const KeychainSummaryItemSchema = z.object({
  scope: CertificateKeychainSchema,
  label: z.string(),
  path: z.string(),
  writable: z.boolean(),
  count: z.number().int().min(0),
  loaded: z.boolean(),
})

export const CertificatesSummarySchema = z.object({
  total: z.number().int().min(0),
  loginCount: z.number().int().min(0),
  systemCount: z.number().int().min(0),
  systemRootsCount: z.number().int().min(0),
  expiredCount: z.number().int().min(0),
  expiringSoonCount: z.number().int().min(0),
  withPrivateKeyCount: z.number().int().min(0),
  trustedCount: z.number().int().min(0),
})

export const CertificatesListQuerySchema = z.object({
  includeSystemRoots: z.enum(["true", "false"]).optional(),
})

export const CertificatesListResponseSchema = z.object({
  supported: z.boolean(),
  unsupportedReason: z.string().nullable(),
  readAt: z.number(),
  includeSystemRoots: z.boolean(),
  keychains: z.array(KeychainSummaryItemSchema),
  summary: CertificatesSummarySchema,
  certificates: z.array(MachineCertificateSchema),
})

export const VerifyCertificateBodySchema = z.object({
  keychain: CertificateKeychainSchema,
  sha256: z.string().regex(CERTIFICATE_SHA256_REGEX, "SHA-256 指纹格式无效"),
  policy: CertificateVerifyPolicySchema.default("basic"),
  hostName: z.string().trim().max(253).optional(),
})

export const VerifyCertificateResponseSchema = z.object({
  valid: z.boolean(),
  exitCode: z.number().int(),
  policy: CertificateVerifyPolicySchema,
  hostName: z.string().nullable(),
  output: z.string(),
  manualCommand: z.string(),
})

export const ImportCertificateBodySchema = z
  .object({
    contentBase64: z
      .string()
      .max(3 * 1024 * 1024)
      .optional(),
    pemText: z
      .string()
      .max(1024 * 1024)
      .optional(),
    format: z.enum(["auto", "pem", "der", "p12"]).default("auto"),
    passphrase: z.string().max(512).default(""),
    targetKeychain: WritableCertificateKeychainSchema.default("login"),
    trustAction: z
      .enum(["none", "trust_all", "trust_ssl", "trust_codesign"])
      .default("none"),
    trustDomain: TrustDomainSchema.default("user"),
  })
  .refine(
    (value) =>
      Boolean(value.contentBase64?.trim()) || Boolean(value.pemText?.trim()),
    { message: "请上传证书文件或粘贴 PEM 内容" }
  )

export const ImportCertificateResponseSchema = z.object({
  message: z.string(),
  importedCount: z.number().int().min(0),
  targetKeychain: WritableCertificateKeychainSchema,
  sha256List: z.array(z.string()),
  trustApplied: z.boolean(),
  trustError: z.string().nullable(),
  manualTrustCommand: z.string().nullable(),
})

export const GenerateCertificateBodySchema = z.object({
  commonName: z.string().trim().min(1, "请填写证书通用名（CN）").max(120),
  purpose: CertificateGeneratePurposeSchema.default("https"),
  dnsNames: z.array(z.string().trim().min(1).max(253)).max(32).default([]),
  ipAddresses: z.array(z.string().trim().min(1).max(64)).max(16).default([]),
  validityDays: z.number().int().min(1).max(36500).default(825),
  targetKeychain: WritableCertificateKeychainSchema.default("login"),
  trustAction: z
    .enum(["none", "trust_all", "trust_ssl", "trust_codesign"])
    .default("trust_ssl"),
  trustDomain: TrustDomainSchema.default("user"),
})

export const GenerateCertificateResponseSchema = z.object({
  message: z.string(),
  commonName: z.string(),
  sha256: z.string().nullable(),
  targetKeychain: WritableCertificateKeychainSchema,
  trustApplied: z.boolean(),
  trustError: z.string().nullable(),
  manualTrustCommand: z.string().nullable(),
})

export const UpdateCertificateTrustBodySchema = z.object({
  keychain: CertificateKeychainSchema,
  sha256: z.string().regex(CERTIFICATE_SHA256_REGEX, "SHA-256 指纹格式无效"),
  domain: TrustDomainSchema.default("user"),
  action: CertificateTrustActionSchema,
})

export const DeleteCertificateBodySchema = z.object({
  keychain: CertificateKeychainSchema,
  sha256: z.string().regex(CERTIFICATE_SHA256_REGEX, "SHA-256 指纹格式无效"),
  alsoRemoveTrust: z.boolean().default(true),
})
