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
  CHROME_OPEN_TARGETS,
  type ChromeOpenTargetKey,
  formatAccountDateTime,
  formatAccountRelativeTime,
  maskAccountSecret,
} from "@shared/accounts"
import type { GoogleAssetAccount } from "@shared/api-contract"
import {
  checkinGoogleAsset,
  fetchGoogleAssetLogs,
  openGoogleAssetInChrome,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Pencil,
} from "lucide-react"
import { useState } from "react"
import {
  accountsKeys,
  formatDaysRemainingLabel,
  GOOGLE_LOG_ACTION_META,
  GOOGLE_SOURCE_LABELS,
  GOOGLE_STATUS_META,
  KEEPALIVE_HEALTH_META,
} from "./shared"

export const GoogleAccountDetailDrawer = ({
  account,
  open,
  onOpenChange,
  onEdit,
  onMutated,
}: {
  account: GoogleAssetAccount | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (account: GoogleAssetAccount) => void
  onMutated: () => Promise<void>
}) => {
  const [revealPassword, setRevealPassword] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)

  const logsQuery = useQuery({
    queryKey: accountsKeys.googleLogs(account?.id),
    queryFn: () => fetchGoogleAssetLogs({ accountId: account?.id, limit: 30 }),
    enabled: open && account !== null,
  })

  if (!account) return null

  const statusMeta = GOOGLE_STATUS_META[account.status]
  const healthMeta = KEEPALIVE_HEALTH_META[account.keepalive.health]

  const handleCheckin = async () => {
    setBusyAction("checkin")
    try {
      await checkinGoogleAsset(account.id, { note: "详情抽屉人工保活打卡" })
      toast.success(`已完成 ${account.email} 保活打卡`)
      await onMutated()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusyAction(null)
    }
  }

  const handleOpenChrome = async (
    profileDir?: string,
    target: ChromeOpenTargetKey = "myaccount"
  ) => {
    const key = `${profileDir ?? "default"}:${target}`
    setBusyAction(key)
    try {
      const res = await openGoogleAssetInChrome(account.id, {
        profileDir,
        target,
      })
      toast.success(res.message)
      await onMutated()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusyAction(null)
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
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt={account.displayName || account.email}
                className="size-10 shrink-0 rounded-full border border-border object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                {(account.displayName || account.email)
                  .slice(0, 1)
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <DrawerTitle className="truncate">{account.email}</DrawerTitle>
                <CopyButton value={account.email} size="icon-sm" />
              </div>
              <DrawerDescription className="flex flex-wrap items-center gap-2 pt-1">
                <span>{account.displayName || "未命名账号"}</span>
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
              loading={busyAction === "checkin"}
              onClick={() => void handleCheckin()}
            >
              <CheckCircle2 />
              <span>立即保活打卡</span>
            </Button>
            {account.chromeProfiles.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                loading={
                  busyAction ===
                  `${account.chromeProfiles[0]?.profileDir}:myaccount`
                }
                onClick={() =>
                  void handleOpenChrome(
                    account.chromeProfiles[0]?.profileDir,
                    "myaccount"
                  )
                }
              >
                <Globe />
                <span>Chrome 打开账号页</span>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => onEdit(account)}>
              <Pencil />
              <span>编辑资料</span>
            </Button>
          </div>
          <section className="flex flex-col gap-2.5">
            <SectionLabel>凭据与恢复信息</SectionLabel>
            <DetailList columns={2}>
              <DetailItem label="密码" mono fullWidth>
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
              <DetailItem label="辅助邮箱" mono>
                {account.recoveryEmail || "—"}
              </DetailItem>
              <DetailItem label="绑定手机号" mono>
                {account.recoveryPhone || "—"}
              </DetailItem>
              <DetailItem label="2FA / 恢复说明" fullWidth>
                {account.totpNote || "—"}
              </DetailItem>
            </DetailList>
          </section>
          <Separator />
          <section className="flex flex-col gap-2.5">
            <SectionLabel count={account.chromeProfiles.length}>
              已关联本机 Chrome Profile
            </SectionLabel>
            {account.chromeProfiles.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                当前未关联到本机 Chrome Profile（可通过“Chrome
                发现”页同步绑定）。
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {account.chromeProfiles.map((profile) => (
                  <div
                    key={profile.profileDir}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-border bg-subtle/30 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        <Globe className="size-3.5 text-muted-foreground" />
                        <span className="truncate">{profile.profileName}</span>
                        <Badge variant="outline" size="sm">
                          {profile.profileDir}
                        </Badge>
                        {profile.isPrimary ? (
                          <Badge variant="info" size="sm">
                            主号
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Chrome 活跃：
                        {formatAccountRelativeTime(profile.activeTimeMs)}（
                        {formatAccountDateTime(profile.activeTimeMs)}）
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {(
                        Object.keys(
                          CHROME_OPEN_TARGETS
                        ) as ChromeOpenTargetKey[]
                      ).map((targetKey) => (
                        <Button
                          key={targetKey}
                          type="button"
                          size="sm"
                          variant="ghost"
                          loading={
                            busyAction === `${profile.profileDir}:${targetKey}`
                          }
                          onClick={() =>
                            void handleOpenChrome(profile.profileDir, targetKey)
                          }
                        >
                          <ExternalLink />
                          <span>
                            {targetKey === "myaccount"
                              ? "账号"
                              : targetKey === "gmail"
                                ? "Gmail"
                                : "One"}
                          </span>
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
          <Separator />
          <section className="flex flex-col gap-2.5">
            <SectionLabel>元数据与保活策略</SectionLabel>
            <DetailList columns={2}>
              <DetailItem label="来源">
                {GOOGLE_SOURCE_LABELS[account.source]}
              </DetailItem>
              <DetailItem label="保活周期">
                每 {account.keepaliveIntervalDays} 天
              </DetailItem>
              <DetailItem label="最近活跃">
                {formatAccountDateTime(account.lastActiveAt)}
              </DetailItem>
              <DetailItem label="最近打卡">
                {formatAccountDateTime(account.lastKeepaliveAt)}
              </DetailItem>
              <DetailItem label="下次建议保活">
                {formatAccountDateTime(account.keepalive.nextDueAt)}
              </DetailItem>
              <DetailItem label="Gaia ID" mono>
                {account.gaiaId || "—"}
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
              保活与变更流水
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
                  const meta = GOOGLE_LOG_ACTION_META[entry.action]
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-border px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant={meta.variant} size="sm">
                          {meta.label}
                        </Badge>
                        <span className="text-muted-foreground tabular-nums">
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
