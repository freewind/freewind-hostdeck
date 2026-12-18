import { prettyJson } from "@web/features/pi-daemon/display"

/** 详情与 RPC 结果里只读 JSON 展示块，限制高度避免撑爆抽屉。 */
export const JsonBlock = (props: { value: unknown }) => (
  <pre className="max-h-56 overflow-auto rounded-md bg-muted/60 px-2.5 py-2 font-mono text-[0.6875rem] leading-relaxed break-all whitespace-pre-wrap">
    {typeof props.value === "string" ? props.value : prettyJson(props.value)}
  </pre>
)
