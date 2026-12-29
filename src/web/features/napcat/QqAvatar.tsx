import { Avatar } from "@base-ui/react/avatar"
import type { NapcatChatType } from "@shared/api-contract"
import { cn } from "@web/lib/utils"
import type { ReactNode } from "react"
import {
  getAvatarFallbackText,
  getQqAvatarUrl,
  type QqAvatarSize,
} from "./avatar"

type QqAvatarProps = {
  type: NapcatChatType
  id?: string | null
  name: string
  size?: "sm" | "md" | "lg"
  imageSize?: QqAvatarSize
  fallbackIcon?: ReactNode
  className?: string
}

const AVATAR_SIZE_CLASS: Record<NonNullable<QqAvatarProps["size"]>, string> = {
  sm: "size-6 text-[10px]",
  md: "size-7 text-xs",
  lg: "size-8 text-xs",
}

/**
 * QQ 用户与群聊真实头像组件。
 * 基于 @base-ui/react/avatar，保留 keepMounted 以支持浏览器原生懒加载，
 * 加载中隐藏透明占位图，失败时自动展示首字或自定义图标兜底。
 */
export const QqAvatar = ({
  type,
  id,
  name,
  size = "md",
  imageSize = 100,
  fallbackIcon,
  className,
}: QqAvatarProps) => {
  const url = getQqAvatarUrl(type, id, imageSize)
  const alt = name.trim() || id?.trim() || ""

  return (
    <Avatar.Root
      key={url ?? "fallback"}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted font-medium text-muted-foreground select-none",
        AVATAR_SIZE_CLASS[size],
        className
      )}
    >
      <Avatar.Fallback className="inline-flex size-full items-center justify-center">
        {fallbackIcon ?? getAvatarFallbackText(name, id)}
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
