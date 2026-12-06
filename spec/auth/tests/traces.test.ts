import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createAuthStore } from "../src/authMachine"
import type { AuthEvent, AuthState } from "../src/types"
import { deriveAuthView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

describe("Auth behavior traces", () => {
  for (const { file, trace } of loadTraceFiles<AuthState, AuthEvent>(
    tracesDir
  )) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createAuthStore,
        deriveView: deriveAuthView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
