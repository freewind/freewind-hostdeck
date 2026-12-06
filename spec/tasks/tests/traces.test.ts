import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createTasksStore } from "../src/tasksMachine"
import type { TasksEvent, TasksState } from "../src/types"
import { deriveTasksView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const traces = loadTraceFiles<TasksState, TasksEvent>(tracesDir)

describe("Tasks behavior traces", () => {
  for (const { file, trace } of traces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createTasksStore,
        deriveView: deriveTasksView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
