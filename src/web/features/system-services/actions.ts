/** 界面能触发的 launchd 操作与 plist 文件处理。 */
export type ServiceAction =
  | "start"
  | "stop"
  | "restart"
  | "load"
  | "unload"
  | "trash"
  | "disable"
  | "enable"

/** 会改状态、可能影响开机行为或移除文件的操作，先让用户确认。 */
export const CONFIRM_REQUIRED: ServiceAction[] = [
  "stop",
  "restart",
  "unload",
  "trash",
  "disable",
]
