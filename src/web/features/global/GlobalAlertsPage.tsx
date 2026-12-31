import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { FEATURE_LABELS, type FeatureKey } from "@shared/features"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import {
  ArrowUpRight,
  CheckCircle2,
  RotateCw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react"
import { actionLabel, formatSampleTime, severityBadge } from "./components"
import { useGlobalOverview } from "./queries"

const resolveFeatureKey = (value: string): FeatureKey => {
  if (value in FEATURE_LABELS) return value as FeatureKey
  return "overview"
}

export const GlobalAlertsPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { overviewQuery, refresh, alertActionMutation } = useGlobalOverview()
  const data = overviewQuery.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldAlert className="size-4" />
          <PageHeader title="异常告警" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载异常告警失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? <Skeleton className="h-56 w-full" /> : null}

        {data ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                当前关注项（{data.alerts.length}）
              </CardTitle>
              <CardDescription>
                严重 {data.summary.criticalAlerts} · 警告{" "}
                {data.summary.warningAlerts} · 提示 {data.summary.infoAlerts}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.alerts.length === 0 ? (
                <Empty className="py-8">
                  <EmptyHeader>
                    <CheckCircle2 className="mx-auto size-6 text-emerald-600 dark:text-emerald-400" />
                    <EmptyTitle>当前无异常项</EmptyTitle>
                    <EmptyDescription>
                      所有已探测主机的连通性、磁盘水位、关键服务与安全基线均正常。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="space-y-2">
                  {data.alerts.map((alert) => {
                    const badge = severityBadge(alert.severity)
                    const act = alert.action ? actionLabel(alert.action) : null
                    return (
                      <div
                        key={alert.id}
                        className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                            <Badge variant="outline">
                              <HostDisplay
                                hostId={alert.hostId}
                                name={alert.hostName}
                                iconClassName="size-3 shrink-0"
                              />
                            </Badge>
                            <span className="text-sm font-medium">
                              {alert.title}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {alert.detail}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {alert.action && act ? (
                            <AlertDialog>
                              <AlertDialogTrigger
                                render={
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={alertActionMutation.isPending}
                                  >
                                    <RotateCw className="size-3.5" />
                                    {act.button}
                                  </Button>
                                }
                              />
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>
                                    {alert.hostName}：{act.title}
                                  </AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {act.desc}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>取消</AlertDialogCancel>
                                  <AlertDialogAction
                                    onClick={() => {
                                      if (alert.action) {
                                        alertActionMutation.mutate({
                                          hostId: alert.hostId,
                                          action: alert.action,
                                        })
                                      }
                                    }}
                                  >
                                    确认执行
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              onOpenHostFeature(
                                alert.hostId,
                                resolveFeatureKey(alert.targetFeature)
                              )
                            }
                          >
                            前往处理
                            <ArrowUpRight className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  )
}
