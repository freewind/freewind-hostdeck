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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { describeError } from "@shared/format"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import {
  Columns2,
  Container,
  MessageSquare,
  Monitor,
  Plus,
  ShieldCheck,
} from "lucide-react"
import { useState } from "react"
import { LinuxQqCreateDialog } from "./LinuxQqCreateDialog"
import { LinuxQqInstancePanel } from "./LinuxQqInstancePanel"
import { LinuxQqWebChat } from "./LinuxQqWebChat"
import { linuxQqKeys, useLinuxQqInstances } from "./queries"

export const LinuxQqPage = ({
  onOpenDocker,
}: {
  onOpenDocker?: (container?: string) => void
}) => {
  const qc = useQueryClient()
  const instancesQuery = useLinuxQqInstances()
  const fetchingCount = useIsFetching({ queryKey: linuxQqKeys.all })
  const [selectedName, setSelectedName] = useState("")
  const [surfaceMode, setSurfaceMode] = useState<"web" | "vnc">("web")
  const [layoutMode, setLayoutMode] = useState<"single" | "grid">("single")
  const [createOpen, setCreateOpen] = useState(false)

  const data = instancesQuery.data
  const instances = data?.instances ?? []
  const activeInstance =
    instances.find((item) => item.name === selectedName) ?? instances[0] ?? null

  return (
    <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3">
        <Monitor className="size-4 shrink-0" />
        <PageHeader title="Linux QQ" />
        <Badge variant="outline" className="gap-1">
          <ShieldCheck className="size-3" />
          纯官方 · 无注入
        </Badge>
        {instances.length > 0 && layoutMode === "single" && activeInstance ? (
          <Select
            value={activeInstance.name}
            onValueChange={(value) => {
              if (value) setSelectedName(value)
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="选择 Linux QQ 实例"
              className="max-w-[240px]"
            >
              <SelectValue>
                {activeInstance.displayName
                  ? `${activeInstance.displayName} (${activeInstance.name})`
                  : activeInstance.name}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {instances.map((item) => (
                <SelectItem key={item.name} value={item.name}>
                  {item.displayName
                    ? `${item.displayName} (${item.name})`
                    : item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
          {instances.length > 0 ? (
            <div className="flex items-center gap-1 rounded-md border p-0.5">
              <Button
                size="sm"
                variant={surfaceMode === "web" ? "default" : "ghost"}
                onClick={() => setSurfaceMode("web")}
              >
                <MessageSquare className="size-3.5" />
                网页版 QQ
              </Button>
              <Button
                size="sm"
                variant={surfaceMode === "vnc" ? "default" : "ghost"}
                onClick={() => setSurfaceMode("vnc")}
              >
                <Monitor className="size-3.5" />
                容器画面
              </Button>
            </div>
          ) : null}
          {instances.length > 1 && surfaceMode === "vnc" ? (
            <Button
              size="sm"
              variant="outline"
              className="hidden md:inline-flex"
              onClick={() =>
                setLayoutMode((prev) => (prev === "single" ? "grid" : "single"))
              }
            >
              <Columns2 className="size-3.5" />
              {layoutMode === "single" ? "并排分栏" : "单号视图"}
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={!data?.imageReady}
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="size-3.5" />
            新建实例
          </Button>
          {onOpenDocker ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenDocker(activeInstance?.name)}
            >
              <Container className="size-3.5" />
              管理容器
            </Button>
          ) : null}
          <RefreshButton
            onRefresh={() =>
              void qc.invalidateQueries({ queryKey: linuxQqKeys.all })
            }
            loading={fetchingCount > 0}
            disabled={fetchingCount > 0}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4">
        <Alert>
          <AlertTitle className="text-xs">
            零注入纯官方容器 · AT-SPI + SQLite 网页版
          </AlertTitle>
          <AlertDescription className="text-xs">
            运行官方原版 Tencent Linux QQ + 极简 Xtigervnc，无 NapCat / OneBot /
            Frida / CDP 注入，VNC 仅绑定 127.0.0.1。「网页版 QQ」全部操作均通过
            HostDeck AT-SPI
            API（会话读取、搜索/切换、滚动全量归档、增量同步、目标核对发送、AI
            候选草拟）完成。
          </AlertDescription>
        </Alert>

        {data && !data.imageReady ? (
          <Alert variant="destructive">
            <AlertTitle>目标主机尚未构建基础镜像</AlertTitle>
            <AlertDescription className="text-xs">
              未检测到本地镜像 <code>{data.imageName}</code>。请在目标 Linux
              主机使用仓库内的 <code>docker/linux-qq/</code>{" "}
              构建镜像，或切换到已构建镜像的主机（如 e3）。
            </AlertDescription>
          </Alert>
        ) : null}

        {instancesQuery.isPending ? (
          <Skeleton className="min-h-[380px] flex-1" />
        ) : instancesQuery.error ? (
          <Alert variant="destructive">
            <AlertTitle>读取 Linux QQ 实例失败</AlertTitle>
            <AlertDescription className="text-xs">
              {describeError(instancesQuery.error)}
            </AlertDescription>
          </Alert>
        ) : instances.length === 0 ? (
          <div className="flex min-h-[320px] flex-1 items-center justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>暂无纯官方 Linux QQ 实例</EmptyTitle>
                <EmptyDescription>
                  点击右上角「新建实例」创建一个独立容器，默认停在登录页不登录。
                </EmptyDescription>
              </EmptyHeader>
              <Button
                size="sm"
                disabled={!data?.imageReady}
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="size-3.5" />
                新建实例
              </Button>
            </Empty>
          </div>
        ) : surfaceMode === "web" && activeInstance ? (
          <LinuxQqWebChat
            key={activeInstance.name}
            instance={activeInstance}
            onOpenVnc={() => setSurfaceMode("vnc")}
          />
        ) : layoutMode === "grid" ? (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {instances.map((item) => (
              <LinuxQqInstancePanel key={item.name} instance={item} compact />
            ))}
          </div>
        ) : activeInstance ? (
          <LinuxQqInstancePanel
            key={activeInstance.name}
            instance={activeInstance}
          />
        ) : null}
      </div>

      <LinuxQqCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        imageReady={data?.imageReady ?? false}
        existingNames={instances.map((item) => item.name)}
      />
    </main>
  )
}
