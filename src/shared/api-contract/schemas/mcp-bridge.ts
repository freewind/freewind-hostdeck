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
  port: z.number().int().min(1).max(65535),
  token: z.string(),
  workDir: z.string(),
  skillsDir: z.string(),
  instructionFiles: z.boolean(),
  instructionFilePaths: z.array(z.string()),
  customInstructions: z.string(),
  tools: McpBridgeToolSwitchesSchema,
  mcpServers: z.record(z.string(), McpBridgeUpstreamConfigSchema),
})

export const McpBridgeConfigUpdateSchema = z.object({
  port: z.number().int().min(1).max(65535).optional(),
  workDir: z.string().optional(),
  skillsDir: z.string().optional(),
  instructionFiles: z.boolean().optional(),
  instructionFilePaths: z.array(z.string()).optional(),
  customInstructions: z.string().optional(),
  tools: McpBridgeToolSwitchesSchema.partial().optional(),
  mcpServers: z.record(z.string(), McpBridgeUpstreamConfigSchema).optional(),
})

export const McpBridgeStateResponseSchema = z.object({
  config: McpBridgeConfigSchema,
  configPath: z.string(),
  running: z.boolean(),
})

export const McpBridgePerfLogResponseSchema = z.object({
  path: z.string(),
  content: z.string(),
  sizeBytes: z.number().int(),
})
