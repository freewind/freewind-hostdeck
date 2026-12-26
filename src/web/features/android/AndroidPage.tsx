import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useUrlTab } from "@web/hooks/use-url-tab"
import { Smartphone } from "lucide-react"
import { AdbTab } from "./AdbTab"
import { AvdTab } from "./AvdTab"
import { OverviewTab } from "./OverviewTab"
import { androidKeys } from "./queries"
import { RedroidTab } from "./RedroidTab"
import { ScrcpyTab } from "./ScrcpyTab"

const ANDROID_TABS = ["overview", "adb", "scrcpy", "avd", "redroid"] as const
type AndroidTab = (typeof ANDROID_TABS)[number]

export const AndroidPage = () => {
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

  const setTargetSerial = (serial: string | null, nextTab?: AndroidTab) => {
    void navigate({
      to: ".",
      search: (prev: Record<string, string | undefined>) => ({
        ...prev,
        androidSerial: serial ?? undefined,
        ...(nextTab
          ? { androidTab: nextTab === "overview" ? undefined : nextTab }
          : {}),
      }),
    })
  }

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
          value={tab}
          onValueChange={(next) => selectTab(next as AndroidTab)}
          className="flex flex-col gap-3"
        >
          <div className="w-full overflow-x-auto">
            <TabsList className="w-fit">
              <TabsTrigger value="overview">总览</TabsTrigger>
              <TabsTrigger value="adb">ADB</TabsTrigger>
              <TabsTrigger value="scrcpy">scrcpy</TabsTrigger>
              <TabsTrigger value="avd">AVD</TabsTrigger>
              <TabsTrigger value="redroid">Redroid</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="overview">
            <OverviewTab
              onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
              onOpenScrcpy={(serial) => setTargetSerial(serial, "scrcpy")}
              onOpenTab={(next) => selectTab(next)}
            />
          </TabsContent>

          <TabsContent value="adb">
            <AdbTab
              selectedSerial={selectedSerial}
              onSelectSerial={(serial) => setTargetSerial(serial)}
              onOpenScrcpy={(serial) => setTargetSerial(serial, "scrcpy")}
            />
          </TabsContent>

          <TabsContent value="scrcpy">
            <ScrcpyTab
              selectedSerial={selectedSerial}
              onSelectSerial={(serial) => setTargetSerial(serial)}
              onOpenAdb={(serial) => setTargetSerial(serial, "adb")}
            />
          </TabsContent>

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
        </Tabs>
      </div>
    </main>
  )
}
