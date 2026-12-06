import type { PermissionAuthState } from "@shared/permissions"
import { cn } from "cn"
import { Check, X } from "lucide-react"

type PermissionCellIconProps = {
  state: PermissionAuthState
  outdated?: boolean
  className?: string
}

export const PermissionCellIcon = ({
  state,
  outdated = false,
  className,
}: PermissionCellIconProps) => {
  return (
    <span
      className={cn(
        "relative inline-flex size-4 items-center justify-center",
        className
      )}
    >
      <span
        className={cn(
          "inline-flex items-center justify-center",
          outdated && "opacity-45"
        )}
      >
        {state === "allowed" ? (
          <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Check className="size-2.5 stroke-[3]" aria-hidden="true" />
          </span>
        ) : state === "denied" ? (
          <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-destructive text-white">
            <X className="size-2.5 stroke-[3]" aria-hidden="true" />
          </span>
        ) : state === "limited" ? (
          <span
            aria-hidden="true"
            className="relative inline-flex size-3.5 items-center justify-center overflow-hidden rounded-full bg-amber-500"
          >
            <span className="absolute right-0.5 size-1.5 rounded-full bg-white/90" />
          </span>
        ) : state === "declared" ? (
          <span className="inline-block size-1.5 rounded-full bg-muted-foreground/50" />
        ) : (
          <span className="inline-block size-1.5 rounded-full border border-muted-foreground/20" />
        )}
      </span>
      {outdated ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-[2px] w-4 -rotate-45 rounded bg-destructive"
        />
      ) : null}
    </span>
  )
}

export const permissionStateLabel = (state: PermissionAuthState): string => {
  switch (state) {
    case "allowed":
      return "已授权"
    case "denied":
      return "已拒绝"
    case "limited":
      return "部分授权"
    case "declared":
      return "已声明未请求"
    case "none":
      return "无记录"
  }
}
