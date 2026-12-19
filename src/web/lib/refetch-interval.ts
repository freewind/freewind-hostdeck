type FetchStatusLike = { state: { fetchStatus: string } }

/**
 * 仅在当前请求空闲时安排下一次轮询：
 * 若某次请求本身耗时较长（例如间隔 5s、单次请求 8s），
 * 不会在刚完成时立刻背靠背重发，而是等这次结束后再完整等待 `intervalMs`。
 */
export function afterSettledRefetch(
  resolveInterval: number | false
): (query: FetchStatusLike) => number | false
export function afterSettledRefetch<TQuery extends FetchStatusLike>(
  resolveInterval: (query: TQuery) => number | false
): (query: TQuery) => number | false
export function afterSettledRefetch<TQuery extends FetchStatusLike>(
  resolveInterval: number | false | ((query: TQuery) => number | false)
) {
  return (query: TQuery): number | false => {
    if (query.state.fetchStatus === "fetching") return false
    return typeof resolveInterval === "function"
      ? resolveInterval(query)
      : resolveInterval
  }
}
