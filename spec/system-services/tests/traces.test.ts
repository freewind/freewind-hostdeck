import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createSystemServicesStore } from "../src/systemServicesMachine"
import type { SystemServicesEvent, SystemServicesState } from "../src/types"
import { deriveSystemServicesView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const loadedTraces = loadTraceFiles<SystemServicesState, SystemServicesEvent>(
  tracesDir
)

describe("System Services behavior traces", () => {
  for (const { file, trace } of loadedTraces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createSystemServicesStore,
        deriveView: deriveSystemServicesView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
