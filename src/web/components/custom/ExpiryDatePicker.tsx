import { DatePicker } from "@freewind-ui/components/date-picker"
import { computeExpiryCountdown } from "@shared/hosts"
import { ExpiryBadge } from "@web/components/custom/ExpiryBadge"

type ExpiryDatePickerProps = {
  id?: string
  value: number | null
  disabled?: boolean
  compact?: boolean
  onChange: (next: number | null) => void
}

const toLocalDayTimestamp = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

export const ExpiryDatePicker = ({
  id,
  value,
  disabled,
  compact = false,
  onChange,
}: ExpiryDatePickerProps) => {
  const selected = value !== null ? new Date(value) : null
  const countdown = computeExpiryCountdown(value)

  return (
    <div id={id} className="flex flex-wrap items-center gap-1.5">
      <DatePicker
        value={selected}
        disabled={disabled}
        size={compact ? "sm" : "md"}
        clearable
        showToday
        placeholder={compact ? "设置到期" : "无到期（点击选择）"}
        aria-label="到期日期"
        onValueChange={(date) =>
          onChange(date ? toLocalDayTimestamp(date) : null)
        }
        className={compact ? undefined : "min-w-48"}
      />
      {countdown ? <ExpiryBadge expiresAt={value} /> : null}
    </div>
  )
}
