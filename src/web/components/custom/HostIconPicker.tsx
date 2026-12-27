import { Button } from "@freewind-ui/primitives/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import {
  HOST_ICON_COLOR_KEYS,
  type HostIconColorKey,
  type HostIconKey,
} from "@shared/hosts"
import { Check } from "lucide-react"
import { useState } from "react"
import {
  HOST_ICON_COLOR_LABELS,
  HOST_ICON_DOT_CLASSES,
  HOST_ICON_GROUPS,
  HOST_ICON_LABELS,
  HOST_ICON_MAP,
  HostIcon,
} from "./HostIcon"

type HostIconPickerProps = {
  id?: string
  icon: HostIconKey | null
  iconColor: HostIconColorKey | null
  isLocal?: boolean
  compact?: boolean
  disabled?: boolean
  onChange: (next: {
    icon: HostIconKey | null
    iconColor: HostIconColorKey | null
  }) => void
}

export const HostIconPicker = ({
  id,
  icon,
  iconColor,
  isLocal = false,
  compact = false,
  disabled,
  onChange,
}: HostIconPickerProps) => {
  const [open, setOpen] = useState(false)
  const effectiveIcon: HostIconKey = icon ?? (isLocal ? "laptop" : "server")
  const effectiveColor: HostIconColorKey = iconColor ?? "default"

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            size={compact ? "sm" : "md"}
            disabled={disabled}
            aria-label="选择主机图标与颜色"
            title="选择主机图标与颜色"
            className="gap-1.5 font-normal"
          />
        }
      >
        <HostIcon
          icon={icon}
          iconColor={iconColor}
          isLocal={isLocal}
          className="size-4 shrink-0"
        />
        {compact ? null : (
          <span className="text-xs">
            {HOST_ICON_LABELS[effectiveIcon]} ·{" "}
            {HOST_ICON_COLOR_LABELS[effectiveColor]}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-64 space-y-3 p-3" align="start">
        <div className="max-h-64 space-y-2.5 overflow-y-auto pr-0.5">
          {HOST_ICON_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">
                {group.label}
              </div>
              <div className="grid grid-cols-6 gap-1">
                {group.keys.map((key) => {
                  const Icon = HOST_ICON_MAP[key]
                  const active = effectiveIcon === key
                  return (
                    <Button
                      key={key}
                      type="button"
                      variant={active ? "secondary" : "ghost"}
                      size="icon-md"
                      className={
                        active ? "size-8 ring-1 ring-primary" : "size-8"
                      }
                      title={HOST_ICON_LABELS[key]}
                      aria-label={HOST_ICON_LABELS[key]}
                      onClick={() => onChange({ icon: key, iconColor })}
                    >
                      <Icon className="size-4" />
                    </Button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">颜色</div>
          <div className="grid grid-cols-5 gap-2">
            {HOST_ICON_COLOR_KEYS.map((key) => {
              const active = effectiveColor === key
              return (
                <button
                  key={key}
                  type="button"
                  title={HOST_ICON_COLOR_LABELS[key]}
                  aria-label={HOST_ICON_COLOR_LABELS[key]}
                  onClick={() => onChange({ icon, iconColor: key })}
                  className={`flex size-7 cursor-pointer items-center justify-center rounded-full ${HOST_ICON_DOT_CLASSES[key]} ${
                    active
                      ? "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                      : "opacity-85 hover:opacity-100"
                  }`}
                >
                  {active ? <Check className="size-3.5 text-white" /> : null}
                </button>
              )
            })}
          </div>
        </div>

        {icon !== null || iconColor !== null ? (
          <div className="flex justify-end border-t pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange({ icon: null, iconColor: null })
                setOpen(false)
              }}
            >
              恢复默认
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
