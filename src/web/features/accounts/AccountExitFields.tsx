import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input } from "@freewind-ui/primitives/input"

/** 三个账号表单共用的出口 / 浏览器 Profile / 注册 IP 绑定字段。 */
export const AccountExitFields = (props: {
  idPrefix: string
  exitId: string
  browserProfile: string
  registeredIp: string
  onExitIdChange: (value: string) => void
  onBrowserProfileChange: (value: string) => void
  onRegisteredIpChange: (value: string) => void
}) => (
  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
    <Field>
      <FieldLabel htmlFor={`${props.idPrefix}-exit-id`}>
        代理出口 ID（可选）
      </FieldLabel>
      <Input
        id={`${props.idPrefix}-exit-id`}
        value={props.exitId}
        onChange={(e) => props.onExitIdChange(e.target.value)}
        placeholder="如 us-vps / jp"
      />
      <FieldDescription>对应「代理出口」页面的出口 ID</FieldDescription>
    </Field>
    <Field>
      <FieldLabel htmlFor={`${props.idPrefix}-browser-profile`}>
        浏览器 Profile（可选）
      </FieldLabel>
      <Input
        id={`${props.idPrefix}-browser-profile`}
        value={props.browserProfile}
        onChange={(e) => props.onBrowserProfileChange(e.target.value)}
        placeholder="如 reg-us-vps"
      />
    </Field>
    <Field>
      <FieldLabel htmlFor={`${props.idPrefix}-registered-ip`}>
        注册 IP 快照（可选）
      </FieldLabel>
      <Input
        id={`${props.idPrefix}-registered-ip`}
        value={props.registeredIp}
        onChange={(e) => props.onRegisteredIpChange(e.target.value)}
        placeholder="如 144.225.35.14"
      />
    </Field>
  </div>
)
