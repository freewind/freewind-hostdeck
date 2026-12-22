import { Button } from "@freewind-ui/primitives/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { computeExpiryCountdown } from "@shared/hosts"
import { ExpiryBadge } from "@web/components/custom/ExpiryBadge"
import { Calendar } from "@web/components/ui/calendar"
import { zhCN } from "date-fns/locale"
import { CalendarDays, X } from "lucide-react"
import { useState } from "react"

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
  const [open, setOpen] = useState(false)
  const selected = value !== null ? new Date(value) : undefined
  const countdown = computeExpiryCountdown(value)

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              id={id}
              type="button"
              variant="outline"
              size={compact ? "sm" : "md"}
              disabled={disabled}
              className={
                compact
                  ? "justify-start gap-1.5 font-normal"
                  : "min-w-48 justify-start gap-2 font-normal"
              }
            />
          }
        >
          <CalendarDays className="size-3.5 shrink-0 text-muted-foreground" />
          {countdown ? (
            <span className="font-mono text-xs">{countdown.dateText}</span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {compact ? "设置到期" : "无到期（点击选择）"}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            locale={zhCN}
            selected={selected}
            defaultMonth={selected ?? new Date()}
            onSelect={(date) => {
              onChange(date ? toLocalDayTimestamp(date) : null)
              setOpen(false)
            }}
          />
          <div className="flex items-center justify-between border-t px-3 py-2">
            <span className="text-xs text-muted-foreground">
              {countdown ? countdown.label : "未设置到期日期"}
            </span>
            {value !== null ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onChange(null)
                  setOpen(false)
                }}
              >
                清除（无到期）
              </Button>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>

      {countdown ? (
        <>
          <ExpiryBadge expiresAt={value} />
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            className={compact ? "size-7" : undefined}
            disabled={disabled}
            aria-label="清除到期日期"
            title="清除到期日期（设为无到期）"
            onClick={() => onChange(null)}
          >
            <X className="size-3.5" />
          </Button>
        </>
      ) : null}
    </div>
  )
}
