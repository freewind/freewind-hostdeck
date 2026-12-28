import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type { IosDeviceProbeResult } from "@shared/api-contract"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useUrlTab } from "@web/hooks/use-url-tab"
import { TabletSmartphone } from "lucide-react"
import { useState } from "react"
import { AppsTab } from "./AppsTab"
import { ControlTab } from "./ControlTab"
import { FilesTab } from "./FilesTab"
import { NetworkTab } from "./NetworkTab"
import { OverviewTab } from "./OverviewTab"
import { iosKeys, useIosDevices } from "./queries"
import { ScreenTab } from "./ScreenTab"
import { SystemTab } from "./SystemTab"
import { TerminalTab } from "./TerminalTab"

const IOS_TABS = [
  "overview",
  "screen",
  "control",
  "apps",
  "system",
  "network",
  "files",
  "terminal",
] as const
type IosTab = (typeof IOS_TABS)[number]

export const IosPage = () => {
  const { tab, selectTab } = useUrlTab<IosTab>("iosTab", IOS_TABS, "overview")
  const search = useSearch({ strict: false }) as Record<
    string,
    string | undefined
  >
  const navigate = useNavigate()
  const qc = useQueryClient()
  const fetchingCount = useIsFetching({ queryKey: iosKeys.all })

  const devicesQuery = useIosDevices()
  const devices = devicesQuery.data?.devices ?? []
  const selectedDeviceId = search.iosDevice ?? null
  const selectedDevice =
    devices.find((d) => d.id === selectedDeviceId) ?? devices[0] ?? null

  const [probeMap, setProbeMap] = useState<
    Record<string, IosDeviceProbeResult>
  >({})
  const [filesPath, setFilesPath] = useState("/var/mobile")

  const selectDevice = (id: string) => {
    void navigate({
      to: ".",
      search: (prev: Record<string, string | undefined>) => ({
        ...prev,
        iosDevice: id,
      }),
    })
  }

  const handleProbeResults = (results: IosDeviceProbeResult[]) => {
    setProbeMap((prev) => {
      const next = { ...prev }
      for (const item of results) {
        next[item.id] = item
      }
      return next
    })
  }

  const openFilesPath = (dirPath: string) => {
    setFilesPath(dirPath)
    selectTab("files")
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <TabletSmartphone className="size-4" aria-hidden="true" />
        <PageHeader title="iOS 设备" />

        {devices.length > 0 && selectedDevice ? (
          <div className="ml-2">
            <Select
              value={selectedDevice.id}
              onValueChange={(next) => {
                if (next) selectDevice(next)
              }}
            >
              <SelectTrigger className="w-[180px]" aria-label="选择 iOS 设备">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {devices.map((device) => (
                  <SelectItem key={device.id} value={device.id}>
                    {device.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            onRefresh={() =>
              void qc.invalidateQueries({ queryKey: iosKeys.all })
            }
            loading={fetchingCount > 0}
            disabled={fetchingCount > 0}
          />
        </div>
      </header>
      <Separator />

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <Tabs
          value={tab}
          onValueChange={(next) => selectTab(next as IosTab)}
          className="flex flex-col gap-3"
        >
          <div className="w-full overflow-x-auto">
            <TabsList className="w-fit">
              <TabsTrigger value="overview">总览</TabsTrigger>
              <TabsTrigger value="screen" disabled={!selectedDevice}>
                远程屏幕
              </TabsTrigger>
              <TabsTrigger value="control" disabled={!selectedDevice}>
                系统控制
              </TabsTrigger>
              <TabsTrigger value="apps" disabled={!selectedDevice}>
                应用 / APT
              </TabsTrigger>
              <TabsTrigger value="system" disabled={!selectedDevice}>
                进程 / 日志
              </TabsTrigger>
              <TabsTrigger value="network" disabled={!selectedDevice}>
                网络端口
              </TabsTrigger>
              <TabsTrigger value="files" disabled={!selectedDevice}>
                文件管理
              </TabsTrigger>
              <TabsTrigger value="terminal" disabled={!selectedDevice}>
                SSH 终端
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="overview">
            <OverviewTab
              environment={devicesQuery.data?.environment}
              devices={devices}
              selectedDevice={selectedDevice}
              probeMap={probeMap}
              onSelectDevice={selectDevice}
              onProbeResults={handleProbeResults}
              onOpenTab={(next) => selectTab(next)}
            />
          </TabsContent>

          {selectedDevice ? (
            <>
              <TabsContent value="screen">
                <ScreenTab key={selectedDevice.id} device={selectedDevice} />
              </TabsContent>

              <TabsContent value="control">
                <ControlTab key={selectedDevice.id} device={selectedDevice} />
              </TabsContent>

              <TabsContent value="apps">
                <AppsTab
                  key={selectedDevice.id}
                  device={selectedDevice}
                  onOpenFilesPath={openFilesPath}
                />
              </TabsContent>

              <TabsContent value="system">
                <SystemTab key={selectedDevice.id} device={selectedDevice} />
              </TabsContent>

              <TabsContent value="network">
                <NetworkTab key={selectedDevice.id} device={selectedDevice} />
              </TabsContent>

              <TabsContent value="files">
                <FilesTab
                  key={selectedDevice.id}
                  device={selectedDevice}
                  initialPath={filesPath}
                  onPathChange={setFilesPath}
                />
              </TabsContent>

              <TabsContent value="terminal">
                <TerminalTab key={selectedDevice.id} device={selectedDevice} />
              </TabsContent>
            </>
          ) : null}
        </Tabs>
      </div>
    </main>
  )
}
