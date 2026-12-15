import type { AppEntry } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import { Card, CardContent } from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@web/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@web/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  AppWindow,
  FolderOpen,
  Package,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { useApps } from "./queries"

type SourceFilter = "all" | AppEntry["source"]

const SOURCE_LABELS: Record<AppEntry["source"], string> = {
  applications: "应用程序",
  user: "用户应用",
  system: "系统应用",
  package: "软件包",
}

const FILTER_LABELS: Record<SourceFilter, string> = {
  all: "全部来源",
  applications: "应用程序",
  user: "用户应用",
  system: "系统应用",
  package: "软件包",
}

export const AppsPage = () => {
  const { query, uninstallMutation, revealMutation, refresh } = useApps()
  const [keyword, setKeyword] = useState("")
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all")
  const [pending, setPending] = useState<AppEntry | null>(null)
  const [visibleCount, setVisibleCount] = useState(100)

  const data = query.data
  const entries = useMemo(() => data?.entries ?? [], [data])
  const filtered = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    return entries.filter((entry) => {
      if (sourceFilter !== "all" && entry.source !== sourceFilter) return false
      if (!needle) return true
      return [
        entry.name,
        entry.path,
        entry.bundleId ?? "",
        entry.version ?? "",
        entry.description ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    })
  }, [entries, keyword, sourceFilter])

  const visible = filtered.slice(0, visibleCount)
  const remaining = filtered.length - visible.length

  const confirmUninstall = () => {
    if (!pending) return
    uninstallMutation.mutate({ id: pending.id })
    setPending(null)
  }

  const busy = uninstallMutation.isPending || revealMutation.isPending

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <AppWindow className="size-4" />
          <PageHeader title="应用管理" loading={query.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? <Badge variant="secondary">{data.backend}</Badge> : null}
            <Button
              size="sm"
              variant="outline"
              onClick={refresh}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={query.isFetching ? "animate-spin" : undefined}
              />
              刷新
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="h-8 w-full sm:w-72">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="搜索应用"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索名称 / 标识 / 路径 / 描述"
            />
          </InputGroup>
          <Select
            value={sourceFilter}
            onValueChange={(value) => setSourceFilter(value as SourceFilter)}
          >
            <SelectTrigger aria-label="按来源筛选" className="w-40">
              <SelectValue>{FILTER_LABELS[sourceFilter]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(FILTER_LABELS) as SourceFilter[]).map((key) => (
                <SelectItem key={key} value={key}>
                  {FILTER_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">
            共 {entries.length} 项，显示 {filtered.length} 项
            {data?.platform === "linux" ? "（Linux 按安装的软件包管理）" : ""}
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {query.isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 6 }, (_, index) => `skeleton-${index}`).map(
              (key) => (
                <Skeleton key={key} className="h-16 w-full" />
              )
            )}
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>读取应用列表失败</AlertTitle>
            <AlertDescription>
              <div className="flex flex-wrap items-center gap-2">
                <span>{query.error.message}</span>
                <Button size="sm" variant="outline" onClick={refresh}>
                  重试
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {data?.note ? (
              <Alert>
                <TriangleAlert />
                <AlertTitle>提示</AlertTitle>
                <AlertDescription>{data.note}</AlertDescription>
              </Alert>
            ) : null}

            {filtered.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>
                    {entries.length === 0 ? "没有找到应用" : "没有匹配的应用"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {entries.length === 0
                      ? "当前系统没有可展示的应用或软件包。"
                      : "请调整搜索词或来源筛选条件。"}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Card className="min-w-0">
                <CardContent className="divide-y p-0">
                  {visible.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                          {entry.kind === "macos-app" ? (
                            <AppWindow className="size-4" />
                          ) : (
                            <Package className="size-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="break-all text-sm font-medium">
                              {entry.name}
                            </span>
                            {entry.version ? (
                              <Badge variant="outline" className="font-mono">
                                {entry.version}
                              </Badge>
                            ) : null}
                            <Badge variant="secondary">
                              {SOURCE_LABELS[entry.source]}
                            </Badge>
                            {!entry.deletable ? (
                              <Badge variant="outline">仅查看</Badge>
                            ) : null}
                          </div>
                          {entry.description ? (
                            <p className="mt-0.5 break-words text-xs text-muted-foreground">
                              {entry.description}
                            </p>
                          ) : null}
                          <div className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                            {entry.bundleId ?? entry.path}
                            {entry.sizeBytes !== null
                              ? ` · ${formatBytes(entry.sizeBytes)}`
                              : ""}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2 md:pl-3">
                        {entry.kind === "macos-app" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              revealMutation.mutate({ id: entry.id })
                            }
                          >
                            <FolderOpen />
                            在访达中显示
                          </Button>
                        ) : null}
                        {entry.deletable ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setPending(entry)}
                          >
                            <Trash2 />
                            {entry.kind === "macos-app" ? "移到废纸篓" : "卸载"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {remaining > 0 ? (
                    <div className="flex justify-center px-4 py-3">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setVisibleCount((count) => count + 100)}
                      >
                        显示更多（剩余 {remaining} 项）
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === "macos-app" ? "卸载应用" : "卸载软件包"}：
              {pending?.name}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "macos-app"
                ? `将把 ${pending?.path} 整个应用包移到废纸篓（可在废纸篓中恢复），不会删除用户数据文件。`
                : `将调用系统包管理器卸载软件包 ${pending?.path}，其依赖或相关服务可能受到影响，且无法通过本页面一键恢复。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={uninstallMutation.isPending}
              onClick={confirmUninstall}
            >
              {uninstallMutation.isPending
                ? "卸载中…"
                : pending?.kind === "macos-app"
                  ? "确认移到废纸篓"
                  : "确认卸载"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
