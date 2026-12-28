import { CopyButton } from "@freewind-ui/components/copy-button"
import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type {
  SoftwareRepoItem,
  SoftwareRepoPlatform,
} from "@shared/api-contract"
import {
  buildSoftwareRepoDownloadUrl,
  getActiveHostId,
} from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import {
  Download,
  FileArchive,
  Laptop,
  Package,
  Search,
  Smartphone,
  Terminal,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { useSoftwareRepoQuery } from "./queries"

const renderPlatformIcon = (platformKey: string) => {
  if (platformKey.startsWith("android")) {
    return <Smartphone className="size-4 shrink-0" aria-hidden="true" />
  }
  if (platformKey.startsWith("linux")) {
    return <Terminal className="size-4 shrink-0" aria-hidden="true" />
  }
  return <Laptop className="size-4 shrink-0" aria-hidden="true" />
}

const formatMtime = (ts: number): string =>
  new Date(ts).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })

const buildAbsoluteDownloadUrl = (
  relativePath: string,
  hostId: string
): string => {
  const rel = buildSoftwareRepoDownloadUrl(relativePath, hostId)
  if (typeof window === "undefined") return rel
  return new URL(rel, window.location.origin).href
}

const groupPlatformItems = (
  items: SoftwareRepoItem[]
): { group: string; items: SoftwareRepoItem[] }[] => {
  const order: string[] = []
  const map = new Map<string, SoftwareRepoItem[]>()
  for (const item of items) {
    const key = item.group
    if (!map.has(key)) {
      order.push(key)
      map.set(key, [])
    }
    map.get(key)?.push(item)
  }
  return order.map((group) => ({ group, items: map.get(group) ?? [] }))
}

export const SoftwareRepoPage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const hostId = getActiveHostId()
  const repoQuery = useSoftwareRepoQuery()
  const [selectedPlatform, setSelectedPlatform] = useState<string>("all")
  const [keyword, setKeyword] = useState("")

  const overview = repoQuery.data
  const platforms = overview?.platforms ?? []

  const activePlatformKey = useMemo(() => {
    if (selectedPlatform === "all") return "all"
    return platforms.some((p) => p.key === selectedPlatform)
      ? selectedPlatform
      : "all"
  }, [platforms, selectedPlatform])

  const filteredPlatforms = useMemo<SoftwareRepoPlatform[]>(() => {
    const needle = keyword.trim().toLowerCase()
    const target =
      activePlatformKey === "all"
        ? platforms
        : platforms.filter((p) => p.key === activePlatformKey)

    if (!needle) return target
    return target
      .map((platform) => {
        const items = platform.items.filter((item) =>
          `${platform.key} ${platform.label} ${item.group} ${item.name} ${item.relativePath}`
            .toLowerCase()
            .includes(needle)
        )
        return {
          ...platform,
          items,
          fileCount: items.length,
          totalBytes: items.reduce((sum, i) => sum + i.sizeBytes, 0),
        }
      })
      .filter((platform) => platform.items.length > 0)
  }, [platforms, activePlatformKey, keyword])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Package className="size-4 shrink-0" aria-hidden="true" />
          <PageHeader title="软件仓库" loading={repoQuery.isLoading} />
          {overview?.available ? (
            <Badge variant="secondary" className="text-xs">
              {overview.totalFiles} 个文件 · {formatBytes(overview.totalBytes)}
            </Badge>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {overview?.available && overview.hasSha256Sums ? (
              <Button
                size="sm"
                variant="outline"
                render={
                  <a
                    href={buildSoftwareRepoDownloadUrl("SHA256SUMS", hostId)}
                    download="SHA256SUMS"
                  />
                }
              >
                <FileArchive className="size-3.5" aria-hidden="true" />
                SHA256SUMS
              </Button>
            ) : null}
            <RefreshButton
              onRefresh={() => void repoQuery.refetch()}
              loading={repoQuery.isFetching}
              disabled={repoQuery.isFetching}
            />
          </div>
        </div>

        {overview?.available && platforms.length > 0 ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 overflow-x-auto pb-0.5 sm:pb-0">
              <Tabs
                value={activePlatformKey}
                onValueChange={(value) => setSelectedPlatform(String(value))}
              >
                <TabsList>
                  <TabsTrigger value="all">
                    全部 ({overview.totalFiles})
                  </TabsTrigger>
                  {platforms.map((platform) => (
                    <TabsTrigger key={platform.key} value={platform.key}>
                      {platform.label} ({platform.fileCount})
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>

            <Input
              startAddon={<Search aria-hidden="true" />}
              className="h-8 w-full sm:ml-auto sm:w-64"
              aria-label="搜索软件安装包"
              autoFocus={autoFocusSearch}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索文件名 / 平台 / google"
            />
          </div>
        ) : null}
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {repoQuery.isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : repoQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" aria-hidden="true" />
            <AlertTitle>读取软件仓库失败</AlertTitle>
            <AlertDescription>
              {describeError(repoQuery.error)}
            </AlertDescription>
          </Alert>
        ) : !overview?.available ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>当前主机未挂载软件仓库</EmptyTitle>
              <EmptyDescription>
                {overview?.message ??
                  "请切换到已挂载 /mnt/1T-soft/software 的主机（如 router）查看。"}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : filteredPlatforms.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>暂无匹配安装包</EmptyTitle>
              <EmptyDescription>
                {keyword.trim()
                  ? "试试更换搜索关键词或切换到「全部」。"
                  : `仓库目录 ${overview.rootDir} 中暂无文件。`}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          filteredPlatforms.map((platform) => {
            const groups = groupPlatformItems(platform.items)
            return (
              <Card key={platform.key} size="sm" className="min-w-0">
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderPlatformIcon(platform.key)}
                    <CardTitle>{platform.label}</CardTitle>
                    <Badge variant="outline" className="text-xs">
                      {platform.key}
                    </Badge>
                    <Badge variant="secondary" className="ml-auto text-xs">
                      {platform.fileCount} 项 ·{" "}
                      {formatBytes(platform.totalBytes)}
                    </Badge>
                  </div>
                  <CardDescription>{platform.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {groups.map((section) => (
                    <div key={section.group || "root"} className="min-w-0">
                      {groups.length > 1 || section.group ? (
                        <div className="mb-2 flex items-center gap-2">
                          <Badge variant="outline" className="text-xs">
                            {section.group || "基础安装包"}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {section.items.length} 项
                          </span>
                        </div>
                      ) : null}

                      <div className="divide-y rounded-md border">
                        {section.items.map((item) => {
                          const downloadHref = buildSoftwareRepoDownloadUrl(
                            item.relativePath,
                            hostId
                          )
                          const fullUrl = buildAbsoluteDownloadUrl(
                            item.relativePath,
                            hostId
                          )
                          return (
                            <div
                              key={item.relativePath}
                              className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-mono text-xs font-medium sm:text-sm">
                                  {item.name}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                  <span>{formatBytes(item.sizeBytes)}</span>
                                  <span>{formatMtime(item.modifiedAt)}</span>
                                  {item.group ? (
                                    <span className="font-mono">
                                      {item.relativePath}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <CopyButton value={fullUrl} />
                                <Button
                                  size="sm"
                                  variant="outline"
                                  render={
                                    <a
                                      href={downloadHref}
                                      download={item.name}
                                    />
                                  }
                                >
                                  <Download
                                    className="size-3.5"
                                    aria-hidden="true"
                                  />
                                  下载
                                </Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )
          })
        )}
      </main>
    </div>
  )
}
