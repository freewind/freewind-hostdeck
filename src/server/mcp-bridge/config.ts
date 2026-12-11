import type {
  McpBridgeBuiltinToolName,
  McpBridgeConfig,
  McpBridgeToolSwitches,
  McpBridgeUpstreamConfig,
} from "@shared/api-contract"
import { MCP_BRIDGE_BUILTIN_TOOLS } from "@shared/api-contract"

export const BUILTIN_TOOLS = MCP_BRIDGE_BUILTIN_TOOLS
export type BuiltinName = McpBridgeBuiltinToolName
export type ToolSwitches = McpBridgeToolSwitches
export type UpstreamConfig = McpBridgeUpstreamConfig
export type BridgeConfig = McpBridgeConfig

export const DEFAULT_SKILLS_DIR = "~/.agents/skills"
export const DEFAULT_INSTRUCTION_FILE_PATHS: string[] = []

export const DEFAULT_TOOLS: ToolSwitches = {
  run_command: true,
  read_file: true,
  edit_file: true,
  list_directory: true,
  write_file: true,
  DisplayMessage: true,
}
