import { Avatar } from "@base-ui/react/avatar"
import { cn } from "@web/lib/utils"
import type { ReactNode } from "react"

export type QqAvatarSize = "sm" | "md" | "lg" | "xl"

type QqAvatarProps = {
  src?: string | null
  name: string
  fallbackText?: string
  size?: QqAvatarSize
  fallbackIcon?: ReactNode
  className?: string
}

const AVATAR_SIZE_CLASS: Record<QqAvatarSize, string> = {
  sm: "size-6 text-[10px]",
  md: "size-7 text-xs",
  lg: "size-8 text-xs",
  xl: "size-9 text-xs",
}

export const getQqAvatarFallbackText = (
  name: string,
  fallbackText?: string
): string => {
  const trimmedName = name.trim()
  if (trimmedName) {
    return Array.from(trimmedName)[0]?.toUpperCase() ?? "?"
  }
  const trimmedFallback = fallbackText?.trim() ?? ""
  if (trimmedFallback) {
    return trimmedFallback.slice(-2)
  }
  return "?"
}

/**
 * 跨 QQ 渠道统一的头像组件。
 * 只接收最终可展示的 `src`（qlogo URL、裁切 dataURL 或 null），
 * 基于 @base-ui/react/avatar 保留 keepMounted 支持懒加载与失败兜底。
 */
export const QqAvatar = ({
  src,
  name,
  fallbackText,
  size = "md",
  fallbackIcon,
  className,
}: QqAvatarProps) => {
  const url = src?.trim() || null
  const alt = name.trim() || fallbackText?.trim() || "QQ 头像"

  return (
    <Avatar.Root
      key={url ?? "fallback"}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border bg-subtle font-medium text-muted-foreground select-none",
        AVATAR_SIZE_CLASS[size],
        className
      )}
    >
      <Avatar.Fallback className="inline-flex size-full items-center justify-center">
        {fallbackIcon ?? getQqAvatarFallbackText(name, fallbackText)}
      </Avatar.Fallback>
      {url ? (
        <Avatar.Image
          src={url}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          keepMounted
          className="absolute inset-0 size-full object-cover data-[error]:hidden data-[loading]:opacity-0"
        />
      ) : null}
    </Avatar.Root>
  )
}
