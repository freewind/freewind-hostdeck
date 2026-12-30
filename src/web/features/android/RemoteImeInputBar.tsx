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
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Label } from "@freewind-ui/primitives/label"
import { Switch } from "@freewind-ui/primitives/switch"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  AndroidImeEditorAction,
  AndroidImeInputBody,
} from "@shared/api-contract"
import {
  ArrowLeft,
  ArrowRight,
  CornerDownLeft,
  Delete,
  Eraser,
  Keyboard,
  RefreshCw,
  Search,
  Send,
  Undo2,
} from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { toast } from "sonner"
import {
  useAndroidImeStatus,
  useSendAndroidImeInput,
  useSwitchAndroidIme,
} from "./queries"

const isIpSerial = (serial: string | null | undefined): boolean =>
  Boolean(serial && /^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(serial.trim()))

type RemoteImeInputBarProps = {
  /** 目标 ADB 序列号；在直连 Android 节点模式下可为空。 */
  serial?: string | null
  /** 若传入则路由到该主机；不传则请求当前选中的主机（Android 节点直连或 Mac 代理）。 */
  hostId?: string
  /** 当前是否处于直接连接 Android 节点模式（直连模式下无需 IP:端口 序列号）。 */
  directNode?: boolean
  title?: string
}

export const RemoteImeInputBar = ({
  serial = null,
  hostId,
  directNode = false,
  title = "远程输入法（中文 / 符号 / 不乱序）",
}: RemoteImeInputBarProps) => {
  const canQuery = directNode || isIpSerial(serial)
  const effectiveSerial = directNode ? undefined : (serial ?? undefined)

  const statusQuery = useAndroidImeStatus(effectiveSerial, hostId, canQuery)
  const switchMutation = useSwitchAndroidIme(effectiveSerial, hostId)
  const inputMutation = useSendAndroidImeInput(effectiveSerial, hostId)

  const [text, setText] = useState("")
  const [clearFirst, setClearFirst] = useState(false)
  const [sendEnter, setSendEnter] = useState(false)
  const [restoreAfter, setRestoreAfter] = useState(false)

  const status = statusQuery.data
  const busy = switchMutation.isPending || inputMutation.isPending

  const sendPayload = async (
    payload: Omit<
      AndroidImeInputBody,
      | "serial"
      | "clearFirst"
      | "deleteCount"
      | "metaState"
      | "autoSwitch"
      | "restoreAfter"
    > & {
      clearFirst?: boolean
      deleteCount?: number
      metaState?: number
      autoSwitch?: boolean
      restoreAfter?: boolean
    },
    successTip?: string
  ) => {
    try {
      const res = await inputMutation.mutateAsync({
        ...(effectiveSerial ? { serial: effectiveSerial } : {}),
        clearFirst: payload.clearFirst ?? false,
        deleteCount: payload.deleteCount ?? 0,
        metaState: payload.metaState ?? 0,
        autoSwitch: payload.autoSwitch ?? true,
        restoreAfter: payload.restoreAfter ?? false,
        ...(payload.text !== undefined ? { text: payload.text } : {}),
        ...(payload.keycode !== undefined ? { keycode: payload.keycode } : {}),
        ...(payload.editorAction !== undefined
          ? { editorAction: payload.editorAction }
          : {}),
      })
      if (successTip) toast.success(successTip)
      else if (res.switched) toast.success(res.message)
      return true
    } catch {
      return false
    }
  }

  const handleSendText = async () => {
    if (!text && !clearFirst) return
    const ok = await sendPayload(
      {
        text,
        clearFirst,
        restoreAfter,
        ...(sendEnter ? { editorAction: "default" } : {}),
      },
      "已发送到手机焦点输入框"
    )
    if (ok) setText("")
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      if (text || clearFirst) {
        void handleSendText()
      }
    }
  }

  const handleAction = (editorAction: AndroidImeEditorAction) => {
    void sendPayload({ editorAction, restoreAfter: false })
  }

  const handleKey = (keycode: string) => {
    void sendPayload({ keycode, restoreAfter: false })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Keyboard className="size-4" />
          <CardTitle className="text-base">{title}</CardTitle>
          {status ? (
            <>
              <Badge variant={status.active ? "default" : "secondary"}>
                {status.active ? "已激活" : "未激活"}
              </Badge>
              <Badge variant={status.inputReady ? "default" : "outline"}>
                {status.inputReady ? "焦点就绪" : "等待聚焦"}
              </Badge>
              {status.focusedPackage ? (
                <Badge variant="outline" className="font-mono text-xs">
                  {status.focusedPackage}
                </Badge>
              ) : null}
            </>
          ) : null}
        </div>
        {canQuery ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={statusQuery.isFetching}
              onClick={() => void statusQuery.refetch()}
            >
              <RefreshCw />
              刷新
            </Button>
            {status?.active ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !status.canAutoSwitch}
                onClick={() =>
                  switchMutation.mutate({
                    action: "restore",
                    ...(effectiveSerial ? { serial: effectiveSerial } : {}),
                  })
                }
              >
                <Undo2 />
                切回原输入法
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={busy || (status ? !status.canAutoSwitch : false)}
                onClick={() =>
                  switchMutation.mutate({
                    action: "enable",
                    ...(effectiveSerial ? { serial: effectiveSerial } : {}),
                  })
                }
              >
                切换到远程输入法
              </Button>
            )}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!canQuery ? (
          <Alert>
            <AlertTitle>请选择无线 ADB 设备（IP:端口）</AlertTitle>
            <AlertDescription className="text-xs">
              远程输入法通过手机端 HostDeck Android Agent 的 HTTP 接口直连（端口
              51510），当前设备序列号{" "}
              <code className="font-mono">{serial ?? "未选择"}</code> 不是局域网
              IP 连接。
            </AlertDescription>
          </Alert>
        ) : null}

        {canQuery && statusQuery.error ? (
          <Alert variant="destructive">
            <AlertTitle>未能连接远程输入法接口</AlertTitle>
            <AlertDescription className="text-xs">
              {statusQuery.error.message}
              。请确认手机已安装最新版 HostDeck Android Agent 且局域网 51510
              端口可达。
            </AlertDescription>
          </Alert>
        ) : null}

        {status && !status.canAutoSwitch && !status.active ? (
          <Alert>
            <AlertTitle>无法自动切换输入法</AlertTitle>
            <AlertDescription className="text-xs">
              请在手机授权{" "}
              <code className="font-mono">WRITE_SECURE_SETTINGS</code>
              、Shizuku 或 Root；或先在手机「系统设置 → 输入法」中手动启用并切到
              「HostDeck 远程输入」。
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-col gap-2">
          <Label htmlFor="remote-ime-textarea" className="text-xs">
            输入文本（支持中文、Emoji 与特殊符号，Enter 发送，Shift+Enter 换行）
          </Label>
          <Textarea
            id="remote-ime-textarea"
            rows={2}
            value={text}
            disabled={!canQuery || busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="在此输入任意中文、英文、数字、符号或网址，发送后直接提交到手机焦点输入框…"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="remote-ime-clear"
                checked={clearFirst}
                onCheckedChange={setClearFirst}
              />
              <Label htmlFor="remote-ime-clear" className="text-xs font-normal">
                发送前清空
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="remote-ime-enter"
                checked={sendEnter}
                onCheckedChange={setSendEnter}
              />
              <Label htmlFor="remote-ime-enter" className="text-xs font-normal">
                发送后回车
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="remote-ime-restore"
                checked={restoreAfter}
                onCheckedChange={setRestoreAfter}
              />
              <Label
                htmlFor="remote-ime-restore"
                className="text-xs font-normal"
              >
                发送后切回原输入法
              </Label>
            </div>
          </div>

          <Button
            size="sm"
            disabled={!canQuery || busy || (!text && !clearFirst)}
            onClick={() => void handleSendText()}
          >
            <Send />
            发送文本
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => void sendPayload({ deleteCount: 1 })}
            aria-label="退格"
          >
            <Delete />
            退格
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => void sendPayload({ clearFirst: true, text: "" })}
            aria-label="清空输入框"
          >
            <Eraser />
            清空
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleAction("default")}
          >
            <CornerDownLeft />
            回车/完成
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleAction("search")}
          >
            <Search />
            搜索
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleAction("send")}
          >
            <Send />
            触发发送
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleAction("newline")}
          >
            换行
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleKey("KEYCODE_TAB")}
          >
            Tab
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleKey("KEYCODE_DPAD_LEFT")}
            aria-label="光标左移"
          >
            <ArrowLeft />
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleKey("KEYCODE_DPAD_RIGHT")}
            aria-label="光标右移"
          >
            <ArrowRight />
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canQuery || busy}
            onClick={() => handleKey("KEYCODE_ESCAPE")}
          >
            Esc
          </Button>
        </div>

        {statusQuery.data && inputMutation.error ? (
          <Alert variant="destructive">
            <AlertTitle>输入失败</AlertTitle>
            <AlertDescription className="text-xs">
              {inputMutation.error.message}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
