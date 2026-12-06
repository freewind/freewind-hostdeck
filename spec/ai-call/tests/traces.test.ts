import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createAiCallStore } from "../src/aiCallMachine"
import type { AiCallEvent, AiCallState } from "../src/types"
import { deriveAiCallView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

describe("AI Call behavior traces", () => {
  for (const { file, trace } of loadTraceFiles<AiCallState, AiCallEvent>(
    tracesDir
  )) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createAiCallStore,
        deriveView: deriveAiCallView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
