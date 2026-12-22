import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { ToolCategory, ToolStatusItem } from "@shared/api-contract"
import { ApiRequestError } from "@shared/client-api"
import { describeError } from "@shared/format"
import {
  TOOL_CATEGORY_LABELS,
  TOOL_CATEGORY_ORDER,
  TOOL_PACKAGE_MANAGER_LABELS,
} from "@shared/tools"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import {
  CheckCircle2,
  Copy,
  Download,
  Search,
  TriangleAlert,
  Wrench,
  X,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useToolsOverview } from "./queries"

type StatusFilter = "all" | "missing" | "installed" | "project"

const STATUS_FILTER_OPTIONS: readonly {
  key: StatusFilter
  label: string
}[] = [
  { key: "all", label: "全部" },
  { key: "project", label: "项目依赖" },
  { key: "missing", label: "未安装" },
  { key: "installed", label: "已安装" },
]

const isUnknownOutcomeError = (error: unknown): boolean => {
  if (error instanceof ApiRequestError) return false
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return true
    }
    return /fetch|network|timeout|abort|econnreset/i.test(error.message)
  }
  return false
}

const copyText = async (text: string, label: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`已复制${label}`)
  } catch {
    toast.error("复制失败，请手动选中命令复制")
  }
}

export const ToolsPage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const { overviewQuery, refresh, installMutation } = useToolsOverview()
  const [keyword, setKeyword] = useState("")
  const [category, setCategory] = useState<"all" | ToolCategory>("all")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [hideNotApplicable, setHideNotApplicable] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [installingIds, setInstallingIds] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [installError, setInstallError] = useState<string | null>(null)

  const data = overviewQuery.data
  const tools = data?.tools ?? []

  const filteredTools = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    const categoryOrder = new Map<ToolCategory, number>(
      TOOL_CATEGORY_ORDER.map((c, idx) => [c, idx])
    )
    return tools
      .filter((item) => {
        if (hideNotApplicable && !item.applicable) return false
        if (category !== "all" && item.category !== category) return false
        if (statusFilter === "project" && !item.usedByProject) return false
        if (
          statusFilter === "missing" &&
          (!item.applicable || item.installed)
        ) {
          return false
        }
        if (statusFilter === "installed" && !item.installed) return false
        if (!needle) return true
        return [
          item.name,
          item.bin,
          item.id,
          item.description,
          item.usedBy.join(" "),
          item.path ?? "",
          item.installCommand ?? "",
          TOOL_CATEGORY_LABELS[item.category],
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle)
      })
      .sort((a, b) => {
        const ca = categoryOrder.get(a.category) ?? 99
        const cb = categoryOrder.get(b.category) ?? 99
        if (ca !== cb) return ca - cb
        if (a.usedByProject !== b.usedByProject) {
          return a.usedByProject ? -1 : 1
        }
        return a.name.localeCompare(b.name)
      })
  }, [tools, keyword, category, statusFilter, hideNotApplicable])

  const handleRefresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      await refresh()
    } catch (error) {
      toast.error(`刷新工具状态失败：${describeError(error)}`)
    } finally {
      setRefreshing(false)
    }
  }

  const handleInstall = async (tool: ToolStatusItem) => {
    if (installingIds.has(tool.id)) return
    setInstallError(null)
    setInstallingIds((prev) => new Set(prev).add(tool.id))
    try {
      const result = await installMutation.mutateAsync(tool.id)
      if (result.installed) {
        toast.success(result.message)
      } else {
        toast.message(result.message)
      }
    } catch (error) {
      if (isUnknownOutcomeError(error)) {
        const msg = `安装「${tool.name}」的连接中断或超时，结果未知，请稍后刷新核实状态`
        setInstallError(msg)
        toast.message(msg)
      } else {
        const msg = `安装「${tool.name}」失败：${describeError(error)}`
        setInstallError(msg)
        toast.error(msg)
      }
    } finally {
      setInstallingIds((prev) => {
        const next = new Set(prev)
        next.delete(tool.id)
        return next
      })
    }
  }

  const summary = data?.summary

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Wrench className="size-4" />
          <PageHeader title="常用工具" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <>
                <Badge variant="outline">{data.osLabel}</Badge>
                <Badge variant="secondary">
                  {TOOL_PACKAGE_MANAGER_LABELS[data.packageManager]}
                </Badge>
              </>
            ) : null}
            <RefreshButton
              onRefresh={() => void handleRefresh()}
              refreshing={refreshing || overviewQuery.isFetching}
              disabled={refreshing || overviewQuery.isFetching}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="h-8 w-full sm:w-64">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="搜索工具"
              autoFocus={autoFocusSearch}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索 fd / rg / ffmpeg / 功能…"
              className="text-xs"
            />
            {keyword ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="清空搜索"
                  onClick={() => setKeyword("")}
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>

          <Select
            value={category}
            onValueChange={(value) => {
              if (value) setCategory(value as "all" | ToolCategory)
            }}
          >
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue>
                {category === "all"
                  ? "全部分类"
                  : TOOL_CATEGORY_LABELS[category]}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部分类</SelectItem>
              {TOOL_CATEGORY_ORDER.map((key) => (
                <SelectItem key={key} value={key}>
                  {TOOL_CATEGORY_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex flex-wrap items-center gap-1">
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <Button
                key={opt.key}
                type="button"
                variant={statusFilter === opt.key ? "default" : "outline"}
                size="sm"
                onClick={() => setStatusFilter(opt.key)}
              >
                {opt.label}
              </Button>
            ))}
            <Button
              type="button"
              variant={hideNotApplicable ? "secondary" : "outline"}
              size="sm"
              onClick={() => setHideNotApplicable((prev) => !prev)}
            >
              {hideNotApplicable ? "隐藏不适用" : "显示不适用"}
            </Button>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载工具清单失败</AlertTitle>
            <AlertDescription>
              {describeError(overviewQuery.error)}
            </AlertDescription>
          </Alert>
        ) : null}

        {installError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>安装操作提示</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="break-all">{installError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInstallError(null)}
              >
                关闭
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {summary ? (
          <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4">
            <Card size="sm">
              <CardContent className="flex flex-col gap-0.5 py-2.5">
                <span className="text-xs text-muted-foreground">
                  适用工具总数
                </span>
                <span className="font-mono text-lg font-semibold">
                  {summary.total}
                </span>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardContent className="flex flex-col gap-0.5 py-2.5">
                <span className="text-xs text-muted-foreground">已安装</span>
                <span className="font-mono text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                  {summary.installed}
                </span>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardContent className="flex flex-col gap-0.5 py-2.5">
                <span className="text-xs text-muted-foreground">未安装</span>
                <span
                  className={
                    summary.missing > 0
                      ? "font-mono text-lg font-semibold text-amber-600 dark:text-amber-400"
                      : "font-mono text-lg font-semibold"
                  }
                >
                  {summary.missing}
                </span>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardContent className="flex flex-col gap-0.5 py-2.5">
                <span className="text-xs text-muted-foreground">项目依赖</span>
                <span className="font-mono text-lg font-semibold">
                  {summary.projectInstalled}/{summary.projectTotal}
                </span>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {data && filteredTools.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>没有匹配的工具</EmptyTitle>
              <EmptyDescription>
                尝试清空搜索词或调整分类、状态筛选条件。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : null}

        {data && filteredTools.length > 0 ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background">
            <div className="min-h-0 min-w-0 flex-1 overflow-auto">
              <table className="w-full min-w-[760px] border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-background shadow-[0_1px_0_0_var(--color-border)]">
                  <tr className="text-left text-muted-foreground">
                    <th className="whitespace-nowrap px-3 py-2 font-medium">
                      工具 / 命令（{filteredTools.length}）
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 font-medium">
                      分类
                    </th>
                    <th className="px-3 py-2 font-medium">简介</th>
                    <th className="whitespace-nowrap px-3 py-2 font-medium">
                      状态
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 font-medium">
                      版本 / 路径
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      安装 / 操作
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTools.map((tool) => {
                    const installing = installingIds.has(tool.id)
                    return (
                      <tr
                        key={tool.id}
                        className="border-b transition-colors last:border-b-0 hover:bg-muted/40"
                      >
                        <td className="whitespace-nowrap px-3 py-2 align-middle">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-semibold">
                              {tool.name}
                            </span>
                            {tool.name !== tool.bin ? (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {tool.bin}
                              </span>
                            ) : null}
                            {tool.usedByProject ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                项目依赖
                              </Badge>
                            ) : null}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-3 py-2 align-middle text-muted-foreground">
                          {TOOL_CATEGORY_LABELS[tool.category]}
                        </td>

                        <td className="max-w-sm px-3 py-2 align-middle">
                          <div className="text-foreground">
                            {tool.description}
                          </div>
                          {tool.usedBy.length > 0 ? (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              用于：{tool.usedBy.join("、")}
                            </div>
                          ) : null}
                        </td>

                        <td className="whitespace-nowrap px-3 py-2 align-middle">
                          {!tool.applicable ? (
                            <Badge variant="outline">不适用</Badge>
                          ) : tool.installed ? (
                            <Badge variant="outline" className="gap-1">
                              <CheckCircle2
                                className="size-3 text-emerald-600 dark:text-emerald-400"
                                aria-hidden="true"
                              />
                              已安装
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="gap-1">
                              <XCircle
                                className="size-3 text-amber-600 dark:text-amber-400"
                                aria-hidden="true"
                              />
                              未安装
                            </Badge>
                          )}
                        </td>

                        <td className="max-w-60 px-3 py-2 align-middle font-mono text-[11px] text-muted-foreground">
                          {tool.installed ? (
                            <div className="flex flex-col gap-0.5">
                              {tool.version ? (
                                <span className="text-foreground">
                                  {tool.version}
                                </span>
                              ) : null}
                              {tool.path ? (
                                <span className="truncate" title={tool.path}>
                                  {tool.path}
                                </span>
                              ) : (
                                <span>—</span>
                              )}
                            </div>
                          ) : tool.applicable ? (
                            <span>—</span>
                          ) : (
                            <span>
                              仅限{" "}
                              {tool.platforms
                                ?.map((p) =>
                                  p === "darwin" ? "macOS" : "Linux"
                                )
                                .join(" / ")}
                            </span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-2 text-right align-middle">
                          {tool.installed || !tool.applicable ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5">
                              {tool.installCommand ? (
                                <div className="flex items-center gap-1 rounded border bg-muted/40 px-2 py-0.5">
                                  <code className="max-w-44 truncate font-mono text-[11px]">
                                    {tool.installCommand}
                                  </code>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`复制 ${tool.name} 安装命令`}
                                    title="复制安装命令"
                                    onClick={() =>
                                      void copyText(
                                        tool.installCommand ?? "",
                                        `「${tool.name}」安装命令`
                                      )
                                    }
                                  >
                                    <Copy className="size-3" />
                                  </Button>
                                </div>
                              ) : null}
                              {tool.installable ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={installing}
                                  title={tool.installCommand ?? undefined}
                                  onClick={() => void handleInstall(tool)}
                                >
                                  {installing ? (
                                    <>
                                      <Spinner
                                        decorative
                                        className="size-3"
                                        aria-hidden="true"
                                      />
                                      安装中…
                                    </>
                                  ) : (
                                    <>
                                      <Download
                                        className="size-3"
                                        aria-hidden="true"
                                      />
                                      安装
                                    </>
                                  )}
                                </Button>
                              ) : (
                                <span
                                  className="text-[11px] text-muted-foreground"
                                  title={tool.installNote ?? undefined}
                                >
                                  手动安装
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
