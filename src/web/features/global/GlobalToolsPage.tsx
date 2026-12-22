import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import type {
  GlobalToolsHost,
  ToolCategory,
  ToolStatusItem,
} from "@shared/api-contract"
import { ApiRequestError, installTool } from "@shared/client-api"
import type { FeatureKey } from "@shared/features"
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
import {
  ArrowUpRight,
  CheckCircle2,
  Download,
  Laptop,
  Search,
  Server,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  formatSampleTime,
  MATRIX_BODY_CLASS,
  MATRIX_CARD_CLASS,
  MATRIX_CELL_CLASS,
  MATRIX_COL_TH_CLASS,
  MATRIX_CORNER_TH_CLASS,
  MATRIX_ROW_TD_CLASS,
  MATRIX_SCROLL_CLASS,
  MATRIX_TABLE_CLASS,
  MATRIX_THEAD_CLASS,
  MATRIX_TR_CLASS,
  SkippedHostsAlert,
} from "./components"
import { useGlobalTools } from "./queries"

type ToolRow = {
  id: string
  name: string
  bin: string
  category: ToolCategory
  description: string
  usedByProject: boolean
  usedBy: string[]
  byHost: Map<string, ToolStatusItem>
}

const cellSignature = (item: ToolStatusItem | undefined): string => {
  if (!item) return "unknown"
  if (!item.applicable) return "na"
  return item.installed ? "installed" : "missing"
}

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

export const GlobalToolsPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { toolsQuery, refresh } = useGlobalTools()
  const [keyword, setKeyword] = useState("")
  const [category, setCategory] = useState<"all" | ToolCategory>("all")
  const [onlyProject, setOnlyProject] = useState(false)
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [installingKeys, setInstallingKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  )

  const data = toolsQuery.data
  const hosts = useMemo(() => data?.hosts ?? [], [data])

  const rows = useMemo<ToolRow[]>(() => {
    const map = new Map<string, ToolRow>()
    for (const host of hosts) {
      for (const tool of host.overview?.tools ?? []) {
        let row = map.get(tool.id)
        if (!row) {
          row = {
            id: tool.id,
            name: tool.name,
            bin: tool.bin,
            category: tool.category,
            description: tool.description,
            usedByProject: tool.usedByProject,
            usedBy: [...tool.usedBy],
            byHost: new Map(),
          }
          map.set(tool.id, row)
        }
        row.byHost.set(host.id, tool)
      }
    }

    const activeHosts = hosts.filter(
      (h) => h.reachable && !h.error && h.overview !== null
    )
    const needle = keyword.trim().toLowerCase()
    const categoryOrder = new Map<ToolCategory, number>(
      TOOL_CATEGORY_ORDER.map((c, idx) => [c, idx])
    )

    return [...map.values()]
      .filter((row) => {
        if (category !== "all" && row.category !== category) return false
        if (onlyProject && !row.usedByProject) return false
        if (onlyMissing) {
          const hasMissing = activeHosts.some((h) => {
            const item = row.byHost.get(h.id)
            return item?.applicable && !item.installed
          })
          if (!hasMissing) return false
        }
        if (onlyDiff) {
          const statuses = new Set(
            activeHosts
              .map((h) => cellSignature(row.byHost.get(h.id)))
              .filter((sig) => sig !== "unknown")
          )
          if (statuses.size <= 1) return false
        }
        if (!needle) return true
        return [
          row.name,
          row.bin,
          row.id,
          row.description,
          row.usedBy.join(" "),
          TOOL_CATEGORY_LABELS[row.category],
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
  }, [hosts, keyword, category, onlyProject, onlyDiff, onlyMissing])

  const handleInstallOnHost = async (
    host: GlobalToolsHost,
    item: ToolStatusItem
  ) => {
    const key = `${host.id}:${item.id}`
    if (installingKeys.has(key)) return
    setInstallingKeys((prev) => new Set(prev).add(key))
    try {
      const result = await installTool(
        { id: item.id },
        host.isLocal ? undefined : host.id
      )
      if (result.installed) {
        toast.success(`${host.name}：${result.message}`)
      } else {
        toast.message(`${host.name}：${result.message}`)
      }
      refresh()
    } catch (error) {
      if (isUnknownOutcomeError(error)) {
        toast.message(
          `${host.name}：安装「${item.name}」连接中断，结果未知，请稍后刷新确认`
        )
      } else {
        toast.error(
          `${host.name}：安装「${item.name}」失败：${describeError(error)}`
        )
      }
    } finally {
      setInstallingKeys((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Wrench className="size-4" />
          <PageHeader title="工具对比" loading={toolsQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={toolsQuery.isFetching}
              disabled={toolsQuery.isFetching}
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
            <Button
              type="button"
              variant={onlyProject ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyProject((prev) => !prev)}
            >
              仅项目依赖
            </Button>
            <Button
              type="button"
              variant={onlyMissing ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyMissing((prev) => !prev)}
            >
              仅看缺失
            </Button>
            <Button
              type="button"
              variant={onlyDiff ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyDiff((prev) => !prev)}
            >
              {onlyDiff ? "显示全部项" : "仅看差异项"}
            </Button>
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {toolsQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载工具对比失败</AlertTitle>
            <AlertDescription>
              {describeError(toolsQuery.error)}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {toolsQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <table className={MATRIX_TABLE_CLASS}>
                <thead className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-64`}>
                      工具 / 命令（{rows.length}）
                    </th>
                    {hosts.map((host) => {
                      const summary = host.overview?.summary
                      return (
                        <th
                          key={host.id}
                          className={`${MATRIX_COL_TH_CLASS} min-w-36`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenHostFeature(host.id, "tools")}
                            className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                          >
                            <span className="flex items-center gap-1.5 font-semibold">
                              <StatusDot
                                role="img"
                                tone={
                                  host.reachable && !host.error
                                    ? "success"
                                    : "destructive"
                                }
                                aria-label={host.reachable ? "在线" : "不可达"}
                              />
                              {host.isLocal ? (
                                <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
                              ) : (
                                <Server className="size-3.5 shrink-0 text-muted-foreground" />
                              )}
                              <span className="truncate">{host.name}</span>
                              <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                            </span>
                            <span className="font-mono text-[11px] font-normal text-muted-foreground">
                              {host.error
                                ? host.error
                                : host.overview
                                  ? `${host.overview.osLabel} · ${TOOL_PACKAGE_MANAGER_LABELS[host.overview.packageManager]}`
                                  : "—"}
                            </span>
                            {summary ? (
                              <span className="font-mono text-[11px] font-normal text-muted-foreground">
                                已装 {summary.installed}/{summary.total} · 项目{" "}
                                {summary.projectInstalled}/
                                {summary.projectTotal}
                              </span>
                            ) : null}
                          </button>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={hosts.length + 1}
                        className="px-4 py-8 text-center text-xs text-muted-foreground"
                      >
                        没有符合条件的工具记录
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => (
                      <tr key={row.id} className={MATRIX_TR_CLASS}>
                        <td className={MATRIX_ROW_TD_CLASS}>
                          <div className="flex max-w-80 flex-col gap-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold">
                                {row.name}
                              </span>
                              {row.usedByProject ? (
                                <Badge
                                  variant="secondary"
                                  className="text-[10px]"
                                >
                                  项目
                                </Badge>
                              ) : null}
                            </div>
                            <span
                              className="truncate text-[11px] font-normal text-muted-foreground"
                              title={row.description}
                            >
                              {row.description}
                            </span>
                            <span className="truncate text-[10px] font-normal text-muted-foreground/80">
                              {TOOL_CATEGORY_LABELS[row.category]}
                              {row.usedBy.length > 0
                                ? ` · ${row.usedBy.join("、")}`
                                : ""}
                            </span>
                          </div>
                        </td>

                        {hosts.map((host) => {
                          const item = row.byHost.get(host.id)
                          if (!host.overview || !item) {
                            return (
                              <td
                                key={host.id}
                                className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                              >
                                —
                              </td>
                            )
                          }
                          if (!item.applicable) {
                            return (
                              <td
                                key={host.id}
                                title={`仅适用于 ${item.platforms?.join(" / ") ?? "其他系统"}`}
                                className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                              >
                                不适用
                              </td>
                            )
                          }
                          if (item.installed) {
                            return (
                              <td
                                key={host.id}
                                title={item.path ?? undefined}
                                className={MATRIX_CELL_CLASS}
                              >
                                <div className="flex items-center gap-1">
                                  <CheckCircle2
                                    className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                                    aria-hidden="true"
                                  />
                                  <span className="font-mono">
                                    {item.version ?? "已安装"}
                                  </span>
                                </div>
                              </td>
                            )
                          }

                          const key = `${host.id}:${item.id}`
                          const installing = installingKeys.has(key)
                          return (
                            <td key={host.id} className={MATRIX_CELL_CLASS}>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary">缺失</Badge>
                                {item.installable ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={installing}
                                    title={item.installCommand ?? undefined}
                                    onClick={() =>
                                      void handleInstallOnHost(host, item)
                                    }
                                  >
                                    {installing ? (
                                      <Spinner
                                        decorative
                                        className="size-3"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Download
                                        className="size-3"
                                        aria-hidden="true"
                                      />
                                    )}
                                    {installing ? "安装中" : "安装"}
                                  </Button>
                                ) : (
                                  <span
                                    className="text-[11px] text-muted-foreground"
                                    title={item.installNote ?? undefined}
                                  >
                                    手动
                                  </span>
                                )}
                              </div>
                            </td>
                          )
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
