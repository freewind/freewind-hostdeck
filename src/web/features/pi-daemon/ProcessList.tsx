import { Badge } from "@freewind-ui/primitives/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { PiDaemonProcessInfo } from "@shared/api-contract"
import { formatStartedAt, formatUptime } from "@web/features/pi-daemon/display"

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
        </TableRow>
      </TableHeader>
      <TableBody>
        {processes.map((process) => (
          <TableRow
            key={process.id}
            tabIndex={0}
            className="cursor-pointer hover:bg-subtle/50 focus-visible:bg-subtle/50 focus-visible:outline-none"
            onClick={() => onSelect(process.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault()
                onSelect(process.id)
              }
            }}
          >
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
        <button
          type="button"
          className="flex w-full cursor-pointer flex-col gap-2 rounded-lg border p-3 text-left transition-colors hover:bg-subtle/50 focus-visible:bg-subtle/50 focus-visible:outline-none"
          onClick={() => onSelect(process.id)}
        >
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
        </button>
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
