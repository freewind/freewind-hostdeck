import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createPermissionsStore } from "../src/permissionsMachine"
import type { PermissionsEvent, PermissionsState } from "../src/types"
import { derivePermissionsView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

describe("Permissions behavior traces", () => {
  for (const { file, trace } of loadTraceFiles<
    PermissionsState,
    PermissionsEvent
  >(tracesDir)) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createPermissionsStore,
        deriveView: derivePermissionsView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
