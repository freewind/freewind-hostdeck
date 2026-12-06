import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createTrafficStore } from "../src/trafficMachine"
import type { TrafficEvent, TrafficState } from "../src/types"
import { deriveTrafficView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const loadedTraces = loadTraceFiles<TrafficState, TrafficEvent>(tracesDir)

describe("Traffic behavior traces", () => {
  for (const { file, trace } of loadedTraces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createTrafficStore,
        deriveView: deriveTrafficView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
