import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { describeError } from "@shared/format"
import { DownloadCloud, Plus } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { AddResourceDialog } from "./AddResourceDialog"
import { LibraryTab } from "./LibraryTab"
import { OverviewTab } from "./OverviewTab"
import {
  useDownloadGroups,
  useDownloadMutations,
  useDownloadsOverview,
  useDownloadTasks,
  useInvalidateDownloads,
} from "./queries"
import { SettingsTab } from "./SettingsTab"
import { SourcesTab } from "./SourcesTab"
import { TasksTab } from "./TasksTab"

type DownloadsTab = "overview" | "sources" | "library" | "tasks" | "settings"

export const DownloadsPage = () => {
  const [tab, setTab] = useState<DownloadsTab>("overview")
  const [libraryGroupId, setLibraryGroupId] = useState<string>("all")
  const [addOpen, setAddOpen] = useState(false)
  const [addDefaultGroupId, setAddDefaultGroupId] = useState<string | null>(
    null
  )

  const tasksQuery = useDownloadTasks(100)
  const tasks = tasksQuery.data ?? []
  const activeTaskCount = tasks.filter(
    (t) => t.status === "queued" || t.status === "running"
  ).length
  const overviewQuery = useDownloadsOverview(activeTaskCount)
  const groupsQuery = useDownloadGroups()
  const invalidate = useInvalidateDownloads()
  const { downloadResource } = useDownloadMutations()

  const groups = groupsQuery.data ?? []
  const overview = overviewQuery.data

  const openAdd = (groupId?: string | null) => {
    setAddDefaultGroupId(groupId ?? null)
    setAddOpen(true)
  }

  const handleOpenGroupLibrary = (groupId: string) => {
    setLibraryGroupId(groupId)
    setTab("library")
  }

  const handleDownloadResource = (id: string) => {
    void downloadResource
      .mutateAsync(id)
      .then(() => {
        toast.success("已加入下载队列")
      })
      .catch((err) => {
        toast.error(describeError(err))
      })
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <DownloadCloud className="size-4 shrink-0" aria-hidden="true" />
        <PageHeader
          title="资源下载"
          description="先保存抖音/B站/YouTube 分组、BT 种子/磁力与直链索引（不占磁盘），需要时再按需下载；索引与种子元数据支持全局多机同步。"
          loading={overviewQuery.isPending}
          actions={
            <>
              <Button size="sm" onClick={() => openAdd(null)}>
                <Plus className="size-3.5" aria-hidden="true" />
                添加资源 / 种子
              </Button>
              <RefreshButton
                onRefresh={() => invalidate()}
                loading={overviewQuery.isFetching || groupsQuery.isFetching}
              />
            </>
          }
          className="flex-1"
        />
      </div>

      <Tabs
        value={tab}
        onValueChange={(next) => setTab(next as DownloadsTab)}
        className="flex flex-col gap-4"
      >
        <TabsList className="w-fit max-w-full flex-wrap">
          <TabsTrigger value="overview">概览</TabsTrigger>
          <TabsTrigger value="sources">
            来源分组
            {groups.length > 0 ? (
              <Badge variant="muted" size="sm" className="ml-1">
                {groups.length}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="library">
            资料库索引
            {overview ? (
              <Badge variant="muted" size="sm" className="ml-1">
                {overview.totalResources}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="tasks">
            下载队列
            {activeTaskCount > 0 ? (
              <Badge variant="info" size="sm" className="ml-1">
                {activeTaskCount}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="settings">设置与引擎</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <OverviewTab
            overview={overview}
            onSwitchTab={setTab}
            onDownloadResource={handleDownloadResource}
          />
        </TabsContent>

        <TabsContent value="sources">
          <SourcesTab
            groups={groups}
            onOpenGroupLibrary={handleOpenGroupLibrary}
          />
        </TabsContent>

        <TabsContent value="library">
          <LibraryTab
            groups={groups}
            groupId={libraryGroupId}
            onGroupIdChange={setLibraryGroupId}
            onOpenAdd={openAdd}
          />
        </TabsContent>

        <TabsContent value="tasks">
          <TasksTab tasks={tasks} />
        </TabsContent>

        <TabsContent value="settings">
          <SettingsTab engines={overview?.engines ?? []} />
        </TabsContent>
      </Tabs>

      <AddResourceDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        groups={groups}
        defaultGroupId={addDefaultGroupId}
      />
    </main>
  )
}
