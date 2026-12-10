import type { CaddyValidateResult } from "@shared/api-contract"
import { ActionButton } from "@web/components/custom/ActionButton"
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
  BARE_IDEA_EDITOR_FEATURES,
  getSharedIdeaEditorPlugins,
  useEditorKeymapStore,
} from "@web/hooks/use-editor-keymap"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { Check, ShieldCheck } from "lucide-react"
import { useState } from "react"
import { IdeaEditor } from "@/components/freewind/idea-editor"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"

type ConfigEditorPanelProps = {
  configFile: string
  content: string
  hasChanges: boolean
  checking: boolean
  checkResult: CaddyValidateResult | null
  busy: boolean
  disabledReason: string | null
  onChange: (next: string) => void
  onCheck: () => Promise<CaddyValidateResult | null>
  onApply: () => Promise<boolean>
  onDiscard: () => void
}

/** 直接编辑完整 Caddyfile：支持检查语法、放弃改动与保存并应用。 */
export const ConfigEditorPanel = (props: ConfigEditorPanelProps) => {
  const keymap = useEditorKeymapStore((s) => s.keymap)
  const setKeymap = useEditorKeymapStore((s) => s.setKeymap)
  const [confirmOpen, setConfirmOpen] = useState(false)
  useHistoryOverlay(confirmOpen, () => setConfirmOpen(false))

  const applyDisabled =
    props.busy || props.disabledReason !== null || !props.hasChanges

  const confirmApply = async (): Promise<void> => {
    const ok = await props.onApply()
    if (ok) setConfirmOpen(false)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">配置文件原文</h2>
          <p className="truncate font-mono text-xs text-muted-foreground">
            {props.configFile}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {props.hasChanges ? (
            <Button
              variant="ghost"
              className="px-3"
              disabled={props.busy}
              onClick={props.onDiscard}
            >
              放弃改动
            </Button>
          ) : null}
          <ActionButton
            variant="outline"
            className="shrink-0 px-3"
            busy={props.checking}
            busyLabel="检查中"
            disabled={props.busy || props.disabledReason !== null}
            onClick={() => void props.onCheck()}
          >
            <ShieldCheck aria-hidden="true" />
            检查
          </ActionButton>
          <ActionButton
            className="shrink-0 px-4"
            busy={props.busy}
            busyLabel="应用中"
            disabled={applyDisabled}
            onClick={() => setConfirmOpen(true)}
          >
            <Check aria-hidden="true" />
            应用
          </ActionButton>
        </div>
      </div>

      {props.checkResult ? (
        <Alert variant={props.checkResult.valid ? "default" : "destructive"}>
          <AlertTitle>
            {props.checkResult.valid ? "检查通过" : "检查发现问题"}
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

      <IdeaEditor
        aria-label="Caddyfile 配置内容"
        value={props.content}
        defaultLanguage="plaintext"
        plugins={getSharedIdeaEditorPlugins()}
        features={BARE_IDEA_EDITOR_FEATURES}
        keymapLayout="none"
        keymap={keymap}
        onKeymapChange={setKeymap}
        disabled={props.busy}
        height={460}
        onValueChange={props.onChange}
      />

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>保存并应用 Caddyfile？</AlertDialogTitle>
            <AlertDialogDescription>
              将把当前编辑器里的完整内容写入{" "}
              <code className="font-mono">{props.configFile}</code>
              ，写入前会自动备份原文件并做官方语法校验；若 Caddy
              正在运行则平滑重载。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={props.busy}>取消</AlertDialogCancel>
            <ActionButton
              busy={props.busy}
              busyLabel="应用中"
              onClick={() => void confirmApply()}
            >
              应用
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
