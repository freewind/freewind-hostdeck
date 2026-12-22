import { CodeBlock } from "@freewind-ui/components/code-block"

export const PlainYaml = (props: { content: string }) => (
  <CodeBlock code={props.content} lang="yaml" highlight={false} wrap />
)

export const YamlHighlight = (props: { content: string; fileName: string }) => {
  void props.fileName
  return <CodeBlock code={props.content} lang="yaml" showLineNumbers wrap />
}
