import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createHostsStore } from "../src/hostsMachine"
import type { HostsEvent, HostsState } from "../src/types"
import { deriveHostsView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

describe("Hosts behavior traces", () => {
  for (const { file, trace } of loadTraceFiles<HostsState, HostsEvent>(
    tracesDir
  )) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createHostsStore,
        deriveView: deriveHostsView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
