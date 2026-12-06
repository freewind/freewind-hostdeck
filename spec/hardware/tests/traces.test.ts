import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createHardwareStore } from "../src/hardwareMachine"
import type { HardwareEvent, HardwareState } from "../src/types"
import { deriveHardwareView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const loadedTraces = loadTraceFiles<HardwareState, HardwareEvent>(tracesDir)

describe("Hardware behavior traces", () => {
  for (const { file, trace } of loadedTraces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createHardwareStore,
        deriveView: deriveHardwareView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
