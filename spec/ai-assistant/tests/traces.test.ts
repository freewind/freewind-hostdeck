import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createAiAssistantStore } from "../src/aiAssistantMachine"
import type { AiAssistantEvent, AiAssistantState } from "../src/types"
import { deriveAiAssistantView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

describe("AI Assistant behavior traces", () => {
  for (const { file, trace } of loadTraceFiles<
    AiAssistantState,
    AiAssistantEvent
  >(tracesDir)) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createAiAssistantStore,
        deriveView: deriveAiAssistantView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
