import { File, WorkerPoolContextProvider } from "@pierre/diffs/react"
import { useThemeType } from "@web/hooks/use-theme-type"
import { LoaderCircle } from "lucide-react"
import { Component, type ReactNode, Suspense } from "react"

export const PlainYaml = (props: { content: string }) => (
  <pre className="max-h-[70vh] w-full min-w-0 overflow-auto rounded-md border p-2 text-xs">
    {props.content}
  </pre>
)

class HighlightBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

const HighlightPool = (props: { children: ReactNode }) => (
  <WorkerPoolContextProvider
    poolOptions={{
      workerFactory: () =>
        new Worker(new URL("@pierre/diffs/worker/worker.js", import.meta.url), {
          type: "module",
        }),
      poolSize: 2,
    }}
    highlighterOptions={{ langs: ["yaml", "javascript"] }}
  >
    {props.children}
  </WorkerPoolContextProvider>
)

export const YamlHighlight = (props: { content: string; fileName: string }) => {
  const themeType = useThemeType()
  return (
    <div className="min-w-0">
      <HighlightBoundary fallback={<PlainYaml content={props.content} />}>
        <HighlightPool>
          <Suspense
            fallback={
              <div className="min-w-0 space-y-1">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <LoaderCircle
                    className="size-3 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  正在添加语法高亮…
                </p>
                <PlainYaml content={props.content} />
              </div>
            }
          >
            <div className="max-h-[70vh] min-w-0 overflow-auto rounded-md border text-xs">
              <File
                key={themeType}
                file={{ name: props.fileName, contents: props.content }}
                options={{
                  theme: { dark: "github-dark", light: "github-light" },
                  themeType,
                  disableFileHeader: true,
                }}
              />
            </div>
          </Suspense>
        </HighlightPool>
      </HighlightBoundary>
    </div>
  )
}
