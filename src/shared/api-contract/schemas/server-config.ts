import { FEATURE_KEYS } from "@shared/features"
import { z } from "zod"

export const FeatureKeySchema = z.enum(FEATURE_KEYS)

/** 三态开关：null 表示按本机环境自动探测，true/false 表示显式开启或关闭。 */
export const TriStateBooleanSchema = z.boolean().nullable()

export const ServerFlClashConfigSchema = z.object({
  enabled: TriStateBooleanSchema.default(null),
  dataDir: z.string().trim().max(512).default(""),
  controllerUrl: z.string().trim().max(512).default(""),
  secret: z.string().trim().max(512).default(""),
})

export const ServerMihomoTrafficConfigSchema = z.object({
  enabled: TriStateBooleanSchema.default(null),
  serviceUrl: z.string().trim().max(512).default(""),
})

export const ServerFrpConfigSchema = z.object({
  enabled: TriStateBooleanSchema.default(null),
  serviceName: z.string().trim().max(256).default(""),
  binaryPath: z.string().trim().max(512).default(""),
  configPath: z.string().trim().max(512).default(""),
})

export const ServerCaddyConfigSchema = z.object({
  enabled: TriStateBooleanSchema.default(null),
  serviceName: z.string().trim().max(256).default(""),
  binaryPath: z.string().trim().max(512).default(""),
  configFile: z.string().trim().max(512).default(""),
  adminUrl: z.string().trim().max(512).default(""),
})

export const ServerFilesConfigSchema = z.object({
  rootPath: z.string().trim().max(512).default(""),
  defaultPath: z.string().trim().max(512).default(""),
})

export const ServerPiConfigSchema = z.object({
  agentDir: z.string().trim().max(512).default(""),
})

export const ServerConfigSettingsSchema = z.object({
  disabledFeatures: z.array(FeatureKeySchema).default([]),
  flclash: ServerFlClashConfigSchema.default({
    enabled: null,
    dataDir: "",
    controllerUrl: "",
    secret: "",
  }),
  mihomoTraffic: ServerMihomoTrafficConfigSchema.default({
    enabled: null,
    serviceUrl: "",
  }),
  frp: ServerFrpConfigSchema.default({
    enabled: null,
    serviceName: "",
    binaryPath: "",
    configPath: "",
  }),
  caddy: ServerCaddyConfigSchema.default({
    enabled: null,
    serviceName: "",
    binaryPath: "",
    configFile: "",
    adminUrl: "",
  }),
  files: ServerFilesConfigSchema.default({
    rootPath: "",
    defaultPath: "",
  }),
  pi: ServerPiConfigSchema.default({
    agentDir: "",
  }),
})

export const FeatureCapabilitySchema = z.object({
  key: FeatureKeySchema,
  label: z.string(),
  /** 当前 OS 与环境依赖是否支持该功能。 */
  available: z.boolean(),
  /** 综合环境探测与本机配置后，侧边栏是否启用展示该页面。 */
  enabled: z.boolean(),
  /** 不可用或未启用时的简明说明。 */
  reason: z.string().nullable(),
})

export const ServerConfigResponseSchema = z.object({
  platform: z.string(),
  osLabel: z.string(),
  hostname: z.string(),
  homeDir: z.string(),
  features: z.array(FeatureCapabilitySchema),
  config: ServerConfigSettingsSchema,
})

export const UpdateServerConfigBodySchema = ServerConfigSettingsSchema
