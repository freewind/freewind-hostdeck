import type { CaddyRule, CaddyRuleInput } from "@shared/api-contract"
import { ActionButton } from "@web/components/ActionButton"
import { PageHeader } from "@web/components/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Button } from "@web/components/ui/button"
import { Skeleton } from "@web/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { useCaddy } from "@web/features/caddy/useCaddy"
import {
  CADDY_TABS,
  type CaddyTab,
  useCaddyTab,
} from "@web/features/caddy/useCaddyTab"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import {
  Check,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
} from "lucide-react"
import { useState } from "react"
import { changeSummaryOf } from "../format"
import { ApplyPanel } from "./ApplyPanel"
import { CertificatesCard } from "./CertificatesCard"
import { RuleFormDialog } from "./RuleFormDialog"
import { ExternalRulesSection, RuleList } from "./RuleList"
import { StatusPanel } from "./StatusPanel"
import { VersionPanel } from "./VersionPanel"

/**
 * Caddy 网关页：直接读取与编辑 Caddyfile，支持预检查、应用重载、
 * 绑定证书查看，以及一键启停 Caddy 服务。
 */
export const CaddyPage = () => {
  const model = useCaddy()
  const { tab, selectTab } = useCaddyTab()
  const data = model.data
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<CaddyRule | null>(null)
  const [applyConfirmOpen, setApplyConfirmOpen] = useState(false)
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false)
  const [ruleSearch, setRuleSearch] = useState("")

  useHistoryOverlay(applyConfirmOpen, () => setApplyConfirmOpen(false))
  useHistoryOverlay(stopConfirmOpen, () => setStopConfirmOpen(false))

  const openCreate = (): void => {
    model.clearFormFailure()
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (rule: CaddyRule): void => {
    model.clearFormFailure()
    setEditing(rule)
    setDialogOpen(true)
  }

  const submitForm = (input: CaddyRuleInput): Promise<boolean> =>
    editing === null ? model.create(input) : model.update(editing.id, input)

  if (model.isLoading) {
    return (
      <div className="flex flex-col gap-2 p-4">
        <PageHeader title="Caddy 网关" titleClassName="text-base" loading />
        <p className="text-sm text-muted-foreground">正在读取 Caddy 配置…</p>
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    )
  }

  if (model.isError || data === null) {
    return (
      <div className="p-4">
        <Alert variant="destructive">
          <AlertTitle>读取 Caddy 配置失败</AlertTitle>
          <AlertDescription>
            {model.error ?? "没有拿到配置文件数据，因此不显示规则与证书信息。"}
          </AlertDescription>
        </Alert>
        <Button
          variant="outline"
          className="mt-3 px-3"
          onClick={() => void model.refresh()}
        >
          <RefreshCw aria-hidden="true" />
          重新读取
        </Button>
      </div>
    )
  }

  const writeDisabledReason = model.online
    ? null
    : "离线状态下不能修改、检查、应用或控制 Caddy 服务。"
  const summary = changeSummaryOf(model.changes)
  const editBusy = model.applyBusy || model.restoreBusy || model.serviceBusy
  const applyBlocked =
    writeDisabledReason !== null || !data.writable || !model.hasUnappliedChanges

  const statusSummary = [
    data.status.processRunning ? "Caddy 运行中" : "Caddy 已停止",
    data.status.adminReachable ? "管理接口可达" : "管理接口不可达",
    data.status.managedRegionPresent ? "受管区域已建立" : "受管区域未建立",
    summary.total > 0 ? `未应用改动 ${summary.total} 处` : "与文件同步",
  ].join(" · ")

  const confirmApply = async (): Promise<void> => {
    const ok = await model.apply()
    if (ok) setApplyConfirmOpen(false)
  }

  const confirmStopService = async (): Promise<void> => {
    const ok = await model.controlService("stop")
    if (ok) setStopConfirmOpen(false)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeader
            title="Caddy 网关"
            titleClassName="text-base"
            loading={model.isLoading}
          />
          <p className="truncate text-xs text-muted-foreground">
            {statusSummary}
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data.status.processRunning ? (
              <>
                <ActionButton
                  variant="outline"
                  className="px-3"
                  busy={model.serviceBusy}
                  busyLabel="处理中"
                  disabled={writeDisabledReason !== null || model.applyBusy}
                  onClick={() => void model.controlService("restart")}
                >
                  <RotateCcw aria-hidden="true" />
                  重启服务
                </ActionButton>
                <ActionButton
                  variant="outline"
                  className="px-3 text-destructive"
                  busy={model.serviceBusy}
                  busyLabel="停止中"
                  disabled={writeDisabledReason !== null || model.applyBusy}
                  onClick={() => setStopConfirmOpen(true)}
                >
                  <Square aria-hidden="true" />
                  停止 Caddy
                </ActionButton>
              </>
            ) : (
              <ActionButton
                variant="outline"
                className="px-3"
                busy={model.serviceBusy}
                busyLabel="启动中"
                disabled={writeDisabledReason !== null || model.applyBusy}
                onClick={() => void model.controlService("start")}
              >
                <Play aria-hidden="true" />
                启动 Caddy
              </ActionButton>
            )}
            <Button
              variant="outline"
              className="shrink-0 px-3"
              disabled={model.isFetching}
              onClick={() => void model.refresh()}
            >
              <RefreshCw aria-hidden="true" />
              重新读取
            </Button>
          </div>
        </div>
        <CaddyTabNav tab={tab} selectTab={selectTab} />
      </header>

      {!model.online ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertTitle>当前处于离线状态</AlertTitle>
          <AlertDescription>{writeDisabledReason}</AlertDescription>
        </Alert>
      ) : null}

      {data.blockedReason ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertTitle>现在不能应用变更</AlertTitle>
          <AlertDescription>{data.blockedReason}</AlertDescription>
        </Alert>
      ) : null}

      {model.actionFailure ? (
        <Alert variant="destructive" className="mx-4 mt-3">
          <AlertTitle>刚才的操作没有完成</AlertTitle>
          <AlertDescription>{model.actionFailure}</AlertDescription>
        </Alert>
      ) : null}

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
        {tab === "rules" ? (
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-medium">规则编辑</h2>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {model.hasUnappliedChanges ? (
                  <Button
                    variant="ghost"
                    className="px-3"
                    disabled={editBusy}
                    onClick={model.discardDraft}
                  >
                    放弃改动
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  className="shrink-0 px-3"
                  disabled={editBusy || writeDisabledReason !== null}
                  onClick={openCreate}
                >
                  <Plus aria-hidden="true" />
                  新增规则
                </Button>
                <ActionButton
                  variant="outline"
                  className="shrink-0 px-3"
                  busy={model.checking}
                  busyLabel="检查中"
                  disabled={editBusy || writeDisabledReason !== null}
                  onClick={() => void model.check()}
                >
                  <ShieldCheck aria-hidden="true" />
                  检查
                </ActionButton>
                <ActionButton
                  className="shrink-0 px-4"
                  busy={model.applyBusy}
                  busyLabel="应用中"
                  disabled={applyBlocked || editBusy}
                  onClick={() => setApplyConfirmOpen(true)}
                >
                  <Check aria-hidden="true" />
                  应用
                </ActionButton>
              </div>
            </div>

            {model.checkResult ? (
              <Alert
                variant={model.checkResult.valid ? "default" : "destructive"}
              >
                <AlertTitle>
                  {model.checkResult.valid ? "检查通过" : "检查发现问题"}
                </AlertTitle>
                <AlertDescription>
                  <p>{model.checkResult.message}</p>
                  {model.checkResult.errors.length > 0 ? (
                    <ul className="mt-1 list-disc pl-4 text-xs">
                      {model.checkResult.errors.map((err) => (
                        <li key={err}>{err}</li>
                      ))}
                    </ul>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            <ExternalRulesSection
              externalRules={model.externalRules}
              unsupportedLines={model.unsupportedLines}
              unsupportedSamples={model.unsupportedSamples}
            />

            <RuleList
              rules={model.rules}
              busy={editBusy}
              disabledReason={writeDisabledReason}
              hasUnappliedChanges={model.hasUnappliedChanges}
              search={ruleSearch}
              onSearchChange={setRuleSearch}
              onEdit={openEdit}
              onSetEnabled={model.setEnabled}
              onDelete={model.remove}
            />

            <CertificatesCard certificates={model.certificates} />
          </div>
        ) : null}

        {tab === "preview" ? (
          <div className="flex min-w-0 flex-col gap-4">
            <StatusPanel
              status={data.status}
              hasUnappliedChanges={model.hasUnappliedChanges}
            />
            <CertificatesCard certificates={model.certificates} />
            <ApplyPanel
              changes={model.changes}
              previewText={model.previewText}
              writable={data.writable}
              blockedReason={data.blockedReason}
              hasUnappliedChanges={model.hasUnappliedChanges}
              checking={model.checking}
              checkResult={model.checkResult}
              busy={model.applyBusy}
              disabledReason={writeDisabledReason}
              onCheck={model.check}
              onApply={model.apply}
              onDiscard={model.discardDraft}
            />
          </div>
        ) : null}

        {tab === "versions" ? (
          <VersionPanel
            versions={model.versions}
            isLoading={model.versionsLoading}
            error={model.versionsError}
            busy={model.restoreBusy}
            disabledReason={writeDisabledReason}
            onRestore={model.restore}
          />
        ) : null}
      </div>

      {dialogOpen ? (
        <RuleFormDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          rule={editing}
          busy={editBusy}
          failure={model.formFailure}
          onSubmit={submitForm}
        />
      ) : null}

      <AlertDialog open={applyConfirmOpen} onOpenChange={setApplyConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>保存并应用到 Caddyfile？</AlertDialogTitle>
            <AlertDialogDescription>
              这次会{summary.text || "更新受管区域"}
              ，共 {summary.total} 处改动；确认后先校验语法并备份当前
              Caddyfile， 再写入受管区域；若 Caddy 正在运行则平滑重载。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={model.applyBusy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              busy={model.applyBusy}
              busyLabel="应用中"
              onClick={() => void confirmApply()}
            >
              应用
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={stopConfirmOpen} onOpenChange={setStopConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>停止 Caddy 服务？</AlertDialogTitle>
            <AlertDialogDescription>
              将停止服务 {data.status.launchdLabel}
              ，所有通过 Caddy
              网关转发的域名与端口入口会立即中断，直到再次启动。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={model.serviceBusy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={model.serviceBusy}
              busyLabel="停止中"
              onClick={() => void confirmStopService()}
            >
              停止 Caddy
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

const CaddyTabNav = (props: {
  tab: CaddyTab
  selectTab: (tab: CaddyTab) => void
}) => (
  <ToggleGroup
    variant="outline"
    className="flex-wrap"
    value={[props.tab]}
    onValueChange={(values) => {
      const next = values[0]
      if (next) props.selectTab(next as CaddyTab)
    }}
  >
    {CADDY_TABS.map((item) => (
      <ToggleGroupItem key={item.key} value={item.key} className="px-3">
        {item.label}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
)
