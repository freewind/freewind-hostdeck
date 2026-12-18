import type { PiDaemonProcessInfo } from "@shared/api-contract"
import { ActionButton } from "@web/components/custom/ActionButton"
import { Badge } from "@web/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import { formatStartedAt, formatUptime } from "@web/features/pi-daemon/display"
import { Eye } from "lucide-react"

type ProcessTableProps = {
  processes: readonly PiDaemonProcessInfo[]
  onSelect: (id: string) => void
}

/** 桌面端进程表格：一行展示状态、PID、工作目录、Session、运行时长、Seq 与退出原因。 */
export const ProcessTable = ({ processes, onSelect }: ProcessTableProps) => (
  <div className="min-w-0 overflow-x-auto rounded-md border">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[1%] whitespace-nowrap">状态</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">PID</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">进程 ID</TableHead>
          <TableHead>工作目录</TableHead>
          <TableHead>Session</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">运行时长</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">Seq</TableHead>
          <TableHead>退出原因</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {processes.map((process) => (
          <TableRow key={process.id}>
            <TableCell className="whitespace-nowrap">
              <Badge variant={process.alive ? "default" : "secondary"}>
                {process.alive ? "运行中" : "已退出"}
              </Badge>
            </TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">
              {process.pid ?? "—"}
            </TableCell>
            <TableCell className="max-w-[10rem]">
              <span
                className="block truncate font-mono text-[0.6875rem] text-muted-foreground"
                title={process.id}
              >
                {process.id}
              </span>
            </TableCell>
            <TableCell className="max-w-[26rem]">
              <span className="block font-mono text-xs break-all">
                {process.cwd}
              </span>
            </TableCell>
            <TableCell className="max-w-[16rem]">
              <span className="block truncate font-mono text-xs">
                {process.sessionId || "—"}
              </span>
              {process.sessionFile ? (
                <span
                  className="block truncate font-mono text-[0.6875rem] text-muted-foreground"
                  title={process.sessionFile}
                >
                  {process.sessionFile}
                </span>
              ) : null}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <span className="tabular-nums">
                {formatUptime(process.startedAt)}
              </span>
              <span className="block text-[0.6875rem] text-muted-foreground">
                {formatStartedAt(process.startedAt)}
              </span>
            </TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">
              {process.seq}
            </TableCell>
            <TableCell className="max-w-[14rem] text-xs break-words text-muted-foreground">
              {process.exitReason ?? "—"}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <ActionButton
                variant="ghost"
                size="sm"
                aria-label={`查看进程 ${process.cwd || process.id} 详情`}
                onClick={() => onSelect(process.id)}
              >
                <Eye aria-hidden="true" />
                详情
              </ActionButton>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </div>
)

/** 手机端进程卡片列表：同样信息按纵向分组，避免横向滚动。 */
export const ProcessCardList = ({ processes, onSelect }: ProcessTableProps) => (
  <ul className="flex flex-col gap-2">
    {processes.map((process) => (
      <li key={process.id}>
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <Badge variant={process.alive ? "default" : "secondary"}>
              {process.alive ? "运行中" : "已退出"}
            </Badge>
            <span className="text-xs text-muted-foreground tabular-nums">
              PID {process.pid ?? "—"}
            </span>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              {formatUptime(process.startedAt)}
            </span>
          </div>
          <span className="font-mono text-xs break-all">{process.cwd}</span>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <div className="col-span-2">
              <MobileField label="进程 ID" value={process.id} mono />
            </div>
            <MobileField
              label="Session"
              value={process.sessionId || "—"}
              mono
            />
            <MobileField label="Seq" value={String(process.seq)} />
            <MobileField
              label="启动"
              value={formatStartedAt(process.startedAt)}
            />
            <MobileField label="退出原因" value={process.exitReason ?? "—"} />
          </div>
          {process.sessionFile ? (
            <span className="font-mono text-[0.6875rem] break-all text-muted-foreground">
              {process.sessionFile}
            </span>
          ) : null}
          <span className="flex items-center gap-2">
            <ActionButton
              variant="outline"
              size="sm"
              className="w-full"
              aria-label={`查看进程 ${process.cwd || process.id} 详情`}
              onClick={() => onSelect(process.id)}
            >
              <Eye aria-hidden="true" />
              查看详情
            </ActionButton>
          </span>
        </div>
      </li>
    ))}
  </ul>
)

const MobileField = (props: {
  label: string
  value: string
  mono?: boolean
}) => (
  <div className="flex min-w-0 flex-col">
    <span className="text-[0.6875rem] text-muted-foreground">
      {props.label}
    </span>
    <span
      className={
        props.mono ? "truncate font-mono text-xs" : "break-all text-xs"
      }
      title={props.value}
    >
      {props.value}
    </span>
  </div>
)
