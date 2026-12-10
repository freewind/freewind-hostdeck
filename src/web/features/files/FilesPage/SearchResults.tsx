import { formatBytes, formatTimestamp } from "@shared/format"
import { Button } from "@web/components/ui/button"
import { relativeToRoot } from "@web/features/files/domain"
import type { FilesModel } from "@web/features/files/useFiles"
import { FilePath } from "@/components/freewind/file-path"
import { Alert, AlertDescription } from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"

const SCOPE_LABELS = {
  current: "仅当前目录",
  subtree: "含子目录",
  global: "全盘",
} as const

/** 落在待重建目录下的条目：索引大小已过期，不拿它当当前值展示。 */
const isStale = (staleDirs: readonly string[], target: string): boolean =>
  staleDirs.some((dir) => target === dir || target.startsWith(`${dir}/`))

/**
 * 搜索结果面板：只读展示文件名与内容两种命中，标明来源是统一索引还是实时扫描。
 * 打开目录结果直接进入，打开文件结果跳到所在目录并选中。
 */
export const SearchResults = ({ model }: { model: FilesModel }) => {
  if (!model.search.active) return null
  const result = model.searchResult
  const staleDirs = model.indexStatus?.staleDirs ?? []

  return (
    <div className="flex min-w-0 flex-col gap-2 border-b bg-muted/30 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          搜索「{model.search.query}」（
          {model.search.searchContent ? "文件名与内容" : "仅文件名"} ·{" "}
          {SCOPE_LABELS[model.search.scope]}）
        </span>
        {result?.engine ? (
          <Badge variant="outline">
            {result.engine === "index"
              ? result.indexedAt
                ? `索引 · ${formatTimestamp(result.indexedAt)}`
                : "索引"
              : "实时扫描"}
          </Badge>
        ) : null}
        {model.searchLoading ? <span>搜索中…</span> : null}
        {result ? (
          <span>
            命中 {result.matches.length} 条 · 已检查{" "}
            {result.scannedFiles.toLocaleString()}{" "}
            {result.engine === "index" ? "个索引节点" : "个文件"}
          </span>
        ) : null}
        {result?.truncated ? (
          <span className="text-destructive">结果已截断，只显示前一部分</span>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={model.clearSearch}
        >
          退出搜索
        </Button>
      </div>

      {model.searchError ? (
        <Alert variant="destructive">
          <AlertDescription>
            搜索失败：
            {model.searchError instanceof Error
              ? model.searchError.message
              : String(model.searchError)}
          </AlertDescription>
        </Alert>
      ) : null}

      {result && result.matches.length === 0 && !model.searchLoading ? (
        <p className="text-xs text-muted-foreground">
          {model.search.scope === "current"
            ? "当前目录没有匹配的条目；可切到「含子目录」或「全盘」再试。"
            : "没有匹配的条目；如果磁盘刚有外部变动，可在「索引」里重建当前目录或全盘索引。"}
        </p>
      ) : null}

      {result && result.matches.length > 0 ? (
        <ul className="flex max-h-64 min-w-0 flex-col gap-1 overflow-auto">
          {result.matches.map((match) => (
            <li
              key={match.path}
              className="flex min-w-0 flex-wrap items-center gap-2 text-xs"
            >
              <Badge
                variant={match.source === "content" ? "secondary" : "outline"}
              >
                {match.source === "content"
                  ? "内容"
                  : match.kind === "dir"
                    ? "目录"
                    : "文件"}
              </Badge>
              <Button
                variant="link"
                size="sm"
                className="px-1"
                onClick={() => model.openSearchResult(match.path, match.kind)}
              >
                {match.name}
              </Button>
              <FilePath path={match.path}>
                {relativeToRoot(result.root, match.path)}
              </FilePath>
              {match.size > 0 && !isStale(staleDirs, match.path) ? (
                <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                  {formatBytes(match.size)}
                </span>
              ) : null}
              {isStale(staleDirs, match.path) ? (
                <span className="ml-auto shrink-0 text-destructive">
                  大小待重建
                </span>
              ) : null}
              {match.snippet ? (
                <span className="w-full min-w-0 break-all font-mono text-[0.6875rem] text-muted-foreground">
                  第 {match.lineNumber} 行：{match.snippet}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
