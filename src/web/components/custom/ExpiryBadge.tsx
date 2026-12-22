import { Badge } from "@freewind-ui/primitives/badge"
import { computeExpiryCountdown } from "@shared/hosts"
import { CalendarClock } from "lucide-react"

/** 统一的主机到期倒数天数徽章：过期/7天内红色、30天内琥珀色、其余常规。 */
export const ExpiryBadge = ({
  expiresAt,
  short = false,
  showDate = false,
  showIcon = true,
  className,
}: {
  expiresAt: number | null | undefined
  short?: boolean
  showDate?: boolean
  showIcon?: boolean
  className?: string
}) => {
  const info = computeExpiryCountdown(expiresAt)
  if (!info) return null

  const variant =
    info.tone === "expired" || info.tone === "urgent"
      ? "destructive"
      : info.tone === "soon"
        ? "secondary"
        : "outline"

  const text = short ? info.shortLabel : info.label
  const colorClass =
    info.tone === "soon"
      ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
      : undefined

  return (
    <Badge
      variant={variant}
      title={`到期日期：${info.dateText}（${info.label}）`}
      className={[colorClass, "shrink-0 tabular-nums", className]
        .filter(Boolean)
        .join(" ")}
    >
      {showIcon ? <CalendarClock className="mr-1 size-3 shrink-0" /> : null}
      {showDate ? `${info.dateText} · ${text}` : text}
    </Badge>
  )
}
