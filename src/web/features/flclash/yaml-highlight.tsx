import { CodeBlock } from "@/registry-reui/bases/base/reui/code-block/code-block"

export const PlainYaml = (props: { content: string }) => (
  <CodeBlock code={props.content} language="yaml" highlight={false} wrap />
)

export const YamlHighlight = (props: { content: string; fileName: string }) => {
  void props.fileName
  return <CodeBlock code={props.content} language="yaml" showLineNumbers wrap />
}
