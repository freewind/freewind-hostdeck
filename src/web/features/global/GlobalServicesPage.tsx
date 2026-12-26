import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Table, TableBody, TableHeader } from "@freewind-ui/primitives/table"
import type { GlobalServiceEntry } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import {
  Activity,
  ArrowUpRight,
  Laptop,
  Search,
  Server,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  formatSampleTime,
  MATRIX_BODY_CLASS,
  MATRIX_CARD_CLASS,
  MATRIX_CELL_CLASS,
  MATRIX_COL_TH_CLASS,
  MATRIX_CORNER_TH_CLASS,
  MATRIX_ROW_TD_CLASS,
  MATRIX_SCROLL_CLASS,
  MATRIX_TABLE_CLASS,
  MATRIX_THEAD_CLASS,
  MATRIX_TR_CLASS,
  SkippedHostsAlert,
} from "./components"
import { useGlobalServices } from "./queries"

const SYSTEM_PREFIXES = [
  "com.apple.",
  "systemd-",
  "dbus",
  "getty@",
  "user@",
  "user-runtime-dir@",
  "serial-getty@",
  "kmod-",
  "console-",
  "keyboard-",
  "lvm2-",
  "dev-",
  "polkit",
  "rsyslog",
  "udisks",
  "wpa_supplicant",
  "avahi-",
  "cron",
  "anacron",
  "apt-",
  "dpkg-",
  "e2scrub",
  "fstrim",
  "logrotate",
  "man-db",
  "motd-",
  "networking",
  "ifup@",
  "ifupdown-",
  "udev",
  "apparmor",
  "grub-",
  "irqbalance",
  "smartmontools",
  "accounts-daemon",
  "rtkit-",
  "ModemManager",
  "NetworkManager-dispatcher",
  "NetworkManager-wait-online",
  "unattended-upgrades",
]

const isSystemNoise = (entry: GlobalServiceEntry): boolean => {
  const lower = entry.key.toLowerCase()
  return SYSTEM_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

const STATE_LABEL: Record<GlobalServiceEntry["state"], string> = {
  running: "运行中",
  stopped: "已停止",
  failed: "失败",
  disabled: "已禁用",
}

type ServiceRow = {
  key: string
  byHost: Map<string, GlobalServiceEntry>
  hasIssue: boolean
  isCustom: boolean
}

export const GlobalServicesPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { servicesQuery, refresh } = useGlobalServices()
  const [hideSystem, setHideSystem] = useState(true)
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [keyword, setKeyword] = useState("")
  const data = servicesQuery.data
  const hosts = data?.hosts ?? []

  const rows = useMemo<ServiceRow[]>(() => {
    const map = new Map<string, ServiceRow>()
    for (const host of hosts) {
      for (const svc of host.services) {
        let row = map.get(svc.key)
        if (!row) {
          row = {
            key: svc.key,
            byHost: new Map(),
            hasIssue: false,
            isCustom: !isSystemNoise(svc),
          }
          map.set(svc.key, row)
        }
        row.byHost.set(host.id, svc)
        if (svc.state === "failed" || svc.state === "stopped") {
          row.hasIssue = true
        }
        if (!isSystemNoise(svc)) row.isCustom = true
      }
    }
    const q = keyword.trim().toLowerCase()
    return [...map.values()]
      .filter((r) => !hideSystem || r.isCustom)
      .filter((r) => !onlyIssues || r.hasIssue)
      .filter((r) => !q || r.key.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.hasIssue !== b.hasIssue) return a.hasIssue ? -1 : 1
        return a.key.localeCompare(b.key)
      })
  }, [hosts, hideSystem, onlyIssues, keyword])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Activity className="size-4" />
          <PageHeader title="服务矩阵" loading={servicesQuery.isLoading} />
          {data ? <Badge variant="secondary">{rows.length} 项</Badge> : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-44">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="筛选服务名…"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button
              variant={hideSystem ? "default" : "outline"}
              size="sm"
              onClick={() => setHideSystem((prev) => !prev)}
            >
              {hideSystem ? "已隐藏系统内置" : "隐藏系统内置"}
            </Button>
            <Button
              variant={onlyIssues ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyIssues((prev) => !prev)}
            >
              {onlyIssues ? "显示全部状态" : "仅看停止/失败"}
            </Button>
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={servicesQuery.isFetching}
              disabled={servicesQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {servicesQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载服务矩阵失败</AlertTitle>
            <AlertDescription>
              {servicesQuery.error instanceof Error
                ? servicesQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {servicesQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <Table className={MATRIX_TABLE_CLASS}>
                <TableHeader className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-48`}>
                      服务名称
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-36`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenHostFeature(host.id, "system-services")
                          }
                          className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <StatusDot
                              role="img"
                              tone={
                                host.reachable && !host.error
                                  ? "success"
                                  : "destructive"
                              }
                              aria-label={host.reachable ? "在线" : "不可达"}
                            />
                            {host.isLocal ? (
                              <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <Server className="size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate">{host.name}</span>
                            <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">
                            {host.error
                              ? host.error
                              : `${host.services.length} 项服务`}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={hosts.length + 1}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        当前筛选条件下没有匹配的服务。
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => (
                      <tr key={row.key} className={MATRIX_TR_CLASS}>
                        <td className={`${MATRIX_ROW_TD_CLASS} font-mono`}>
                          {row.key}
                        </td>
                        {hosts.map((host) => {
                          const entry = row.byHost.get(host.id)
                          if (!entry) {
                            return (
                              <td
                                key={host.id}
                                className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                              >
                                —
                              </td>
                            )
                          }
                          return (
                            <td key={host.id} className={MATRIX_CELL_CLASS}>
                              <div className="flex flex-wrap items-center gap-1">
                                <Badge
                                  variant={
                                    entry.state === "failed"
                                      ? "destructive"
                                      : entry.state === "running"
                                        ? "outline"
                                        : "secondary"
                                  }
                                  className="text-[11px]"
                                >
                                  {STATE_LABEL[entry.state]}
                                </Badge>
                                {entry.listeningPorts.length > 0 ? (
                                  <span className="font-mono text-[11px] text-muted-foreground">
                                    :{entry.listeningPorts.join(",")}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          )
                        })}
                      </tr>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
