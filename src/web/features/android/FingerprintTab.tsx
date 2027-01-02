import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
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
import type {
  AndroidFingerprintItem,
  AndroidFingerprintRiskSeverity,
} from "@shared/api-contract"
import {
  AlertTriangle,
  Copy,
  Download,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useAndroidAdbFingerprint } from "./queries"

const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`已复制${label}`)
  } catch {
    toast.error("复制失败，请检查剪贴板权限")
  }
}

const riskBadgeVariant = (
  severity: AndroidFingerprintRiskSeverity
): "destructive" | "secondary" | "outline" => {
  switch (severity) {
    case "high":
      return "destructive"
    case "warn":
      return "secondary"
    case "info":
      return "outline"
  }
}

const riskLabel = (severity: AndroidFingerprintRiskSeverity): string => {
  switch (severity) {
    case "high":
      return "高风险"
    case "warn":
      return "风险"
    case "info":
      return "注意"
  }
}

const statusText = (item: AndroidFingerprintItem): string => {
  if (item.status === "restricted") return "受限（无权限读取）"
  return "未提供 / 不可读"
}

type FingerprintTabProps = {
  serial: string
  active: boolean
}

export const FingerprintTab = ({ serial, active }: FingerprintTabProps) => {
  const [onlyRisky, setOnlyRisky] = useState(false)
  const query = useAndroidAdbFingerprint(serial, active)

  const handleDownloadJson = () => {
    const data = query.data
    if (!data) return
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `android-fingerprint-${data.serial.replace(/[^A-Za-z0-9._-]/g, "_")}-${data.sampledAt}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (query.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>采集设备指纹失败</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <span>{query.error.message}</span>
          <Button
            size="sm"
            variant="outline"
            className="w-fit"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw />
            重试采集
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-20" />
        <Skeleton className="h-44" />
        <Skeleton className="h-44" />
      </div>
    )
  }

  const data = query.data
  if (!data) return null

  const visibleGroups = onlyRisky
    ? data.groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => item.risk !== null),
        }))
        .filter((group) => group.items.length > 0)
    : data.groups

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-subtle/20 p-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="outline">
            采集于 {new Date(data.sampledAt).toLocaleTimeString()}
          </Badge>
          {data.summary.highRiskCount > 0 ? (
            <Badge variant="destructive">
              高风险 {data.summary.highRiskCount}
            </Badge>
          ) : null}
          {data.summary.warnCount > 0 ? (
            <Badge variant="secondary">风险 {data.summary.warnCount}</Badge>
          ) : null}
          {data.summary.infoCount > 0 ? (
            <Badge variant="outline">注意 {data.summary.infoCount}</Badge>
          ) : null}
          {data.summary.highRiskCount === 0 && data.summary.warnCount === 0 ? (
            <Badge variant="default" className="gap-1">
              <ShieldCheck className="size-3" />
              未命中明显高风险项
            </Badge>
          ) : null}
          <Badge variant="outline">可读 {data.summary.readableCount}</Badge>
          {data.summary.restrictedCount > 0 ? (
            <Badge variant="outline">受限 {data.summary.restrictedCount}</Badge>
          ) : null}
          {data.summary.unavailableCount > 0 ? (
            <Badge variant="outline">
              未提供 {data.summary.unavailableCount}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant={onlyRisky ? "default" : "outline"}
            onClick={() => setOnlyRisky((prev) => !prev)}
          >
            {onlyRisky ? "显示全部" : "仅看风险项"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw />
            重新采集
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void copyText(JSON.stringify(data, null, 2), "指纹 JSON")
            }
          >
            <Copy />
            复制 JSON
          </Button>
          <Button size="sm" variant="outline" onClick={handleDownloadJson}>
            <Download />
            导出 JSON
          </Button>
        </div>
      </div>

      {data.risks.length > 0 ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldAlert className="size-4 text-destructive" />
              风险信号摘要（{data.risks.length}）
            </CardTitle>
            <CardDescription className="text-xs">
              账号注册风控常检查的异常环境项；仅基于当前 adb shell
              可读信息判断。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {data.risks.map((risk) => (
              <div
                key={risk.id}
                className="flex flex-col gap-1 rounded-md border p-2.5 text-xs sm:flex-row sm:items-start sm:gap-2"
              >
                <Badge
                  variant={riskBadgeVariant(risk.severity)}
                  className="w-fit shrink-0"
                >
                  {riskLabel(risk.severity)}
                </Badge>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{risk.title}</div>
                  <div className="break-all text-muted-foreground">
                    {risk.detail}
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {visibleGroups.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>当前筛选下没有命中风险的指纹项</EmptyTitle>
            <EmptyDescription>
              点击上方「显示全部」查看完整采集结果。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleGroups.map((group) => (
            <Card key={group.id} className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{group.title}</CardTitle>
                <CardDescription className="text-xs">
                  {group.description}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y border-t">
                  {group.items.map((item) => (
                    <div
                      key={item.key}
                      className="flex flex-col gap-1.5 px-4 py-2.5 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0 sm:w-56 sm:shrink-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium">
                          <span>{item.label}</span>
                          {item.risk ? (
                            <Badge variant={riskBadgeVariant(item.risk)}>
                              {riskLabel(item.risk)}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {item.source}
                        </div>
                      </div>
                      <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {item.status === "ok" && item.value ? (
                            <div className="break-all font-mono text-xs">
                              {item.value}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 text-muted-foreground">
                              {item.status === "restricted" ? (
                                <AlertTriangle className="size-3 shrink-0" />
                              ) : null}
                              <span>{statusText(item)}</span>
                            </div>
                          )}
                          {item.note ? (
                            <div className="mt-0.5 break-all text-[11px] text-muted-foreground">
                              {item.note}
                            </div>
                          ) : null}
                        </div>
                        {item.status === "ok" && item.value ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`复制${item.label}`}
                            onClick={() =>
                              void copyText(item.value ?? "", item.label)
                            }
                          >
                            <Copy />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Alert>
        <Info className="size-4" />
        <AlertTitle>ADB 采集边界说明</AlertTitle>
        <AlertDescription className="flex flex-col gap-1 text-xs">
          {data.limitations.map((text) => (
            <span key={text}>• {text}</span>
          ))}
        </AlertDescription>
      </Alert>
    </div>
  )
}
