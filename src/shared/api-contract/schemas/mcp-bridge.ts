import { z } from "../openapi"

export const MCP_BRIDGE_BUILTIN_TOOLS = [
  "run_command",
  "read_file",
  "edit_file",
  "list_directory",
  "write_file",
  "DisplayMessage",
] as const

export const McpBridgeBuiltinToolNameSchema = z.enum(MCP_BRIDGE_BUILTIN_TOOLS)

export const McpBridgeToolSwitchesSchema = z.object({
  run_command: z.boolean(),
  read_file: z.boolean(),
  edit_file: z.boolean(),
  list_directory: z.boolean(),
  write_file: z.boolean(),
  DisplayMessage: z.boolean(),
})

export const McpBridgeUpstreamStdioSchema = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  cwd: z.string().optional(),
  disabled: z.boolean().optional(),
})

export const McpBridgeUpstreamHttpSchema = z.object({
  url: z.string().min(1),
  headers: z.record(z.string(), z.string()).optional(),
  disabled: z.boolean().optional(),
})

export const McpBridgeUpstreamConfigSchema = z.union([
  McpBridgeUpstreamStdioSchema,
  McpBridgeUpstreamHttpSchema,
])

export const McpBridgeConfigSchema = z.object({
  enabled: z.boolean(),
  token: z.string(),
  workDir: z.string(),
  skillsDir: z.string(),
  instructionFiles: z.boolean(),
  instructionFilePaths: z.array(z.string()),
  customInstructions: z.string(),
  tools: McpBridgeToolSwitchesSchema,
  mcpServers: z.record(z.string(), McpBridgeUpstreamConfigSchema),
  updatedAt: z.number().int(),
})

export const McpBridgeConfigUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  workDir: z.string().optional(),
  skillsDir: z.string().optional(),
  instructionFiles: z.boolean().optional(),
  instructionFilePaths: z.array(z.string()).optional(),
  customInstructions: z.string().optional(),
  tools: McpBridgeToolSwitchesSchema.partial().optional(),
  mcpServers: z.record(z.string(), McpBridgeUpstreamConfigSchema).optional(),
})

export const McpBridgeUpstreamStatusSchema = z.object({
  name: z.string(),
  transport: z.enum(["stdio", "http"]),
  disabled: z.boolean(),
  connected: z.boolean(),
  toolCount: z.number().int(),
  error: z.string(),
})

export const McpBridgeExposedToolSchema = z.object({
  name: z.string(),
  source: z.enum(["builtin", "upstream"]),
  serverName: z.string().nullable(),
  originalName: z.string(),
  description: z.string(),
})

export const McpBridgeSkillSummarySchema = z.object({
  folder: z.string(),
  name: z.string(),
  description: z.string(),
})

export const McpBridgeStateResponseSchema = z.object({
  config: McpBridgeConfigSchema,
  running: z.boolean(),
  startedAt: z.number().int().nullable(),
  upstreams: z.array(McpBridgeUpstreamStatusSchema),
  tools: z.array(McpBridgeExposedToolSchema),
  instructionFilesFound: z.array(z.string()),
  skillsDirResolved: z.string(),
  skills: z.array(McpBridgeSkillSummarySchema),
})

export const McpBridgeLogLevelSchema = z.enum(["info", "warn", "error"])

export const McpBridgeLogEntrySchema = z.object({
  id: z.number().int(),
  timestamp: z.number().int(),
  level: McpBridgeLogLevelSchema,
  tag: z.string().nullable(),
  message: z.string(),
})

export const McpBridgeLogsResponseSchema = z.object({
  logs: z.array(McpBridgeLogEntrySchema),
})

export const McpBridgePerfLogResponseSchema = z.object({
  path: z.string(),
  content: z.string(),
  sizeBytes: z.number().int(),
})
