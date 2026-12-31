import { AndroidIcon, HostIcon } from "./HostIcon"

export type HostLabelProps = {
  name: string
  icon?: string | null
  iconColor?: string | null
  isLocal?: boolean
  offline?: boolean
  android?: boolean
  /** 仅当需要同时把自定义图标显示出来且不显示文字时传 true。 */
  hideName?: boolean
  className?: string
  iconClassName?: string
  nameClassName?: string
  title?: string
}

/**
 * 主机统一展示组件：图标（含自定义颜色、本机默认图标、离线置灰红点角标）、
 * 名称、可选 Android 后缀图标及无障碍离线提示。
 */
export const HostLabel = ({
  name,
  icon,
  iconColor,
  isLocal = false,
  offline = false,
  android = false,
  hideName = false,
  className = "inline-flex min-w-0 items-center gap-1.5",
  iconClassName = "size-3.5 shrink-0",
  nameClassName = "truncate",
  title,
}: HostLabelProps) => (
  <span className={className} title={title}>
    <HostIcon
      icon={icon}
      iconColor={iconColor}
      isLocal={isLocal}
      offline={offline}
      className={iconClassName}
    />
    {hideName ? null : <span className={nameClassName}>{name}</span>}
    {android ? (
      <span
        data-slot="host-android-icon"
        title="Android"
        className="inline-flex shrink-0 items-center"
      >
        <AndroidIcon
          aria-hidden="true"
          className={`size-3.5 ${
            offline
              ? "text-muted-foreground/60"
              : "text-emerald-600 dark:text-emerald-400"
          }`}
        />
        <span className="sr-only">（Android）</span>
      </span>
    ) : null}
    {offline ? <span className="sr-only">（离线）</span> : null}
  </span>
)
