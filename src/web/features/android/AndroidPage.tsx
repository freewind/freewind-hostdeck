import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { getActiveHostId, subscribeActiveHostId } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useHostsQuery } from "@web/features/hosts/queries"
import { useUrlTab } from "@web/hooks/use-url-tab"
import { Smartphone } from "lucide-react"
import { useSyncExternalStore } from "react"
import { ActionsTab } from "./ActionsTab"
import { ADB_TOOL_TABS, AdbTab, type AdbToolTab } from "./AdbTab"
import { AvdTab } from "./AvdTab"
import { ColimaTab } from "./ColimaTab"
import { OverviewTab } from "./OverviewTab"
import { androidKeys, useAndroidOverview } from "./queries"
import { RedroidTab } from "./RedroidTab"
import { ScrcpyTab } from "./ScrcpyTab"

const ANDROID_TABS = [
  "overview",
  "actions",
  "adb",
  "scrcpy",
  "avd",
  "redroid",
  "docker",
] as const
type AndroidTab = (typeof ANDROID_TABS)[number]

export const AndroidPage = ({
  onOpenNapcat,
}: {
  onOpenNapcat?: (instance?: string) => void
}) => {
  const { tab, selectTab } = useUrlTab<AndroidTab>(
    "androidTab",
    ANDROID_TABS,
    "overview"
  )
  const search = useSearch({ strict: false }) as Record<
    string,
    string | undefined
  >
  const navigate = useNavigate()
  const selectedSerial = search.androidSerial ?? null
  const selectedAdbTool: AdbToolTab = ADB_TOOL_TABS.includes(
    search.androidTool as AdbToolTab
  )
    ? (search.androidTool as AdbToolTab)
    : "control"

  const setTargetSerial = (
    serial: string | null,
    nextTab?: AndroidTab,
    nextTool?: AdbToolTab
  ) => {
    void navigate({
      to: ".",
      search: (prev: Record<string, string | undefined>) => ({
        ...prev,
        androidSerial: serial ?? undefined,
        ...(nextTab
          ? {
              androidTab: nextTab === "overview" ? undefined : nextTab,
              androidTool:
                nextTab === "adb"
                  ? nextTool && nextTool !== "control"
                    ? nextTool
                    : undefined
                  : undefined,
            }
          : {}),
      }),
    })
  }

  const setAdbTool = (nextTool: AdbToolTab) => {
    void navigate({
      to: ".",
      search: (prev: Record<string, string | undefined>) => ({
        ...prev,
        androidTool: nextTool === "control" ? undefined : nextTool,
      }),
    })
  }

  const activeHostId = useSyncExternalStore(
    subscribeActiveHostId,
    getActiveHostId,
    getActiveHostId
  )
  const hostsQuery = useHostsQuery(true)
  const overviewQuery = useAndroidOverview()
  const isAndroidNode = overviewQuery.data?.platform === "android"
  const hostToolsReady =
    activeHostId === LOCAL_HOST_ID || overviewQuery.data !== undefined
  const activeRemoteHost =
    activeHostId !== LOCAL_HOST_ID
      ? (hostsQuery.data?.hosts.find((item) => item.id === activeHostId) ??
        null)
      : null
  // Android 节点自身不运行 scrcpy/AVD/Redroid；切到手机节点时将 scrcpy 操作路由到主控端宿主机。
  const scrcpyHostId = isAndroidNode ? LOCAL_HOST_ID : undefined
  const scrcpyHostName = isAndroidNode
    ? (hostsQuery.data?.local.displayName ?? "主控端")
    : null
  const targetHostAdbAddress =
    isAndroidNode && activeRemoteHost ? `${activeRemoteHost.host}:5555` : null
  const visibleTab =
    isAndroidNode &&
    (tab === "actions" ||
      tab === "avd" ||
      tab === "redroid" ||
      tab === "docker")
      ? "overview"
      : tab

  const qc = useQueryClient()
  const fetchingCount = useIsFetching({ queryKey: androidKeys.all })

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: androidKeys.all })
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Smartphone className="size-4" />
        <PageHeader title="Android 设备" />
        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            onRefresh={() => void refreshAll()}
            loading={fetchingCount > 0}
            disabled={fetchingCount > 0}
          />
        </div>
      </header>
      <Separator />
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <Tabs
          value={visibleTab}
          onValueChange={(next) => selectTab(next as AndroidTab)}
          className="flex flex-col gap-3"
        >
          <div className="w-full overflow-x-auto">
            <TabsList className="w-fit">
              <TabsTrigger value="overview">总览</TabsTrigger>
              {!isAndroidNode ? (
                <TabsTrigger value="actions">快捷动作</TabsTrigger>
              ) : null}
              <TabsTrigger value="adb">ADB</TabsTrigger>
              <TabsTrigger value="scrcpy">scrcpy</TabsTrigger>
              {!isAndroidNode ? (
                <>
                  <TabsTrigger value="avd">AVD</TabsTrigger>
                  <TabsTrigger value="redroid">Redroid</TabsTrigger>
                  <TabsTrigger value="docker">Docker</TabsTrigger>
                </>
              ) : null}
            </TabsList>
          </div>

          <TabsContent value="overview">
            <OverviewTab
              isAndroidNode={isAndroidNode}
              hostToolsReady={hostToolsReady}
              scrcpyHostId={scrcpyHostId}
              targetHostAdbAddress={targetHostAdbAddress}
              onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
              onOpenApps={(serial) => setTargetSerial(serial, "adb", "apps")}
              onOpenScrcpy={(serial) => setTargetSerial(serial, "scrcpy")}
              onOpenTab={(next) => selectTab(next)}
              onOpenNapcat={onOpenNapcat}
            />
          </TabsContent>

          {!isAndroidNode ? (
            <TabsContent value="actions">
              <ActionsTab
                onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
                onOpenScrcpy={(serial) => setTargetSerial(serial, "scrcpy")}
              />
            </TabsContent>
          ) : null}

          <TabsContent value="adb">
            <AdbTab
              selectedSerial={selectedSerial}
              directNode={isAndroidNode}
              toolTab={selectedAdbTool}
              onToolTabChange={setAdbTool}
              onSelectSerial={(serial) => setTargetSerial(serial)}
              onOpenScrcpy={(serial) =>
                setTargetSerial(targetHostAdbAddress ?? serial, "scrcpy")
              }
            />
          </TabsContent>

          <TabsContent value="scrcpy">
            <ScrcpyTab
              selectedSerial={selectedSerial}
              scrcpyHostId={scrcpyHostId}
              scrcpyHostName={scrcpyHostName}
              targetHostAdbAddress={targetHostAdbAddress}
              onSelectSerial={(serial) => setTargetSerial(serial)}
              onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
            />
          </TabsContent>

          {!isAndroidNode ? (
            <>
              <TabsContent value="avd">
                <AvdTab
                  onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
                  onOpenScrcpy={(serial) => setTargetSerial(serial, "scrcpy")}
                />
              </TabsContent>

              <TabsContent value="redroid">
                <RedroidTab
                  onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
                  onOpenScrcpy={(serial) => setTargetSerial(serial, "scrcpy")}
                />
              </TabsContent>

              <TabsContent value="docker">
                <ColimaTab onOpenNapcat={onOpenNapcat} />
              </TabsContent>
            </>
          ) : null}
        </Tabs>
      </div>
    </main>
  )
}
