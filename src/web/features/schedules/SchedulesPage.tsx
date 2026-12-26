import { PageHeader } from "@freewind-ui/components/page-header"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { useUrlTab } from "@web/hooks/use-url-tab"
import { BuiltinSchedulesTab } from "./BuiltinSchedulesTab"
import { SystemSchedulesTab } from "./SystemSchedulesTab"

const SCHEDULE_TABS = ["builtin", "system"] as const
type ScheduleTab = (typeof SCHEDULE_TABS)[number]

export const SchedulesPage = () => {
  const { tab, selectTab } = useUrlTab<ScheduleTab>(
    "scheduleTab",
    SCHEDULE_TABS,
    "builtin"
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageHeader title="定时任务" />
      </div>

      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === "builtin" || next === "system") {
            selectTab(next)
          }
        }}
        className="flex min-h-0 flex-1 flex-col gap-4"
      >
        <TabsList className="w-fit">
          <TabsTrigger value="builtin">内置任务</TabsTrigger>
          <TabsTrigger value="system">系统任务</TabsTrigger>
        </TabsList>

        <TabsContent value="builtin" className="min-h-0 flex-1">
          <BuiltinSchedulesTab />
        </TabsContent>

        <TabsContent value="system" className="min-h-0 flex-1">
          <SystemSchedulesTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
