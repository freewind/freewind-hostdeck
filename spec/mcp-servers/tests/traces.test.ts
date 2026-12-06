import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createMcpServersStore } from "../src/mcpServersMachine"
import type { McpServersEvent, McpServersState } from "../src/types"
import { deriveMcpServersView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const loadedTraces = loadTraceFiles<McpServersState, McpServersEvent>(tracesDir)

describe("MCP Servers behavior traces", () => {
  for (const { file, trace } of loadedTraces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createMcpServersStore,
        deriveView: deriveMcpServersView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
