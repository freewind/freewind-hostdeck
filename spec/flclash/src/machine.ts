/**
 * 零依赖纯函数状态机核心：按「当前模式 -> 允许事件」查表转移。
 * 未声明的事件原样返回上一状态引用，createStore 仅在引用变化时通知订阅者。
 */

export type Transition<S, E> = (state: S, event: E) => S

export type EventHandlerMap<S, E extends { readonly type: string }> = {
  readonly [K in E["type"]]?: (
    state: S,
    event: Extract<E, { readonly type: K }>
  ) => S
}

export type StateTableConfig<
  S,
  E extends { readonly type: string },
  Mode extends string,
> = {
  readonly getMode: (state: S) => Mode
  readonly states: Readonly<Record<Mode, EventHandlerMap<S, E>>>
  readonly onAny?: EventHandlerMap<S, E>
}

export const createStateTable = <
  S,
  E extends { readonly type: string },
  Mode extends string,
>(
  config: StateTableConfig<S, E, Mode>
): Transition<S, E> => {
  return (state, event) => {
    const mode = config.getMode(state)
    const eventType = event.type as E["type"]
    const handler = (config.states[mode]?.[eventType] ??
      config.onAny?.[eventType]) as ((s: S, e: E) => S) | undefined
    return handler ? handler(state, event) : state
  }
}

export type StateStore<S, E> = {
  readonly getState: () => S
  readonly dispatch: (event: E) => S
  readonly subscribe: (
    listener: (nextState: S, event: E, prevState: S) => void
  ) => () => void
}

export const createStore = <S, E>(
  initialState: S,
  transition: Transition<S, E>
): StateStore<S, E> => {
  let currentState = initialState
  const listeners = new Set<(nextState: S, event: E, prevState: S) => void>()

  return {
    getState: () => currentState,
    dispatch: (event) => {
      const prevState = currentState
      const nextState = transition(prevState, event)
      if (nextState === prevState) return currentState
      currentState = nextState
      for (const listener of listeners) {
        listener(nextState, event, prevState)
      }
      return nextState
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
