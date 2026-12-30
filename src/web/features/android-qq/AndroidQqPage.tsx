import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import { Separator } from "@freewind-ui/primitives/separator"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronDown, Container, Eye, Smartphone } from "lucide-react"
import { useState } from "react"
import { AndroidQqPanel } from "./AndroidQqPanel"
import { androidQqKeys, useAndroidQqStatus } from "./queries"

export const AndroidQqPage = ({
  activeHostIp,
  activeHostName,
  onOpenAndroid,
  onOpenDocker,
}: {
  activeHostIp?: string
  activeHostName?: string
  onOpenAndroid?: (tab: "overview" | "redroid" | "docker") => void
  onOpenDocker?: () => void
}) => {
  const qc = useQueryClient()
  const [manualSerial, setManualSerial] = useState("")
  const [showScreen, setShowScreen] = useState(true)
  const activeSerial = manualSerial || activeHostIp || undefined
  const statusQuery = useAndroidQqStatus(activeSerial)
  const connected = statusQuery.data?.connected === true

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Smartphone className="size-4" />
        <PageHeader title="手机 QQ" />
        {statusQuery.data ? (
          <Badge variant={connected ? "default" : "destructive"}>
            {connected
              ? `${statusQuery.data.model ?? "Android"} · ${statusQuery.data.serial}`
              : "未连接 ADB"}
          </Badge>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            aria-label="选择 ADB 手机设备"
            className="h-8 max-w-60 rounded-md border bg-background px-2 font-mono text-xs"
            value={manualSerial}
            onChange={(e) => setManualSerial(e.target.value)}
          >
            <option value="">
              {activeHostIp
                ? `跟随当前：${activeHostName ?? activeHostIp} (${activeHostIp})`
                : "默认 Mi 6 (192.168.1.89:5555)"}
            </option>
            {(statusQuery.data?.devices ?? []).map((dev) => (
              <option key={dev.serial} value={dev.serial}>
                {dev.model ? `${dev.model} · ${dev.serial}` : dev.serial}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant={showScreen ? "secondary" : "outline"}
            onClick={() => setShowScreen((prev) => !prev)}
          >
            <Eye />
            实时画面
          </Button>
          {onOpenAndroid || onOpenDocker ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label="管理设备或容器"
                  />
                }
              >
                <Container className="size-3.5" />
                设备 / 容器
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {onOpenAndroid ? (
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-xs">
                      Android 管理
                    </DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => onOpenAndroid("overview")}>
                      <Smartphone />
                      Android 设备总览
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onOpenAndroid("redroid")}>
                      <Container />
                      管理 Redroid 容器
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onOpenAndroid("docker")}>
                      <Container />
                      管理 Android Docker
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                ) : null}
                {onOpenAndroid && onOpenDocker ? (
                  <DropdownMenuSeparator />
                ) : null}
                {onOpenDocker ? (
                  <DropdownMenuItem onClick={onOpenDocker}>
                    <Container />去 Docker 管理
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <RefreshButton
            onRefresh={() =>
              void qc.invalidateQueries({ queryKey: androidQqKeys.all })
            }
            loading={statusQuery.isFetching}
            disabled={statusQuery.isFetching}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4 md:overflow-hidden">
        <AndroidQqPanel
          layout="split"
          serial={activeSerial}
          hostLabel={activeHostName}
          showScreen={showScreen}
        />
      </div>
    </main>
  )
}
