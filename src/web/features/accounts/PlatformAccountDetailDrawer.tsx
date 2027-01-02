import { CopyButton } from "@freewind-ui/components/copy-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  DetailItem,
  DetailList,
  SectionLabel,
} from "@freewind-ui/primitives/detail-list"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@freewind-ui/primitives/drawer"
import { Separator } from "@freewind-ui/primitives/separator"
import { toast } from "@freewind-ui/primitives/sonner"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import {
  type AccountPlatformDefinition,
  formatAccountDateTime,
  maskAccountSecret,
} from "@shared/accounts"
import type { PlatformAssetAccount } from "@shared/api-contract"
import {
  checkinPlatformAsset,
  fetchPlatformAssetLogs,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import { CheckCircle2, Eye, EyeOff, Pencil } from "lucide-react"
import { useState } from "react"
import {
  accountsKeys,
  formatDaysRemainingLabel,
  KEEPALIVE_HEALTH_META,
  PLATFORM_STATUS_META,
  RECORD_LOG_ACTION_META,
  RECORD_SOURCE_LABELS,
} from "./shared"

type PlatformAccountDetailDrawerProps = {
  config: AccountPlatformDefinition
  account: PlatformAssetAccount | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (account: PlatformAssetAccount) => void
  onMutated: () => Promise<void>
}

export const PlatformAccountDetailDrawer = ({
  config,
  account,
  open,
  onOpenChange,
  onEdit,
  onMutated,
}: PlatformAccountDetailDrawerProps) => {
  const [revealPassword, setRevealPassword] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)

  const logsQuery = useQuery({
    queryKey: accountsKeys.platformLogs(config.id, account?.id),
    queryFn: () =>
      fetchPlatformAssetLogs(config.id, { accountId: account?.id, limit: 30 }),
    enabled: open && account !== null,
  })

  if (!account) return null

  const statusMeta = PLATFORM_STATUS_META[account.status]
  const healthMeta = KEEPALIVE_HEALTH_META[account.keepalive.health]

  const handleCheckin = async () => {
    setCheckingIn(true)
    try {
      await checkinPlatformAsset(config.id, account.id, {
        note: "详情抽屉人工登录保活打卡",
      })
      toast.success(`已完成 ${config.name} 账号 ${account.handle} 保活打卡`)
      await onMutated()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setCheckingIn(false)
    }
  }

  return (
    <Drawer
      direction="right"
      open={open}
      onOpenChange={(next) => {
        if (!next) setRevealPassword(false)
        onOpenChange(next)
      }}
    >
      <DrawerContent className="w-[min(32rem,94vw)]">
        <DrawerHeader className="border-b border-border pb-3">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
              {config.shortName.slice(0, 2)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <DrawerTitle className="truncate font-mono">
                  {account.handle}
                </DrawerTitle>
                <CopyButton
                  value={account.handle}
                  size="icon-sm"
                  copyLabel={`复制 ${config.handleLabel}`}
                />
              </div>
              <DrawerDescription className="flex flex-wrap items-center gap-2 pt-1">
                <span>{account.displayName || "未设名称"}</span>
                <StatusDot tone={statusMeta.dotTone} label={statusMeta.label} />
                <Badge variant={healthMeta.badgeVariant}>
                  {healthMeta.label} ·{" "}
                  {formatDaysRemainingLabel(
                    account.keepalive.health,
                    account.keepalive.daysRemaining
                  )}
                </Badge>
              </DrawerDescription>
            </div>
          </div>
        </DrawerHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              loading={checkingIn}
              onClick={() => void handleCheckin()}
            >
              <CheckCircle2 />
              <span>立即保活打卡</span>
            </Button>
            <Button size="sm" variant="outline" onClick={() => onEdit(account)}>
              <Pencil />
              <span>编辑资料</span>
            </Button>
          </div>

          <section className="flex flex-col gap-2.5">
            <SectionLabel>凭据与绑定安全</SectionLabel>
            <DetailList columns={2}>
              <DetailItem label={config.passwordLabel} mono fullWidth>
                <div className="flex items-center gap-2">
                  <span className="break-all">
                    {account.password
                      ? revealPassword
                        ? account.password
                        : maskAccountSecret(account.password)
                      : "未填写"}
                  </span>
                  {account.password ? (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={revealPassword ? "隐藏密码" : "显示密码"}
                        onClick={() => setRevealPassword((prev) => !prev)}
                      >
                        {revealPassword ? <EyeOff /> : <Eye />}
                      </Button>
                      <CopyButton value={account.password} size="icon-sm" />
                    </>
                  ) : null}
                </div>
              </DetailItem>
              <DetailItem label={config.boundEmailLabel} mono>
                {account.boundEmail || "—"}
              </DetailItem>
              <DetailItem label={config.boundPhoneLabel} mono>
                {account.boundPhone || "—"}
              </DetailItem>
              <DetailItem label="来源">
                {RECORD_SOURCE_LABELS[account.source]}
              </DetailItem>
              <DetailItem label="保活周期">
                每 {account.keepaliveIntervalDays} 天
              </DetailItem>
              <DetailItem label={config.securityNoteLabel} fullWidth>
                {account.securityNote || "—"}
              </DetailItem>
            </DetailList>
          </section>

          <Separator />

          <section className="flex flex-col gap-2.5">
            <SectionLabel>时间线与用途标签</SectionLabel>
            <DetailList columns={2}>
              <DetailItem label="登记注册时间">
                {formatAccountDateTime(account.registeredAt)}
              </DetailItem>
              <DetailItem label="最近活跃">
                {formatAccountDateTime(account.lastActiveAt)}
              </DetailItem>
              <DetailItem label="下次建议保活" fullWidth>
                {formatAccountDateTime(account.keepalive.nextDueAt)}
              </DetailItem>
            </DetailList>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {account.services.map((srv) => (
                <Badge key={srv} variant="secondary">
                  {srv}
                </Badge>
              ))}
              {account.tags.map((tag) => (
                <Badge key={tag} variant="outline">
                  #{tag}
                </Badge>
              ))}
            </div>

            {account.notes ? (
              <div className="whitespace-pre-wrap rounded-[var(--radius-md)] border border-border bg-subtle/30 p-2.5 text-xs leading-relaxed text-foreground">
                {account.notes}
              </div>
            ) : null}
          </section>

          <Separator />

          <section className="flex flex-col gap-2.5">
            <SectionLabel count={logsQuery.data?.logs.length}>
              操作与保活流水
            </SectionLabel>
            {logsQuery.isLoading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Spinner size="sm" />
                <span>加载流水中...</span>
              </div>
            ) : (logsQuery.data?.logs.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">暂无操作记录</p>
            ) : (
              <div className="flex flex-col gap-2">
                {logsQuery.data?.logs.map((entry) => {
                  const meta = RECORD_LOG_ACTION_META[entry.action]
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-border px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant={meta.variant} size="sm">
                          {meta.label}
                        </Badge>
                        <span className="font-mono text-muted-foreground tabular-nums">
                          {formatAccountDateTime(entry.createdAt)}
                        </span>
                      </div>
                      <p className="text-foreground">{entry.detail}</p>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        <DrawerFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
