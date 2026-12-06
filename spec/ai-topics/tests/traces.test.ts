import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createAiTopicsStore } from "../src/aiTopicsMachine"
import type { AiTopicsEvent, AiTopicsState } from "../src/types"
import { deriveAiTopicsView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

describe("AI Topics behavior traces", () => {
  for (const { file, trace } of loadTraceFiles<AiTopicsState, AiTopicsEvent>(
    tracesDir
  )) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createAiTopicsStore,
        deriveView: deriveAiTopicsView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
