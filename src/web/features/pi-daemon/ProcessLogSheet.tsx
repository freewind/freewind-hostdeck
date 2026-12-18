import type { ServiceLogStream } from "@shared/api-contract"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Button } from "@web/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@web/components/ui/sheet"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { usePiDaemonLogsQuery } from "@web/features/pi-daemon/queries"
import { Copy, RefreshCw, X } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { CodeBlock } from "@/registry-reui/bases/base/reui/code-block/code-block"

type ProcessLogSheetProps = {
  open: boolean
  label: string
  onClose: () => void
}

/** pi-daemon 的 launchd 日志抽屉：按 stdout/stderr 查看末尾 300 行并支持关键词过滤。 */
export const ProcessLogSheet = (props: ProcessLogSheetProps) => {
  const [stream, setStream] = useState<ServiceLogStream>("stderr")
  const [filter, setFilter] = useState("")
  const query = usePiDaemonLogsQuery({
    label: props.label,
    stream,
    enabled: props.open,
  })
  const data = query.data

  const keyword = filter.trim().toLowerCase()
  const displayedContent = useMemo(() => {
    const raw = data?.content ?? ""
    if (keyword === "") return raw
    return raw
      .split("\n")
      .filter((line) => line.toLowerCase().includes(keyword))
      .join("\n")
  }, [data?.content, keyword])

  const copyContent = async (): Promise<void> => {
    if (!displayedContent) return
    try {
      await navigator.clipboard.writeText(displayedContent)
      toast.success("已复制日志内容")
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  return (
    <Sheet
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <SheetContent className="gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="gap-1 border-b p-5">
          <SheetTitle>pi-daemon 日志</SheetTitle>
          <SheetDescription className="font-mono text-[0.6875rem] break-all">
            {props.label}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              variant="outline"
              size="sm"
              value={[stream]}
              onValueChange={(values) => {
                const next = values[0] as ServiceLogStream | undefined
                if (next) setStream(next)
              }}
            >
              <ToggleGroupItem value="stderr">
                错误日志 (stderr)
              </ToggleGroupItem>
              <ToggleGroupItem value="stdout">
                标准输出 (stdout)
              </ToggleGroupItem>
            </ToggleGroup>
            <div className="ml-auto flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                刷新
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!displayedContent}
                onClick={() => void copyContent()}
              >
                <Copy aria-hidden="true" className="size-3.5" />
                复制
              </Button>
            </div>
          </div>

          {query.isError ? (
            <Alert variant="destructive">
              <AlertTitle>读取日志失败</AlertTitle>
              <AlertDescription>{describeError(query.error)}</AlertDescription>
            </Alert>
          ) : query.isLoading ? (
            <p className="text-xs text-muted-foreground">正在读取末尾日志…</p>
          ) : data && data.path === null ? (
            <div className="rounded-md border bg-background/60 p-4 text-xs text-muted-foreground">
              {`该服务的 plist 未配置 ${stream === "stderr" ? "StandardErrorPath" : "StandardOutPath"}`}
            </div>
          ) : data && !data.exists ? (
            <div className="space-y-1 rounded-md border bg-background/60 p-4 text-xs text-muted-foreground">
              <p>日志文件尚未生成或已被移除：</p>
              <p className="font-mono break-all">{data.path}</p>
            </div>
          ) : data ? (
            <>
              <p className="min-w-0 text-xs break-all text-muted-foreground">
                {`${data.path} · ${formatBytes(data.size)}${data.modified ? ` · 更新于 ${formatTimestamp(data.modified)}` : ""}${data.truncated ? " · 仅展示末尾 300 行" : ""}`}
              </p>
              <InputGroup>
                <InputGroupInput
                  value={filter}
                  aria-label="过滤日志关键词"
                  placeholder="过滤日志关键词（如 error、timeout、EADDRINUSE）"
                  onChange={(event) => setFilter(event.target.value)}
                />
                {filter === "" ? null : (
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      size="icon-xs"
                      aria-label="清除日志过滤"
                      onClick={() => setFilter("")}
                    >
                      <X aria-hidden="true" />
                    </InputGroupButton>
                  </InputGroupAddon>
                )}
              </InputGroup>
              {displayedContent.trim() === "" ? (
                <p className="rounded-md border bg-background/60 p-4 text-xs text-muted-foreground">
                  {keyword ? "没有匹配关键词的日志行" : "日志文件当前为空"}
                </p>
              ) : (
                <CodeBlock code={displayedContent} language="text" wrap />
              )}
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
