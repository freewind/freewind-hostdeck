import { avatarToneClass } from "@web/features/processes/display"
import { cn } from "@web/lib/utils"

type ProcessAvatarProps = {
  name: string
  size?: "sm" | "default" | "lg"
  className?: string
}

const AVATAR_SIZE_CLASS: Record<
  NonNullable<ProcessAvatarProps["size"]>,
  string
> = {
  sm: "size-6 text-[0.625rem]",
  default: "size-8 text-xs",
  lg: "size-10 text-sm",
}

/** 进程图标：显示名字首字母，底色由进程名决定。 */
export const ProcessAvatar = ({
  name,
  size = "sm",
  className,
}: ProcessAvatarProps) => (
  <span
    aria-hidden="true"
    className={cn(
      "inline-flex shrink-0 items-center justify-center rounded-md font-semibold select-none",
      AVATAR_SIZE_CLASS[size],
      avatarToneClass(name),
      className
    )}
  >
    {name.slice(0, 1).toUpperCase()}
  </span>
)
