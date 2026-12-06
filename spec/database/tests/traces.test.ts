import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createDatabaseStore } from "../src/databaseMachine"
import type { DatabaseEvent, DatabaseState } from "../src/types"
import { deriveDatabaseView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const traces = loadTraceFiles<DatabaseState, DatabaseEvent>(tracesDir)

describe("Database behavior traces", () => {
  for (const { file, trace } of traces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createDatabaseStore,
        deriveView: deriveDatabaseView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
