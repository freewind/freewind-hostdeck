import type {
  CaddyRuleChanges,
  CaddyValidateResult,
} from "@shared/api-contract"
import { ActionButton } from "@web/components/ActionButton"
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
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useState } from "react"
import { changeSummaryOf, describeChanges } from "../format"

type ApplyPanelProps = {
  changes: CaddyRuleChanges
  previewText: string
  writable: boolean
  blockedReason: string | null
  hasUnappliedChanges: boolean
  checking: boolean
  checkResult: CaddyValidateResult | null
  busy: boolean
  disabledReason: string | null
  onCheck: () => Promise<CaddyValidateResult | null>
  onApply: () => Promise<boolean>
  onDiscard: () => void
}

/**
 * 变更预览、检查与应用：展示草稿相对当前 Caddyfile 的改动及即将写入的正文。
 */
export const ApplyPanel = (props: ApplyPanelProps) => {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const groups = describeChanges(props.changes)
  const summary = changeSummaryOf(props.changes)

  useHistoryOverlay(confirmOpen, () => setConfirmOpen(false))

  const blockedHint =
    props.disabledReason ?? (props.writable ? null : props.blockedReason)
  const applyDisabled = blockedHint !== null || !props.hasUnappliedChanges

  const apply = async (): Promise<boolean> => {
    const done = await props.onApply()
    if (done) setConfirmOpen(false)
    return done
  }

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">变更预览</CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3 px-4">
        <p className="text-xs text-muted-foreground">
          {summary.total === 0
            ? "当前页面规则与 Caddyfile 一致，没有未应用的改动。"
            : `相对当前 Caddyfile 共 ${summary.total} 处改动：${summary.text}。`}
        </p>

        {groups.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {groups.map((group) => (
              <li key={group.key} className="flex flex-col gap-1">
                <span className="text-xs font-medium">
                  {group.label}（{group.items.length}）
                </span>
                <ul className="flex flex-col gap-0.5">
                  {group.items.map((item) => (
                    <li
                      key={`${group.key}-${item}`}
                      className="text-xs break-words text-muted-foreground"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : null}

        {props.checkResult ? (
          <Alert variant={props.checkResult.valid ? "default" : "destructive"}>
            <AlertTitle>
              {props.checkResult.valid ? "检查通过" : "检查未通过"}
            </AlertTitle>
            <AlertDescription>
              <p>{props.checkResult.message}</p>
              {props.checkResult.errors.length > 0 ? (
                <ul className="mt-1 list-disc pl-4 text-xs">
                  {props.checkResult.errors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium">将要写入受管区域的正文</span>
          {props.previewText === "" ? (
            <p className="text-xs text-muted-foreground">
              受管区域里没有任何规则。
            </p>
          ) : (
            <div className="max-w-full overflow-x-auto rounded-md border bg-muted/40">
              <pre className="w-max min-w-full p-3 font-mono text-xs whitespace-pre">
                {props.previewText}
              </pre>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            variant="outline"
            className="px-3"
            busy={props.checking}
            busyLabel="检查中"
            disabled={props.busy || props.disabledReason !== null}
            onClick={() => void props.onCheck()}
          >
            检查
          </ActionButton>
          <ActionButton
            className="px-4"
            busy={props.busy}
            busyLabel="应用中"
            disabled={applyDisabled}
            onClick={() => setConfirmOpen(true)}
          >
            应用
          </ActionButton>
          {props.hasUnappliedChanges ? (
            <Button
              variant="ghost"
              className="px-3"
              disabled={props.busy}
              onClick={props.onDiscard}
            >
              放弃改动
            </Button>
          ) : null}
          {blockedHint ? (
            <p className="text-xs text-muted-foreground" role="status">
              现在不能应用：{blockedHint}
            </p>
          ) : null}
        </div>
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>保存并应用到 Caddyfile？</AlertDialogTitle>
            <AlertDialogDescription>
              这次会{summary.text || "更新受管区域"}
              ，共 {summary.total} 处改动；确认后先校验并备份当前 Caddyfile，
              再写入受管区域；若 Caddy 正在运行则平滑重载。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={props.busy}>取消</AlertDialogCancel>
            <ActionButton
              busy={props.busy}
              busyLabel="应用中"
              onClick={() => void apply()}
            >
              应用
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
