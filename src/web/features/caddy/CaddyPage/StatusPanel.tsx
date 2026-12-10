import type { CaddyStatus } from "@shared/api-contract"
import { formatTimestamp } from "@shared/format"
import { Badge } from "@web/components/ui/badge"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import type { ReactNode } from "react"

type StatusPanelProps = {
  status: CaddyStatus
  hasUnappliedChanges: boolean
}

const Fact = (props: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{props.label}</dt>
    <dd className="text-sm break-words">{props.children}</dd>
  </div>
)

export const StatusPanel = (props: StatusPanelProps) => (
  <Card className="gap-3 py-4">
    <CardHeader className="px-4">
      <CardTitle className="text-sm">当前状态</CardTitle>
    </CardHeader>
    <CardContent className="px-4">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label="Caddy 进程">
          <Badge
            variant={props.status.processRunning ? "secondary" : "outline"}
          >
            {props.status.processRunning ? "运行中" : "已停止"}
          </Badge>
        </Fact>
        <Fact label="Caddy 版本">
          {props.status.version ?? "未知（读不到 caddy 二进制）"}
        </Fact>
        <Fact label="管理接口">
          <Badge
            variant={props.status.adminReachable ? "secondary" : "outline"}
          >
            {props.status.adminReachable ? "可达" : "不可达"}
          </Badge>
          {props.status.adminReachable ? null : (
            <span className="ml-2 text-xs text-muted-foreground">
              服务未运行或关闭了 admin 时，应用仅校验并写入 Caddyfile
            </span>
          )}
        </Fact>
        <Fact label="受管区域">
          <Badge
            variant={
              props.status.managedRegionPresent ? "secondary" : "destructive"
            }
          >
            {props.status.managedRegionPresent ? "已建立" : "尚未建立"}
          </Badge>
        </Fact>
        <Fact label="未应用的编辑">
          <Badge variant={props.hasUnappliedChanges ? "outline" : "secondary"}>
            {props.hasUnappliedChanges ? "有" : "无"}
          </Badge>
        </Fact>
        <Fact label="数据读取时间">{formatTimestamp(props.status.readAt)}</Fact>
      </dl>

      <div className="mt-3 break-all text-xs text-muted-foreground">
        配置文件 {props.status.configFile}；服务标签 {props.status.launchdLabel}
      </div>
    </CardContent>
  </Card>
)
