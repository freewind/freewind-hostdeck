import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadTraceFiles, runTraceFile } from "../../_shared/trace-runner"
import { createDockerStore } from "../src/dockerMachine"
import type { DockerEvent, DockerState } from "../src/types"
import { deriveDockerView } from "../src/view"

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const loadedTraces = loadTraceFiles<DockerState, DockerEvent>(tracesDir)

describe("Docker behavior traces", () => {
  for (const { file, trace } of loadedTraces) {
    it(`${file}: ${trace.name}`, () => {
      runTraceFile({
        trace,
        createStore: createDockerStore,
        deriveView: deriveDockerView,
        assertEqual: (actual, expected, label) => {
          expect(actual, label).toEqual(expected)
        },
      })
    })
  }
})
