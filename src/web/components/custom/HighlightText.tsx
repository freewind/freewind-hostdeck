import { Highlight } from "@freewind-ui/primitives/highlight"

/**
 * 搜索关键词高亮：复用 Freewind UI Highlight 的 query 自动切分。
 */
export const HighlightText = (props: { text: string; keyword: string }) => (
  <Highlight query={props.keyword} inheritColor>
    {props.text}
  </Highlight>
)
