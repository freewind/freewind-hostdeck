export type UiNode = {
  className: string
  packageName: string
  text: string
  contentDesc: string
  resourceId: string
  hint: string
  password: boolean
  checkable: boolean
  checked: boolean
  clickable: boolean
  enabled: boolean
  bounds: string
  center: { x: number; y: number } | null
}

export type LoginUiMatch = {
  hasEditText: boolean
  usernameField: UiNode | null
  passwordField: UiNode | null
  agreementCheckbox: UiNode | null
  loginButton: UiNode | null
  passwordLoginSwitch: UiNode | null
  entryLoginButton: UiNode | null
  verificationPrompt: string | null
}

export const decodeXmlEntities = (value: string): string =>
  value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10))
    )
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")

export const parseBoundsCenter = (
  bounds: string
): { x: number; y: number } | null => {
  const match = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(bounds.trim())
  if (!match) return null
  const x1 = Number.parseInt(match[1] ?? "", 10)
  const y1 = Number.parseInt(match[2] ?? "", 10)
  const x2 = Number.parseInt(match[3] ?? "", 10)
  const y2 = Number.parseInt(match[4] ?? "", 10)
  if (
    !Number.isFinite(x1) ||
    !Number.isFinite(y1) ||
    !Number.isFinite(x2) ||
    !Number.isFinite(y2) ||
    x2 <= x1 ||
    y2 <= y1
  ) {
    return null
  }
  return {
    x: Math.round((x1 + x2) / 2),
    y: Math.round((y1 + y2) / 2),
  }
}

const parseAttrs = (raw: string): Record<string, string> => {
  const attrs: Record<string, string> = {}
  const pattern = /([A-Za-z0-9_:-]+)="([^"]*)"/g
  let match = pattern.exec(raw)
  while (match !== null) {
    const key = match[1]
    const value = match[2]
    if (key !== undefined && value !== undefined) {
      attrs[key] = decodeXmlEntities(value)
    }
    match = pattern.exec(raw)
  }
  return attrs
}

export const parseUiDumpXml = (xml: string): UiNode[] => {
  const nodes: UiNode[] = []
  const nodePattern = /<node\s+([^>]*?)\/?\s*>/g
  let match = nodePattern.exec(xml)
  while (match !== null) {
    const attrs = parseAttrs(match[1] ?? "")
    const bounds = attrs.bounds ?? ""
    nodes.push({
      className: attrs.class ?? "",
      packageName: attrs.package ?? "",
      text: (attrs.text ?? "").trim(),
      contentDesc: (attrs["content-desc"] ?? "").trim(),
      resourceId: (attrs["resource-id"] ?? "").trim(),
      hint: (attrs.hint ?? "").trim(),
      password: attrs.password === "true",
      checkable: attrs.checkable === "true",
      checked: attrs.checked === "true",
      clickable: attrs.clickable === "true",
      enabled: attrs.enabled !== "false",
      bounds,
      center: parseBoundsCenter(bounds),
    })
    match = nodePattern.exec(xml)
  }
  return nodes
}

const combinedLabel = (node: UiNode): string =>
  [node.text, node.contentDesc, node.hint].filter(Boolean).join(" ")

const combinedMeta = (node: UiNode): string =>
  [node.text, node.contentDesc, node.hint, node.resourceId]
    .filter(Boolean)
    .join(" ")

const VERIFICATION_PATTERN =
  /(安全验证|拖动下方滑块|滑动完成拼图|图形验证|拼图验证|短信验证码|输入验证码|请输入验证码|captcha|slide to verify|security verification)/i

const PASSWORD_FIELD_PATTERN = /(密码|password|passwd|\bpwd\b)/i
const USERNAME_FIELD_PATTERN =
  /(qq|账号|帐号|手机|邮箱|用户名|user|account|\buin\b)/i
const AGREEMENT_TEXT_PATTERN =
  /(已阅读并同意|同意.*协议|用户协议|服务协议|隐私政策|隐私保护指引|terms of service|privacy policy)/i
const AGREEMENT_ID_PATTERN = /(agree|protocol|policy|terms|checkbox|check)/i
const LOGIN_SUBMIT_PATTERN = /^(登\s*录|立即登录|确认登录|log\s*in|sign\s*in)$/i
const LOGIN_BTN_ID_PATTERN = /(login_btn|btn_login|submit_login|sign_in)/i
const ENTRY_LOGIN_PATTERN =
  /^(登\s*录|立即登录|已有账号登录|账号登录|帐号登录|log\s*in|sign\s*in)$/i
const PASSWORD_LOGIN_SWITCH_PATTERN =
  /^(密码登录|账号密码登录|帐号密码登录|使用密码登录|password\s*login)$/i

export const detectVerificationPrompt = (nodes: UiNode[]): string | null => {
  for (const node of nodes) {
    const label = combinedLabel(node)
    if (!label) continue
    const match = VERIFICATION_PATTERN.exec(label)
    if (match?.[1]) return match[1]
  }
  return null
}

const isEditText = (node: UiNode): boolean =>
  node.className.includes("EditText") && node.enabled && node.center !== null

const isTappable = (node: UiNode): boolean =>
  node.enabled && node.center !== null

export const findLoginElements = (
  nodes: UiNode[],
  targetPackage?: string
): LoginUiMatch => {
  const pkgNodes = targetPackage
    ? nodes.filter((node) => node.packageName === targetPackage)
    : nodes
  const scoped = pkgNodes.length > 0 ? pkgNodes : nodes

  const editTexts = scoped.filter(isEditText)
  const passwordField =
    editTexts.find((node) => node.password) ??
    editTexts.find((node) => PASSWORD_FIELD_PATTERN.test(combinedMeta(node))) ??
    null

  const nonPasswordEdits = editTexts.filter((node) => node !== passwordField)
  const usernameField =
    nonPasswordEdits.find((node) =>
      USERNAME_FIELD_PATTERN.test(combinedMeta(node))
    ) ??
    nonPasswordEdits[0] ??
    null

  const hasAgreementText = scoped.some((node) =>
    AGREEMENT_TEXT_PATTERN.test(combinedLabel(node))
  )

  const agreementCheckbox =
    scoped.find(
      (node) =>
        isTappable(node) &&
        !node.checked &&
        (node.checkable || node.className.includes("CheckBox")) &&
        (AGREEMENT_TEXT_PATTERN.test(combinedMeta(node)) ||
          AGREEMENT_ID_PATTERN.test(node.resourceId) ||
          hasAgreementText)
    ) ?? null

  const tappableButtons = scoped.filter(
    (node) =>
      isTappable(node) && (node.clickable || node.className.includes("Button"))
  )

  const exactLoginBtn =
    tappableButtons.find(
      (node) =>
        node.className.includes("Button") &&
        LOGIN_SUBMIT_PATTERN.test(combinedLabel(node).trim())
    ) ??
    tappableButtons.find((node) =>
      LOGIN_SUBMIT_PATTERN.test(combinedLabel(node).trim())
    ) ??
    tappableButtons.find(
      (node) =>
        LOGIN_BTN_ID_PATTERN.test(node.resourceId) &&
        !/(register|signup|reg_btn)/i.test(node.resourceId)
    ) ??
    null

  const passwordLoginSwitch =
    passwordField === null
      ? (tappableButtons.find((node) =>
          PASSWORD_LOGIN_SWITCH_PATTERN.test(combinedLabel(node).trim())
        ) ??
        scoped.find(
          (node) =>
            isTappable(node) &&
            PASSWORD_LOGIN_SWITCH_PATTERN.test(combinedLabel(node).trim())
        ) ??
        null)
      : null

  const entryLoginButton =
    editTexts.length === 0
      ? (tappableButtons.find((node) =>
          ENTRY_LOGIN_PATTERN.test(combinedLabel(node).trim())
        ) ??
        scoped.find(
          (node) =>
            isTappable(node) &&
            ENTRY_LOGIN_PATTERN.test(combinedLabel(node).trim())
        ) ??
        null)
      : null

  return {
    hasEditText: editTexts.length > 0,
    usernameField,
    passwordField,
    agreementCheckbox,
    loginButton: editTexts.length > 0 ? exactLoginBtn : null,
    passwordLoginSwitch,
    entryLoginButton,
    verificationPrompt: detectVerificationPrompt(scoped),
  }
}
