import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createDashboardStore } from "../src/dashboardMachine"
import type { DashboardEvent, DashboardState } from "../src/types"
import { deriveDashboardView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const loadedTraces = loadTraceFiles<DashboardState, DashboardEvent>(tracesDir)

describe("Dashboard behavior traces", () => {
  for (const { file, trace } of loadedTraces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createDashboardStore,
        deriveView: deriveDashboardView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
