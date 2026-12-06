/**
 * 语言无关 JSON Trace 加载与路径读取工具。
 * 不耦合任何测试框架，既可被 Vitest 测试调用，也可被 tsx 校验脚本直接执行。
 */

import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import type { StateStore } from "./machine"

export type TraceStep<E> = {
  readonly desc: string
  readonly events: readonly E[]
  readonly expect: Readonly<Record<string, unknown>>
}

export type TraceFile<S, E> = {
  readonly name: string
  readonly initial?: Partial<S>
  readonly steps: readonly TraceStep<E>[]
}

export type LoadedTrace<S, E> = {
  readonly file: string
  readonly trace: TraceFile<S, E>
}

export const readPath = (root: unknown, dottedPath: string): unknown => {
  let current = root
  for (const segment of dottedPath.split(".")) {
    if (typeof current !== "object" || current === null) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

export const loadTraceFiles = <S, E>(
  tracesDir: string
): readonly LoadedTrace<S, E>[] => {
  const files = readdirSync(tracesDir)
    .filter((name) => name.endsWith(".spec.json"))
    .sort()
  return files.map((file) => {
    const raw = readFileSync(path.join(tracesDir, file), "utf8")
    return {
      file,
      trace: JSON.parse(raw) as TraceFile<S, E>,
    }
  })
}

export type TraceRunOptions<S, E, V> = {
  readonly trace: TraceFile<S, E>
  readonly createStore: (initial?: Partial<S>) => StateStore<S, E>
  readonly deriveView: (state: S) => V
  readonly assertEqual: (
    actual: unknown,
    expected: unknown,
    label: string
  ) => void
}

export const runTraceFile = <S, E, V>(
  options: TraceRunOptions<S, E, V>
): void => {
  const store = options.createStore(options.trace.initial)
  for (const step of options.trace.steps) {
    for (const event of step.events) {
      store.dispatch(event)
    }
    const state = store.getState()
    const view = options.deriveView(state)
    const scope = { state, view }
    for (const [key, expected] of Object.entries(step.expect)) {
      options.assertEqual(
        readPath(scope, key),
        expected,
        `${step.desc} -> ${key}`
      )
    }
  }
}
