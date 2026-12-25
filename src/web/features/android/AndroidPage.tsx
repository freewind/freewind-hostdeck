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
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { formatBytes } from "@shared/format"
import { useQueryClient } from "@tanstack/react-query"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { useUrlTab } from "@web/hooks/use-url-tab"
import {
  CheckCircle2,
  Cpu,
  Layers,
  Play,
  Power,
  Smartphone,
  XCircle,
} from "lucide-react"
import { AvdTab } from "./AvdTab"
import {
  androidKeys,
  useAndroidAvdAction,
  useAndroidOverview,
  useAndroidRedroidVmAction,
  useStartRedroidContainer,
} from "./queries"
import { RedroidTab } from "./RedroidTab"

const ANDROID_TABS = ["overview", "avd", "redroid"] as const
type AndroidTab = (typeof ANDROID_TABS)[number]

const ToolPill = ({ label, ok }: { label: string; ok: boolean }) => (
  <Badge variant={ok ? "default" : "outline"} className="gap-1">
    {ok ? (
      <CheckCircle2 className="size-3" />
    ) : (
      <XCircle className="size-3 text-muted-foreground" />
    )}
    {label}
  </Badge>
)

export const AndroidPage = () => {
  const { tab, selectTab } = useUrlTab<AndroidTab>(
    "androidTab",
    ANDROID_TABS,
    "overview"
  )
  const qc = useQueryClient()
  const overview = useAndroidOverview()
  const avdAction = useAndroidAvdAction()
  const vmAction = useAndroidRedroidVmAction()
  const startRedroid = useStartRedroidContainer()

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: androidKeys.all })
  }

  const data = overview.data

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Smartphone className="size-4" />
        <PageHeader title="Android 虚拟化" loading={overview.isPending} />
        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            onRefresh={() => void refreshAll()}
            refreshing={overview.isFetching}
            disabled={overview.isFetching}
          />
        </div>
      </header>
      <Separator />
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <Tabs
          value={tab}
          onValueChange={(next) => selectTab(next as AndroidTab)}
          className="flex flex-col gap-3"
        >
          <TabsList className="w-fit">
            <TabsTrigger value="overview">总览</TabsTrigger>
            <TabsTrigger value="avd">AVD 模拟器</TabsTrigger>
            <TabsTrigger value="redroid">Redroid 容器</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="flex flex-col gap-3">
            {overview.error ? (
              <Alert variant="destructive">
                <AlertTitle>读取 Android 虚拟化总览失败</AlertTitle>
                <AlertDescription>{overview.error.message}</AlertDescription>
              </Alert>
            ) : null}

            {overview.isPending ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <Skeleton className="h-32 lg:col-span-2" />
                <Skeleton className="h-44" />
                <Skeleton className="h-44" />
              </div>
            ) : data ? (
              <>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Cpu className="size-4" />
                      宿主机虚拟化与工具链
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-2">
                      <ToolPill label="kern.hv_support" ok={data.hvSupport} />
                      <ToolPill
                        label="Hypervisor 加速"
                        ok={data.accelAvailable}
                      />
                      <ToolPill label="emulator" ok={data.tools.emulator} />
                      <ToolPill label="adb" ok={data.tools.adb} />
                      <ToolPill label="avdmanager" ok={data.tools.avdmanager} />
                      <ToolPill label="limactl" ok={data.tools.limactl} />
                      <ToolPill label="scrcpy" ok={data.tools.scrcpy} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {data.accelDetail} · 更新于{" "}
                      {new Date(data.sampledAt).toLocaleString()}
                    </p>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-base">
                          方案一：Android Emulator (AVD)
                        </CardTitle>
                        <Badge
                          variant={
                            data.avdSummary.running > 0
                              ? "default"
                              : "secondary"
                          }
                        >
                          运行 {data.avdSummary.running} /{" "}
                          {data.avdSummary.total}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 text-sm">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          API 版本：
                          {data.avdSummary.apiLevels.length > 0
                            ? data.avdSummary.apiLevels.join(", ")
                            : "—"}
                        </span>
                        <span>
                          配置内存：{data.avdSummary.ramRangeMb ?? "—"}
                        </span>
                        <span>
                          加速：{data.accelAvailable ? "可用" : "不可用"}
                        </span>
                      </div>
                      <div className="text-xs">
                        当前 RSS 合计：
                        <span className="font-medium">
                          {data.avdSummary.totalRssBytes > 0
                            ? formatBytes(data.avdSummary.totalRssBytes)
                            : "0 B"}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={avdAction.isPending}
                          onClick={() => avdAction.mutate({ action: "dual" })}
                        >
                          <Layers />
                          一键双开
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => selectTab("avd")}
                        >
                          进入 AVD 管理
                        </Button>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-base">
                          方案二：Lima (vz) + Redroid
                        </CardTitle>
                        <Badge
                          variant={
                            data.redroidSummary.vmRunning
                              ? "default"
                              : "secondary"
                          }
                        >
                          {data.redroidSummary.vmRunning
                            ? `运行 ${data.redroidSummary.runningContainers} / ${data.redroidSummary.totalContainers}`
                            : "VM 已停止"}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 text-sm">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-mono">
                          镜像：
                          {data.redroidSummary.imageInstalled
                            ? data.redroidSummary.imageName
                            : `${data.redroidSummary.imageName}（未拉取）`}
                        </span>
                        <span>VM：{data.redroidSummary.cpus ?? "—"} 核</span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <span>
                          binderfs：
                          {data.redroidSummary.binderReady ? "就绪" : "—"}
                        </span>
                        <span>
                          Docker：
                          {data.redroidSummary.dockerReady ? "就绪" : "—"}
                        </span>
                        {data.redroidSummary.memoryUsedBytes !== null &&
                        data.redroidSummary.memoryTotalBytes ? (
                          <span>
                            VM 内存：
                            {formatBytes(data.redroidSummary.memoryUsedBytes)} /{" "}
                            {formatBytes(data.redroidSummary.memoryTotalBytes)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={
                            vmAction.isPending || startRedroid.isPending
                          }
                          onClick={() =>
                            startRedroid.mutate({
                              id: 1,
                              width: 720,
                              height: 1280,
                              dpi: 320,
                            })
                          }
                        >
                          <Play />
                          启动 redroid-1
                        </Button>
                        {data.redroidSummary.vmRunning ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={vmAction.isPending}
                            onClick={() => vmAction.mutate("stop")}
                          >
                            <Power />
                            停止 VM
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => selectTab("redroid")}
                        >
                          进入容器管理
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </>
            ) : null}
          </TabsContent>

          <TabsContent value="avd">
            <AvdTab />
          </TabsContent>

          <TabsContent value="redroid">
            <RedroidTab />
          </TabsContent>
        </Tabs>
      </div>
    </main>
  )
}
