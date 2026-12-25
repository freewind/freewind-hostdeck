import { z } from "@hono/zod-openapi"

export const HackintoshCheckStatusSchema = z.enum([
  "pass",
  "warn",
  "fail",
  "info",
])

export const HackintoshCheckItemSchema = z.object({
  id: z.string(),
  category: z.string(),
  label: z.string(),
  status: HackintoshCheckStatusSchema,
  value: z.string(),
  detail: z.string().nullable(),
})

export const HackintoshKextItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  version: z.string(),
  index: z.number().int(),
  refs: z.number().int(),
  sizeBytes: z.number().int(),
  isAppleCompat: z.boolean(),
})

export const HackintoshCrashReportSchema = z.object({
  name: z.string(),
  kind: z.enum(["panic", "shutdown_stall", "bluetoothd", "configd", "other"]),
  modifiedAt: z.string(),
})

export const HackintoshOverviewSchema = z.object({
  sampledAt: z.number(),
  isMacOS: z.boolean(),
  isOpenCore: z.boolean(),
  overall: HackintoshCheckStatusSchema,
  summary: z.object({
    pass: z.number().int(),
    warn: z.number().int(),
    fail: z.number().int(),
    info: z.number().int(),
  }),
  boot: z.object({
    osVersion: z.string().nullable(),
    buildVersion: z.string().nullable(),
    kernelVersion: z.string().nullable(),
    uptimeSeconds: z.number().int().nullable(),
    openCoreVersion: z.string().nullable(),
    bootPath: z.string().nullable(),
    bootSource: z.enum(["internal-nvme", "external-usb", "unknown"]),
    bootEspUuid: z.string().nullable(),
    bootArgs: z.string().nullable(),
    sipEnabled: z.boolean().nullable(),
    sipRaw: z.string().nullable(),
    csrActiveConfig: z.string().nullable(),
  }),
  virtualization: z.object({
    hvSupport: z.boolean(),
    amdVirtLoaded: z.boolean(),
    amdVirtVersion: z.string().nullable(),
    svmToolInstalled: z.boolean(),
    svmSummary: z.string().nullable(),
    svmFeatures: z.array(z.string()),
  }),
  wifi: z.object({
    interfaceName: z.string().nullable(),
    cardType: z.string().nullable(),
    firmware: z.string().nullable(),
    status: z.string().nullable(),
    phyMode: z.string().nullable(),
    channel: z.string().nullable(),
    transmitRate: z.string().nullable(),
    signalNoise: z.string().nullable(),
  }),
  bluetooth: z.object({
    state: z.string().nullable(),
    chipset: z.string().nullable(),
    firmware: z.string().nullable(),
    transport: z.string().nullable(),
    address: z.string().nullable(),
    builtIn: z.boolean().nullable(),
    externalDongleFailed: z.string().nullable(),
    internalControllerInfo: z.string().nullable(),
  }),
  audio: z.object({
    defaultOutput: z.string().nullable(),
    defaultInput: z.string().nullable(),
    hasBuiltInOutput: z.boolean(),
    hasHdmiOutput: z.boolean(),
    devices: z.array(
      z.object({
        name: z.string(),
        transport: z.string().nullable(),
        isDefaultOutput: z.boolean(),
        isDefaultInput: z.boolean(),
      })
    ),
  }),
  security: z.object({
    safariVersion: z.string().nullable(),
    safariBuild: z.string().nullable(),
    hostsUpdateBlockCount: z.number().int(),
    hostsBlockedDomains: z.array(z.string()),
  }),
  checks: z.array(HackintoshCheckItemSchema),
  kexts: z.array(HackintoshKextItemSchema),
  recentReports: z.array(HackintoshCrashReportSchema),
})

export type HackintoshCheckStatus = z.infer<typeof HackintoshCheckStatusSchema>
export type HackintoshCheckItem = z.infer<typeof HackintoshCheckItemSchema>
export type HackintoshKextItem = z.infer<typeof HackintoshKextItemSchema>
export type HackintoshCrashReport = z.infer<typeof HackintoshCrashReportSchema>
export type HackintoshOverview = z.infer<typeof HackintoshOverviewSchema>
