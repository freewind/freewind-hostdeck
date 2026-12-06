import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createDiskGrowthStore } from "../src/diskGrowthMachine"
import type { DiskGrowthEvent, DiskGrowthState } from "../src/types"
import { deriveDiskGrowthView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const traces = loadTraceFiles<DiskGrowthState, DiskGrowthEvent>(tracesDir)

describe("Disk Growth behavior traces", () => {
  for (const { file, trace } of traces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createDiskGrowthStore,
        deriveView: deriveDiskGrowthView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
