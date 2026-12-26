import { z } from "zod"

export const GoogleCredentialSourceSchema = z.enum([
  "keychain",
  "gemini-cli",
  "antigravity-tools",
])

export const GoogleTokenFieldSchema = z.enum([
  "access_token",
  "refresh_token",
  "id_token",
])

export const GoogleTokenDigestSchema = z.object({
  present: z.boolean(),
  preview: z.string(),
  length: z.number().int().nonnegative(),
  sha256Prefix: z.string(),
})

export const GoogleIdTokenClaimsSchema = z.object({
  email: z.string().nullable(),
  emailVerified: z.boolean().nullable(),
  name: z.string().nullable(),
  hd: z.string().nullable(),
  iss: z.string().nullable(),
  aud: z.string().nullable(),
  sub: z.string().nullable(),
  iat: z.number().nullable(),
  exp: z.number().nullable(),
})

export const GoogleKeychainCredentialSchema = z.object({
  available: z.boolean(),
  status: z.enum(["ok", "missing", "locked", "error"]),
  error: z.string().nullable(),
  service: z.string(),
  account: z.string(),
  authMethod: z.string().nullable(),
  email: z.string().nullable(),
  writerId: z.string().nullable(),
  tokenType: z.string().nullable(),
  expiry: z.string().nullable(),
  expiryMs: z.number().nullable(),
  expired: z.boolean().nullable(),
  accessToken: GoogleTokenDigestSchema,
  refreshToken: GoogleTokenDigestSchema,
})

export const GoogleGeminiCliCredentialSchema = z.object({
  available: z.boolean(),
  status: z.enum(["ok", "missing", "error"]),
  error: z.string().nullable(),
  oauthCredsPath: z.string(),
  googleAccountsPath: z.string(),
  activeAccount: z.string().nullable(),
  oldAccounts: z.array(z.string()),
  tokenType: z.string().nullable(),
  scopes: z.array(z.string()),
  expiryDateMs: z.number().nullable(),
  expired: z.boolean().nullable(),
  idTokenClaims: GoogleIdTokenClaimsSchema.nullable(),
  accessToken: GoogleTokenDigestSchema,
  refreshToken: GoogleTokenDigestSchema,
  idToken: GoogleTokenDigestSchema,
})

export const GoogleQuotaBucketSchema = z.object({
  bucketId: z.string(),
  window: z.string(),
  remainingFraction: z.number(),
  resetTime: z.string().nullable(),
  observedAt: z.number().nullable(),
  displayName: z.string().nullable(),
  description: z.string().nullable(),
})

export const GoogleQuotaGroupSchema = z.object({
  displayName: z.string(),
  description: z.string().nullable(),
  buckets: z.array(GoogleQuotaBucketSchema),
})

export const GoogleModelQuotaSchema = z.object({
  name: z.string(),
  displayName: z.string().nullable(),
  percentage: z.number().nullable(),
  resetTime: z.string().nullable(),
  maxTokens: z.number().nullable(),
  maxOutputTokens: z.number().nullable(),
  supportsThinking: z.boolean().nullable(),
  supportsImages: z.boolean().nullable(),
  recommended: z.boolean().nullable(),
})

export const GoogleToolAccountSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  priority: z.number().nullable(),
  isCurrent: z.boolean(),
  isClassicCurrent: z.boolean(),
  disabled: z.boolean(),
  proxyDisabled: z.boolean(),
  manualProxyDisabled: z.boolean(),
  validationBlocked: z.boolean(),
  banned: z.boolean(),
  createdAt: z.number().nullable(),
  lastUsed: z.number().nullable(),
  projectId: z.string().nullable(),
  oauthClientKey: z.string().nullable(),
  isGcpTos: z.boolean().nullable(),
  tokenType: z.string().nullable(),
  expiryTimestampMs: z.number().nullable(),
  expired: z.boolean().nullable(),
  matchesKeychain: z.boolean(),
  accessToken: GoogleTokenDigestSchema,
  refreshToken: GoogleTokenDigestSchema,
  idToken: GoogleTokenDigestSchema,
  idTokenClaims: GoogleIdTokenClaimsSchema.nullable(),
  subscriptionTier: z.string().nullable(),
  rawTier: z.string().nullable(),
  isForbidden: z.boolean(),
  forbiddenReason: z.string().nullable(),
  quotaLastUpdated: z.number().nullable(),
  quotaGroups: z.array(GoogleQuotaGroupSchema),
  models: z.array(GoogleModelQuotaSchema),
  modelForwardingRules: z.record(z.string(), z.string()),
  deviceProfile: z.record(z.string(), z.string()).nullable(),
})

export const GoogleToolsPoolSchema = z.object({
  available: z.boolean(),
  status: z.enum(["ok", "missing", "error"]),
  error: z.string().nullable(),
  accountsIndexPath: z.string(),
  currentAccountId: z.string().nullable(),
  currentClassicAccountId: z.string().nullable(),
  currentTargetIde: z.string().nullable(),
  accounts: z.array(GoogleToolAccountSchema),
})

export const GoogleChromeAccountSchema = z.object({
  accountId: z.string(),
  email: z.string(),
  fullName: z.string().nullable(),
  givenName: z.string().nullable(),
  hostedDomain: z.string().nullable(),
  pictureUrl: z.string().nullable(),
  isPrimary: z.boolean(),
  hasTokenService: z.boolean(),
  refreshToken: GoogleTokenDigestSchema,
})

export const GoogleChromeCookieSummarySchema = z.object({
  available: z.boolean(),
  dbPath: z.string(),
  totalGoogleCookies: z.number().int().nonnegative(),
  authCookieNames: z.array(z.string()),
  hasSession: z.boolean(),
  lastAccessMs: z.number().nullable(),
  latestExpiryMs: z.number().nullable(),
  error: z.string().nullable(),
})

export const GoogleChromeProfileSchema = z.object({
  dirName: z.string(),
  displayName: z.string(),
  userName: z.string().nullable(),
  gaiaName: z.string().nullable(),
  gaiaId: z.string().nullable(),
  hostedDomain: z.string().nullable(),
  isLastUsed: z.boolean(),
  isLastActive: z.boolean(),
  activeTimeMs: z.number().nullable(),
  hasLocalAvatar: z.boolean(),
  cookieSummary: GoogleChromeCookieSummarySchema,
  accounts: z.array(GoogleChromeAccountSchema),
})

export const GoogleChromeOverviewSchema = z.object({
  available: z.boolean(),
  status: z.enum(["ok", "missing", "locked", "error"]),
  error: z.string().nullable(),
  userDataDir: z.string(),
  safeStorageReadable: z.boolean(),
  safeStorageError: z.string().nullable(),
  lastUsedProfile: z.string().nullable(),
  lastActiveProfiles: z.array(z.string()),
  uniqueAccountCount: z.number().int().nonnegative(),
  profiles: z.array(GoogleChromeProfileSchema),
})

export const GoogleCredentialsOverviewSchema = z.object({
  checkedAt: z.string(),
  chrome: GoogleChromeOverviewSchema,
  keychain: GoogleKeychainCredentialSchema,
  geminiCli: GoogleGeminiCliCredentialSchema,
  antigravityTools: GoogleToolsPoolSchema,
})

export const GoogleChromeSecretKindSchema = z.enum([
  "refresh_token",
  "cookie_header",
])

export const GoogleChromeSecretBodySchema = z.object({
  profileDir: z.string().trim().min(1).max(128),
  kind: GoogleChromeSecretKindSchema,
  accountId: z.string().trim().min(1).max(128).optional(),
})

export const GoogleChromeSecretResponseSchema = z.object({
  profileDir: z.string(),
  kind: GoogleChromeSecretKindSchema,
  accountId: z.string().nullable(),
  value: z.string(),
  length: z.number().int().nonnegative(),
  sha256Prefix: z.string(),
  cookieCount: z.number().int().nonnegative().nullable(),
})

export const GoogleChromeInspectBodySchema = z.object({
  profileDir: z.string().trim().min(1).max(128),
})

export const GoogleChromeLiveAccountSchema = z.object({
  sessionIndex: z.number().int().nullable(),
  gaiaId: z.string().nullable(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  givenName: z.string().nullable(),
  pictureUrl: z.string().nullable(),
  isDefault: z.boolean(),
  isSignedIn: z.boolean(),
  isAuthValid: z.boolean(),
})

export const GoogleChromeInspectResponseSchema = z.object({
  profileDir: z.string(),
  checkedAt: z.string(),
  ok: z.boolean(),
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  accounts: z.array(GoogleChromeLiveAccountSchema),
})

export const GoogleCredentialTargetBodySchema = z.object({
  source: GoogleCredentialSourceSchema,
  accountId: z.string().trim().min(1).max(128).optional(),
})

export const GoogleCredentialSecretBodySchema =
  GoogleCredentialTargetBodySchema.extend({
    field: GoogleTokenFieldSchema,
  })

export const GoogleCredentialSecretResponseSchema = z.object({
  source: GoogleCredentialSourceSchema,
  accountId: z.string().nullable(),
  field: GoogleTokenFieldSchema,
  value: z.string(),
  length: z.number().int().nonnegative(),
  sha256Prefix: z.string(),
})

export const GoogleRemoteUserInfoSchema = z.object({
  ok: z.boolean(),
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  sub: z.string().nullable(),
  email: z.string().nullable(),
  emailVerified: z.boolean().nullable(),
  name: z.string().nullable(),
  givenName: z.string().nullable(),
  familyName: z.string().nullable(),
  picture: z.string().nullable(),
  hd: z.string().nullable(),
  locale: z.string().nullable(),
})

export const GoogleRemoteTokenInfoSchema = z.object({
  ok: z.boolean(),
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  aud: z.string().nullable(),
  azp: z.string().nullable(),
  sub: z.string().nullable(),
  email: z.string().nullable(),
  emailVerified: z.boolean().nullable(),
  accessType: z.string().nullable(),
  expiresIn: z.number().nullable(),
  exp: z.number().nullable(),
  scopes: z.array(z.string()),
})

export const GoogleCredentialInspectResponseSchema = z.object({
  source: GoogleCredentialSourceSchema,
  accountId: z.string().nullable(),
  checkedAt: z.string(),
  userInfo: GoogleRemoteUserInfoSchema,
  tokenInfo: GoogleRemoteTokenInfoSchema,
})

export const GoogleGmailMessageSchema = z.object({
  id: z.string().nullable(),
  title: z.string(),
  summary: z.string().nullable(),
  authorName: z.string().nullable(),
  authorEmail: z.string().nullable(),
  issued: z.string().nullable(),
})

export const GoogleGmailUnreadSchema = z.object({
  ok: z.boolean(),
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  unreadCount: z.number().int().nonnegative().nullable(),
  feedTitle: z.string().nullable(),
  modified: z.string().nullable(),
  recentMessages: z.array(GoogleGmailMessageSchema),
})

export const GoogleLiveChromeAccountSchema =
  GoogleChromeLiveAccountSchema.extend({
    gmail: GoogleGmailUnreadSchema.nullable(),
  })

export const GoogleLiveChromeProfileSchema = z.object({
  dirName: z.string(),
  displayName: z.string(),
  isLastUsed: z.boolean(),
  isLastActive: z.boolean(),
  hasSession: z.boolean(),
  ok: z.boolean(),
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  accounts: z.array(GoogleLiveChromeAccountSchema),
})

export const GoogleLiveOAuthResultSchema = z.object({
  key: z.string(),
  label: z.string(),
  source: GoogleCredentialSourceSchema,
  accountId: z.string().nullable(),
  localEmail: z.string().nullable(),
  subscriptionTier: z.string().nullable(),
  rawTier: z.string().nullable(),
  quotaSummary: z.array(
    z.object({
      group: z.string(),
      window: z.string(),
      remainingPercent: z.number(),
      resetTime: z.string().nullable(),
    })
  ),
  userInfo: GoogleRemoteUserInfoSchema,
  tokenInfo: GoogleRemoteTokenInfoSchema,
})

export const GoogleStorageBreakdownItemSchema = z.object({
  label: z.string(),
  description: z.string().nullable(),
  usedBytes: z.number().nullable(),
  usedLabel: z.string().nullable(),
  percent: z.number().nullable(),
  url: z.string().nullable(),
  iconUrl: z.string().nullable(),
})

export const GoogleOneStorageDataSchema = z.object({
  planSku: z.string().nullable(),
  planLabel: z.string().nullable(),
  totalBytes: z.number().nullable(),
  totalLabel: z.string().nullable(),
  usedBytes: z.number().nullable(),
  usedLabel: z.string().nullable(),
  freeBytes: z.number().nullable(),
  freeLabel: z.string().nullable(),
  usedPercent: z.number().nullable(),
  summaryText: z.string().nullable(),
  breakdown: z.array(GoogleStorageBreakdownItemSchema),
})

export const GoogleSubscriptionItemSchema = z.object({
  appName: z.string(),
  planName: z.string().nullable(),
  statusText: z.string().nullable(),
  iconUrl: z.string().nullable(),
  manageUrl: z.string().nullable(),
  active: z.boolean(),
})

export const GoogleConnectedAppItemSchema = z.object({
  name: z.string(),
  iconUrl: z.string().nullable(),
})

export const GoogleProfileFieldItemSchema = z.object({
  label: z.string(),
  value: z.string(),
  route: z.string().nullable(),
})

export const GoogleLocationLanguageDataSchema = z.object({
  associatedCountry: z.string().nullable(),
  detectedCountry: z.string().nullable(),
  countrySourceUrl: z.string().nullable(),
  languageSourceUrl: z.string().nullable(),
  languages: z.array(
    z.object({
      name: z.string(),
      code: z.string().nullable(),
      region: z.string().nullable(),
    })
  ),
  errorNote: z.string().nullable(),
})

export const GooglePaymentsCardGroupSchema = z.object({
  title: z.string(),
  items: z.array(z.string()),
})

export const GooglePaymentsDataSchema = z.object({
  paymentMethods: z.array(z.string()),
  playBalance: z.string().nullable(),
  groups: z.array(GooglePaymentsCardGroupSchema),
  manageUrl: z.string().nullable(),
})

export const GoogleLiveItemKeySchema = z.enum([
  "chrome_sessions",
  "personal_info",
  "location",
  "payments",
  "gmail",
  "google_one_storage",
  "subscriptions",
  "connections",
  "oauth",
])

export const GoogleLiveItemBodySchema = z.object({
  email: z.string().trim().min(1).max(320),
  item: GoogleLiveItemKeySchema,
})

export const GoogleLiveItemResponseSchema = z.object({
  email: z.string(),
  item: GoogleLiveItemKeySchema,
  ok: z.boolean(),
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  checkedAt: z.string(),
  durationMs: z.number().int().nonnegative(),
  sourceLabel: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  chromeProfiles: z.array(GoogleLiveChromeProfileSchema).nullable(),
  personalInfo: z.array(GoogleProfileFieldItemSchema).nullable(),
  location: GoogleLocationLanguageDataSchema.nullable(),
  payments: GooglePaymentsDataSchema.nullable(),
  gmail: GoogleGmailUnreadSchema.nullable(),
  storage: GoogleOneStorageDataSchema.nullable(),
  subscriptions: z.array(GoogleSubscriptionItemSchema).nullable(),
  connections: z.array(GoogleConnectedAppItemSchema).nullable(),
  oauthResults: z.array(GoogleLiveOAuthResultSchema).nullable(),
})
