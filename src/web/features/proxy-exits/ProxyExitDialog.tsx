import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { ProxyExit, UpsertProxyExitBody } from "@shared/api-contract"
import { PROXY_EXIT_ID_PATTERN } from "@shared/api-contract/schemas/proxy-exits"
import { describeError } from "@shared/format"
import { useState } from "react"

const ProxyExitDialogForm = (props: {
  editing: ProxyExit | null
  availableTargets: readonly string[]
  suggestedPort: number
  isPending: boolean
  onClose: () => void
  onSubmit: (body: UpsertProxyExitBody) => Promise<void>
}) => {
  const { editing, availableTargets, suggestedPort } = props
  const isEditing = editing !== null

  const [id, setId] = useState(editing?.id ?? "")
  const [name, setName] = useState(editing?.name ?? "")
  const [port, setPort] = useState(String(editing?.port ?? suggestedPort))
  const [engineTarget, setEngineTarget] = useState(
    editing?.engineTarget ?? availableTargets[0] ?? ""
  )
  const [description, setDescription] = useState(editing?.description ?? "")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setErrorMsg(null)
    const cleanId = id.trim()
    if (!PROXY_EXIT_ID_PATTERN.test(cleanId)) {
      setErrorMsg("出口 ID 仅允许小写字母、数字与连字符（1–32 位）")
      return
    }
    const portNum = Number(port)
    if (!Number.isInteger(portNum) || portNum < 1024 || portNum > 65535) {
      setErrorMsg("端口需为 1024–65535 之间的整数")
      return
    }
    if (!name.trim()) {
      setErrorMsg("请输入出口名称")
      return
    }
    if (!engineTarget.trim()) {
      setErrorMsg("请填写或选择绑定的策略组")
      return
    }
    try {
      await props.onSubmit({
        id: cleanId,
        name: name.trim(),
        port: portNum,
        protocol: "socks5",
        engineTarget: engineTarget.trim(),
        description: description.trim(),
      })
      props.onClose()
    } catch (error) {
      setErrorMsg(describeError(error))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? "编辑代理出口" : "新增代理出口"}</DialogTitle>
        <DialogDescription>
          上层浏览器与账号只认「出口 ID」和固定 socks5
          端口，底层策略组可随时调整而不影响业务。
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <form
          id="hd-proxy-exit-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-4"
        >
          {errorMsg ? <FieldError>{errorMsg}</FieldError> : null}
          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="exit-id">出口 ID</FieldLabel>
                <Input
                  id="exit-id"
                  value={id}
                  disabled={isEditing}
                  onChange={(e) => setId(e.target.value)}
                  placeholder="如 us-vps / jp / sg"
                />
                <FieldDescription>稳定语义标识，不带引擎名</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="exit-port">本地监听端口</FieldLabel>
                <Input
                  id="exit-port"
                  type="number"
                  min={1024}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
                <FieldDescription>建议 10001–10099</FieldDescription>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="exit-name">显示名称</FieldLabel>
              <Input
                id="exit-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如 美国独享 VPS / 日本节点"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="exit-target">底层绑定策略组</FieldLabel>
              <Input
                id="exit-target"
                list="hd-proxy-exit-targets"
                value={engineTarget}
                onChange={(e) => setEngineTarget(e.target.value)}
                placeholder="如 exit-us-vps / AI美国"
              />
              <datalist id="hd-proxy-exit-targets">
                {availableTargets.map((target) => (
                  <option key={target} value={target} />
                ))}
                <option value="DIRECT" />
              </datalist>
              <FieldDescription>
                保存后需点击右上角「应用到引擎」写入配置并热重载。
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="exit-desc">备注</FieldLabel>
              <Textarea
                id="exit-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="如 独享 VPS，用于主力账号"
              />
            </Field>
          </FieldGroup>
        </form>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={props.onClose}>
          取消
        </Button>
        <Button
          type="submit"
          form="hd-proxy-exit-form"
          disabled={props.isPending}
        >
          {props.isPending ? "保存中…" : "保存出口"}
        </Button>
      </DialogFooter>
    </>
  )
}

export const ProxyExitDialog = (props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: ProxyExit | null
  availableTargets: readonly string[]
  suggestedPort: number
  isPending: boolean
  onSubmit: (body: UpsertProxyExitBody) => Promise<void>
}) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      {props.open ? (
        <ProxyExitDialogForm
          key={props.editing?.id ?? `new-${props.suggestedPort}`}
          editing={props.editing}
          availableTargets={props.availableTargets}
          suggestedPort={props.suggestedPort}
          isPending={props.isPending}
          onClose={() => props.onOpenChange(false)}
          onSubmit={props.onSubmit}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)
