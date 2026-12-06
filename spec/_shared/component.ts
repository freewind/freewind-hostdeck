/**
 * 语义组件清单公共类型定义。
 * 各页面 spec 仅定义自己的 SemanticComponentId 联合类型并复用 ComponentSpec。
 */

export type ComponentRole =
  | "region"
  | "trigger"
  | "popover"
  | "modal"
  | "feedback"
  | "canvas-chrome"

export type ComponentImplement = {
  readonly library: string
  readonly component: string
  readonly source?: string
  readonly notes?: string
}

export type ComponentSpec<Id extends string = string> = {
  readonly id: Id
  readonly role: ComponentRole
  readonly slot: string
  readonly anchorTo?: Id
  readonly implement?: ComponentImplement
}
