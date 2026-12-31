import { CodeBlock } from "@freewind-ui/components/code-block"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type { DockerVmInstance, DockerVmLogFile } from "@shared/api-contract"
import { formatBytes, formatTimestamp } from "@shared/format"
import { useDockerVmLogsQuery } from "@web/features/docker/queries"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useState } from "react"

type VmDetailDialogProps = {
  vm: DockerVmInstance | null
  initialTab?: "details" | "logs"
  onClose: () => void
}

const LOG_LABELS: Record<DockerVmLogFile, string> = {
  "serial.log": "serial.log",
  "serialv.log": "serialv.log",
  "ha.stderr.log": "ha.stderr.log",
  "ha.stdout.log": "ha.stdout.log",
}

const KIND_LABELS: Record<DockerVmInstance["kind"], string> = {
  colima: "Colima",
  lima: "Lima",
  qemu: "QEMU 进程",
}

/** 虚拟机详情与日志查看弹窗（支持 serial.log / ha.stderr.log 尾部按需读取）。 */
export const VmDetailDialog = (props: VmDetailDialogProps) => {
  const vm = props.vm
  useHistoryOverlay(vm !== null, props.onClose)

  return (
    <Dialog
      open={vm !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent size="lg" className="gap-0 p-0">
        {vm ? (
          <VmDetailDialogBody
            key={`${vm.id}:${props.initialTab ?? "details"}`}
            vm={vm}
            initialTab={props.initialTab ?? "details"}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

const VmDetailDialogBody = (props: {
  vm: DockerVmInstance
  initialTab: "details" | "logs"
}) => {
  const { vm } = props
  const [tab, setTab] = useState<"details" | "logs">(props.initialTab)
  const defaultLogFile = vm.availableLogs.includes("serial.log")
    ? "serial.log"
    : (vm.availableLogs[0] ?? null)
  const [selectedFile, setSelectedFile] = useState<DockerVmLogFile | null>(
    defaultLogFile
  )

  const logKind = vm.kind === "colima" || vm.kind === "lima" ? vm.kind : null
  const logName = vm.kind === "colima" ? (vm.profile ?? "") : vm.name
  const activeLogFile = tab === "logs" ? selectedFile : null
  const logs = useDockerVmLogsQuery(logKind, logName, activeLogFile)

  return (
    <>
      <DialogHeader className="gap-2 border-b p-4">
        <div className="flex flex-wrap items-center gap-2 pr-6">
          <DialogTitle className="min-w-0 truncate">{vm.name}</DialogTitle>
          <Badge variant="outline">{KIND_LABELS[vm.kind]}</Badge>
          <Badge variant={vm.status === "running" ? "default" : "secondary"}>
            {vm.status === "running"
              ? "运行中"
              : vm.status === "stopped"
                ? "未运行"
                : vm.rawStatus}
          </Badge>
        </div>
        <DialogDescription>
          {[
            vm.vmType ? `后端 ${vm.vmType}` : null,
            vm.arch ? `架构 ${vm.arch}` : null,
            vm.cpus !== null ? `${vm.cpus} 核` : null,
            vm.memoryBytes !== null ? formatBytes(vm.memoryBytes) : null,
            vm.process ? `PID ${vm.process.pid}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </DialogDescription>
        <Tabs
          value={tab}
          onValueChange={(next) => {
            if (next === "details" || next === "logs") setTab(next)
          }}
        >
          <TabsList>
            <TabsTrigger value="details">详情与配置</TabsTrigger>
            <TabsTrigger value="logs" disabled={vm.availableLogs.length === 0}>
              日志
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </DialogHeader>

      {tab === "details" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-sm">
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              规格与资源
            </h3>
            <dl className="grid gap-x-4 gap-y-2 rounded-md border p-3 text-xs sm:grid-cols-2">
              <InfoRow
                label="配置配额"
                value={[
                  vm.cpus !== null ? `${vm.cpus} 核` : null,
                  vm.memoryBytes !== null ? formatBytes(vm.memoryBytes) : null,
                  vm.diskBytes !== null
                    ? `${formatBytes(vm.diskBytes)} 虚拟盘`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
              <InfoRow
                label="宿主机实际占用"
                value={
                  vm.diskUsedBytes !== null
                    ? formatBytes(vm.diskUsedBytes)
                    : "—"
                }
              />
              <InfoRow label="虚拟化后端" value={vm.vmType ?? "—"} />
              <InfoRow label="运行时" value={vm.runtime ?? "—"} />
              <InfoRow label="架构" value={vm.arch ?? "—"} />
              <InfoRow
                label="SSH 端口"
                value={vm.sshPort !== null ? `127.0.0.1:${vm.sshPort}` : "—"}
              />
              {vm.socketPath ? (
                <InfoRow label="Docker Socket" value={vm.socketPath} wide />
              ) : null}
              {vm.instanceDir ? (
                <InfoRow label="实例目录" value={vm.instanceDir} wide />
              ) : null}
            </dl>
          </section>

          {vm.process ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-medium text-muted-foreground">
                运行中进程
              </h3>
              <dl className="grid gap-x-4 gap-y-2 rounded-md border p-3 text-xs sm:grid-cols-2">
                <InfoRow label="PID" value={String(vm.process.pid)} />
                <InfoRow
                  label="CPU"
                  value={`${vm.process.cpuPercent.toFixed(1)}%`}
                />
                <InfoRow
                  label="常驻内存 (RSS)"
                  value={formatBytes(vm.process.rssBytes)}
                />
                <InfoRow label="运行时长" value={vm.process.elapsed} />
              </dl>
              <CodeBlock code={vm.process.command} lang="text" wrap />
            </section>
          ) : null}

          {vm.mounts.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-medium text-muted-foreground">
                挂载目录（{vm.mounts.length}）
              </h3>
              <ul className="divide-y rounded-md border text-xs">
                {vm.mounts.map((mount) => (
                  <li
                    key={`${mount.location}:${mount.writable ? "rw" : "ro"}`}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <span className="min-w-0 break-all font-mono">
                      {mount.location}
                    </span>
                    <Badge variant="outline" className="shrink-0">
                      {mount.writable ? "可写" : "只读"}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {vm.portForwards.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-medium text-muted-foreground">
                端口 / Socket 转发（{vm.portForwards.length}）
              </h3>
              <ul className="divide-y rounded-md border text-xs">
                {vm.portForwards.map((rule) => (
                  <li
                    key={`${rule.proto}:${rule.hostIp ?? ""}:${rule.hostPort}:${rule.guestIp ?? ""}:${rule.guestPort}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono"
                  >
                    <span className="min-w-0 break-all">
                      {rule.hostIp ? `${rule.hostIp}:` : ""}
                      {rule.hostPort} ← {rule.guestIp ? `${rule.guestIp}:` : ""}
                      {rule.guestPort}
                    </span>
                    <Badge variant="secondary" className="shrink-0 uppercase">
                      {rule.proto}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "logs" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
            <Tabs
              value={selectedFile ?? ""}
              onValueChange={(next) => {
                if (typeof next === "string" && next.length > 0) {
                  setSelectedFile(next as DockerVmLogFile)
                }
              }}
            >
              <TabsList className="flex-wrap">
                {vm.availableLogs.map((file) => (
                  <TabsTrigger key={file} value={file}>
                    {LOG_LABELS[file]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <div className="ml-auto flex items-center gap-2">
              <RefreshButton
                size="sm"
                className="px-3"
                label={logs.isFetching ? "读取中…" : "重新读取"}
                onRefresh={() => void logs.refetch()}
                loading={logs.isFetching}
                disabled={logs.isFetching || !selectedFile}
              />
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4">
            {logs.isError ? (
              <Alert variant="destructive" role="alert">
                <AlertTitle>读取日志失败</AlertTitle>
                <AlertDescription>
                  日志可能不存在或无权限读取，请重试。
                </AlertDescription>
              </Alert>
            ) : logs.isPending ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-4/5" />
                <Skeleton className="h-6 w-3/5" />
              </div>
            ) : logs.data ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {`数据时间 ${formatTimestamp(logs.data.fetchedAt / 1000)} · 总大小 ${formatBytes(logs.data.sizeBytes)} · 显示 ${logs.data.lines.length} 行`}
                  {logs.data.truncated ? "（仅展示末尾部分）" : ""}
                </p>
                {logs.data.lines.length > 0 ? (
                  <CodeBlock
                    code={logs.data.lines.join("\n")}
                    lang="text"
                    wrap
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    这个日志文件当前为空。
                  </p>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}

const InfoRow = (props: { label: string; value: string; wide?: boolean }) => (
  <div className={props.wide ? "sm:col-span-2" : ""}>
    <dt className="text-muted-foreground">{props.label}</dt>
    <dd className="break-all font-mono text-foreground">
      {props.value || "—"}
    </dd>
  </div>
)
