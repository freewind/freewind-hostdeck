import { PageHeader } from "@freewind-ui/components/page-header"
import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type {
  StoreApp,
  StoreAppKind,
  StoreLocalInstallState,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import {
  AppWindow,
  ArrowDownToLine,
  ExternalLink,
  Globe,
  Plus,
  Search,
  Settings,
  Smartphone,
  Store,
  Terminal,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { useStore } from "./queries"
import { AddWebAppDialog, StoreSettingsDialog } from "./StoreDialogs"

type StoreTab = "compatible" | "all" | "web"

const KIND_LABELS: Record<StoreAppKind, string> = {
  "macos-app": "macOS",
  "android-apk": "Android",
  cli: "CLI",
  web: "Web",
}

const renderKindIcon = (kind: StoreAppKind) => {
  switch (kind) {
    case "macos-app":
      return <AppWindow className="size-4" aria-hidden="true" />
    case "android-apk":
      return <Smartphone className="size-4" aria-hidden="true" />
    case "cli":
      return <Terminal className="size-4" aria-hidden="true" />
    case "web":
      return <Globe className="size-4" aria-hidden="true" />
  }
}

export const StorePage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const {
    catalogQuery,
    localStatusQuery,
    refreshAll,
    updateConfigMutation,
    upsertAppMutation,
    deleteAppMutation,
    installMutation,
  } = useStore()

  const [tab, setTab] = useState<StoreTab>("compatible")
  const [keyword, setKeyword] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [addWebOpen, setAddWebOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<StoreApp | null>(null)
  const [installingAppId, setInstallingAppId] = useState<string | null>(null)

  const catalog = catalogQuery.data
  const localStatus = localStatusQuery.data
  const isSource = catalog?.sourceMode === "local"

  const localMap = useMemo(() => {
    const map = new Map<string, StoreLocalInstallState>()
    for (const item of localStatus?.items ?? []) {
      map.set(item.appId, item)
    }
    return map
  }, [localStatus])

  const updatableCount = useMemo(
    () => (localStatus?.items ?? []).filter((item) => item.hasUpdate).length,
    [localStatus]
  )

  const filteredApps = useMemo(() => {
    const apps = catalog?.apps ?? []
    const needle = keyword.trim().toLowerCase()
    return apps.filter((app) => {
      if (tab === "web" && app.kind !== "web") return false
      if (tab === "compatible") {
        if (app.kind === "web") {
          // Web 入口默认在所有设备上都可见
        } else {
          const state = localMap.get(app.id)
          if (!state?.latestRelease && !state?.installed) return false
        }
      }
      if (!needle) return true
      return [
        app.name,
        app.id,
        app.description,
        app.bundleId ?? "",
        app.packageName ?? "",
        app.cliName ?? "",
        app.webUrl ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    })
  }, [catalog, tab, keyword, localMap])

  const handleInstall = (app: StoreApp, releaseId: string): void => {
    setInstallingAppId(app.id)
    installMutation.mutate(
      { appId: app.id, releaseId, relaunch: app.kind === "macos-app" },
      { onSettled: () => setInstallingAppId(null) }
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Store className="size-4" />
          <PageHeader title="应用商店" loading={catalogQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {catalog ? (
              <Badge
                variant={
                  catalog.sourceMode === "unconfigured"
                    ? "outline"
                    : "secondary"
                }
              >
                {catalog.sourceMode === "local"
                  ? "源站"
                  : catalog.sourceMode === "remote"
                    ? "远程源"
                    : "未配置"}
              </Badge>
            ) : null}
            {isSource ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAddWebOpen(true)}
              >
                <Plus className="size-3.5" />
                Web 入口
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="size-3.5" />
              设置
            </Button>
            <RefreshButton
              onRefresh={refreshAll}
              loading={catalogQuery.isFetching || localStatusQuery.isFetching}
              disabled={catalogQuery.isFetching}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as StoreTab)}
          >
            <TabsList>
              <TabsTrigger value="compatible">本机适配</TabsTrigger>
              <TabsTrigger value="all">全部应用</TabsTrigger>
              <TabsTrigger value="web">Web 入口</TabsTrigger>
            </TabsList>
          </Tabs>

          <Input
            startAddon={<Search aria-hidden="true" />}
            className="h-8 w-full sm:w-64"
            aria-label="搜索商店应用"
            autoFocus={autoFocusSearch}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索名称 / ID / 包名"
          />

          {localStatus ? (
            <Badge variant="outline" className="ml-auto">
              {localStatus.platform}/{localStatus.arch}
            </Badge>
          ) : null}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {catalog?.storageStatus?.message ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>存储状态异常</AlertTitle>
            <AlertDescription>{catalog.storageStatus.message}</AlertDescription>
          </Alert>
        ) : null}

        {updatableCount > 0 ? (
          <Alert>
            <ArrowDownToLine className="size-4" />
            <AlertTitle>发现 {updatableCount} 个可更新应用</AlertTitle>
            <AlertDescription>
              已对比当前主机的已安装版本与商店源站最新版本，点击对应卡片的「更新」即可升级。
            </AlertDescription>
          </Alert>
        ) : null}

        {catalogQuery.isLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : catalogQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>读取应用商店失败</AlertTitle>
            <AlertDescription>
              {catalogQuery.error instanceof Error
                ? catalogQuery.error.message
                : String(catalogQuery.error)}
            </AlertDescription>
          </Alert>
        ) : catalog?.sourceMode === "unconfigured" ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>尚未配置应用商店源站</EmptyTitle>
              <EmptyDescription>
                在 router 上打开「本机作为商店源站」并设置目录（如
                /mnt/1T-soft/freewind-appstore）；其他电脑与手机填入源站地址（如
                http://192.168.1.2:51510）。
              </EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => setSettingsOpen(true)}>打开设置</Button>
          </Empty>
        ) : filteredApps.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>暂无匹配应用</EmptyTitle>
              <EmptyDescription>
                {tab === "compatible"
                  ? "当前平台暂无已发布应用，可切换到「全部应用」查看或使用发布脚本上传。"
                  : "尝试更换搜索关键词或发布新应用。"}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {filteredApps.map((app) => {
              const state = localMap.get(app.id)
              const latest = state?.latestRelease ?? app.releases[0] ?? null
              const latestRelease = state?.latestRelease ?? null
              const canInstallHere = Boolean(
                app.kind !== "web" &&
                  latestRelease &&
                  localStatus &&
                  latestRelease.platform === localStatus.platform
              )
              const isBusy = installingAppId === app.id

              return (
                <Card key={app.id}>
                  <CardContent className="flex flex-col gap-3 p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-subtle/40">
                        {renderKindIcon(app.kind)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-medium">
                            {app.name}
                          </span>
                          <Badge variant="outline">
                            {KIND_LABELS[app.kind]}
                          </Badge>
                          {app.kind !== "web" && state ? (
                            state.hasUpdate ? (
                              <Badge>可更新</Badge>
                            ) : state.installed ? (
                              <Badge variant="secondary">已安装</Badge>
                            ) : (
                              <Badge variant="outline">未安装</Badge>
                            )
                          ) : null}
                        </div>
                        <p className="text-muted-foreground mt-0.5 truncate text-xs">
                          {app.bundleId ??
                            app.packageName ??
                            app.cliName ??
                            app.webUrl ??
                            app.id}
                        </p>
                      </div>
                    </div>

                    {app.description ? (
                      <p className="text-muted-foreground text-sm">
                        {app.description}
                      </p>
                    ) : null}

                    {app.kind !== "web" && latest ? (
                      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span>最新 {latest.version}</span>
                        {state?.installed && state.installedVersion ? (
                          <span>当前 {state.installedVersion}</span>
                        ) : null}
                        <span>{formatBytes(latest.sizeBytes)}</span>
                        <span>
                          {latest.platform}/{latest.arch}
                        </span>
                      </div>
                    ) : null}

                    {latest?.notes ? (
                      <p className="rounded bg-subtle/50 px-2.5 py-1.5 text-xs">
                        {latest.notes}
                      </p>
                    ) : null}

                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                      {app.kind === "web" && app.webUrl ? (
                        <Button
                          size="sm"
                          render={
                            <a
                              href={app.webUrl}
                              target="_blank"
                              rel="noreferrer"
                            />
                          }
                        >
                          <ExternalLink className="size-3.5" />
                          打开
                        </Button>
                      ) : canInstallHere && latestRelease ? (
                        <Button
                          size="sm"
                          variant={
                            state?.installed && !state.hasUpdate
                              ? "outline"
                              : "default"
                          }
                          disabled={isBusy || installMutation.isPending}
                          onClick={() => handleInstall(app, latestRelease.id)}
                        >
                          <ArrowDownToLine className="size-3.5" />
                          {isBusy
                            ? "安装中…"
                            : state?.hasUpdate
                              ? "更新"
                              : state?.installed
                                ? "重装"
                                : "安装"}
                        </Button>
                      ) : latest ? (
                        <Badge variant="outline">
                          共 {app.releases.length} 个版本
                        </Badge>
                      ) : null}

                      {isSource ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-auto text-destructive"
                          onClick={() => setPendingDelete(app)}
                          aria-label={`删除 ${app.name}`}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      <StoreSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={catalog?.config}
        storageStatus={catalog?.storageStatus ?? null}
        saving={updateConfigMutation.isPending}
        onSave={(input) => updateConfigMutation.mutate(input)}
      />

      <AddWebAppDialog
        open={addWebOpen}
        onOpenChange={setAddWebOpen}
        saving={upsertAppMutation.isPending}
        onSave={(input) => upsertAppMutation.mutate(input)}
      />

      <ConfirmMenu
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        actionLabel={`删除 ${pendingDelete?.name ?? ""}`}
        variant="destructive"
        busy={deleteAppMutation.isPending}
        onConfirm={() => {
          if (!pendingDelete) return
          deleteAppMutation.mutate(pendingDelete.id)
          setPendingDelete(null)
        }}
      />
    </div>
  )
}
