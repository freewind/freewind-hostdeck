import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { createFlClashStore } from "../src/flclashMachine"
import type { FlClashEvent, FlClashState } from "../src/types"
import { deriveFlClashView } from "../src/view"

type TraceStep = {
  readonly desc: string
  readonly events: readonly FlClashEvent[]
  readonly expect: Readonly<Record<string, unknown>>
}

type TraceFile = {
  readonly name: string
  readonly initial?: Partial<FlClashState>
  readonly steps: readonly TraceStep[]
}

const tracesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../traces"
)

const readPath = (root: unknown, dottedPath: string): unknown => {
  let current = root
  for (const segment of dottedPath.split(".")) {
    if (typeof current !== "object" || current === null) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

const traceFiles = readdirSync(tracesDir)
  .filter((name) => name.endsWith(".spec.json"))
  .sort()

describe("FlClash behavior traces", () => {
  for (const file of traceFiles) {
    const raw = readFileSync(path.join(tracesDir, file), "utf8")
    const trace = JSON.parse(raw) as TraceFile

    it(`${file}: ${trace.name}`, () => {
      const store = createFlClashStore(trace.initial)
      for (const step of trace.steps) {
        for (const event of step.events) {
          store.dispatch(event)
        }
        const state = store.getState()
        const view = deriveFlClashView(state)
        const scope = { state, view }
        for (const [key, expected] of Object.entries(step.expect)) {
          expect(readPath(scope, key), `${step.desc} -> ${key}`).toEqual(
            expected
          )
        }
      }
    })
  }
})
