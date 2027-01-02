import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { describeError } from "@shared/format"
import { QqAvatar } from "@web/components/qq"
import { Loader2, UserRound } from "lucide-react"
import { useState } from "react"
import { getQqAvatarUrl } from "./avatar"
import { useNapcatProfile, useSetNapcatFriendRemark } from "./queries"

const SEX_LABEL = {
  unknown: "未知",
  male: "男",
  female: "女",
} as const

export const NapcatFriendPopover = ({
  instanceName,
  hostId,
  userId,
  displayName,
  currentRemark,
  disabled = false,
}: {
  instanceName: string
  hostId?: string
  userId: string
  displayName: string
  currentRemark: string
  disabled?: boolean
}) => {
  const [open, setOpen] = useState(false)
  const [remarkDraft, setRemarkDraft] = useState<string | null>(null)

  const profileQuery = useNapcatProfile(instanceName, userId, open, hostId)
  const setRemark = useSetNapcatFriendRemark(instanceName, hostId)

  const remarkInput = remarkDraft ?? currentRemark

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setRemarkDraft(null)
    }
  }

  const handleSaveRemark = async () => {
    await setRemark.mutateAsync({
      userId,
      remark: remarkInput.trim(),
    })
    setRemarkDraft(null)
    setOpen(false)
  }

  const inputId = `napcat-remark-${hostId ?? "local"}-${instanceName}-${userId}`

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label={`查看 ${displayName} 资料与备注`}
          />
        }
      >
        <UserRound />
        资料
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverHeader>
          <PopoverTitle>好友资料与备注</PopoverTitle>
        </PopoverHeader>

        {profileQuery.isPending ? (
          <Skeleton className="h-20" />
        ) : profileQuery.error ? (
          <p className="text-xs text-destructive">
            读取资料失败：{describeError(profileQuery.error)}
          </p>
        ) : profileQuery.data ? (
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex items-center gap-2.5">
              <QqAvatar
                src={getQqAvatarUrl("private", profileQuery.data.userId)}
                name={profileQuery.data.nickname || displayName}
                fallbackText={profileQuery.data.userId}
                size="md"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">
                  {profileQuery.data.nickname || displayName}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline" size="sm" className="font-mono">
                    {profileQuery.data.userId}
                  </Badge>
                  <Badge variant="secondary" size="sm">
                    {SEX_LABEL[profileQuery.data.sex]}
                  </Badge>
                  {profileQuery.data.age !== null ? (
                    <Badge variant="outline" size="sm">
                      {profileQuery.data.age} 岁
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>
            {profileQuery.data.personalNote ? (
              <p className="rounded-md bg-subtle/40 px-2 py-1.5 break-words text-muted-foreground">
                {profileQuery.data.personalNote}
              </p>
            ) : null}
          </div>
        ) : null}

        <Separator />

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={inputId}>好友备注</Label>
          <div className="flex items-center gap-1.5">
            <Input
              id={inputId}
              value={remarkInput}
              maxLength={64}
              placeholder="留空则清除备注"
              onChange={(e) => setRemarkDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void handleSaveRemark()
                }
              }}
            />
            <Button
              size="sm"
              disabled={setRemark.isPending}
              onClick={() => void handleSaveRemark()}
            >
              {setRemark.isPending ? (
                <Loader2 className="animate-spin" />
              ) : null}
              保存
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
