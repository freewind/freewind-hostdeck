import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { NapcatOnlineStatusCode } from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  isQqHttpImageUrl,
  QqAvatar,
  type QqEncodedImage,
  readQqImageFileAsBase64,
} from "@web/components/qq"
import { Loader2, Upload, X } from "lucide-react"
import { type ChangeEvent, useRef, useState } from "react"
import { toast } from "sonner"
import { getQqAvatarUrl } from "./avatar"
import {
  useNapcatProfile,
  useSetNapcatOnlineStatus,
  useUpdateNapcatAvatar,
  useUpdateNapcatProfile,
} from "./queries"

const ONLINE_STATUS_OPTIONS: {
  code: NapcatOnlineStatusCode
  label: string
}[] = [
  { code: 10, label: "在线" },
  { code: 30, label: "离开" },
  { code: 40, label: "忙碌" },
  { code: 50, label: "Q我吧" },
]

const SEX_OPTIONS: { value: 0 | 1 | 2; label: string }[] = [
  { value: 0, label: "保密 / 未知" },
  { value: 1, label: "男" },
  { value: 2, label: "女" },
]

const sexEnumToCode = (sex: "unknown" | "male" | "female"): 0 | 1 | 2 => {
  if (sex === "male") return 1
  if (sex === "female") return 2
  return 0
}

export const NapcatProfileDialog = ({
  open,
  onOpenChange,
  instanceName,
  hostId,
  selfId,
  displayName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  instanceName: string
  hostId?: string
  selfId: string | null
  displayName: string
}) => {
  const profileQuery = useNapcatProfile(instanceName, undefined, open, hostId)
  const updateProfile = useUpdateNapcatProfile(instanceName, hostId)
  const updateAvatar = useUpdateNapcatAvatar(instanceName, hostId)
  const setOnlineStatus = useSetNapcatOnlineStatus(instanceName, hostId)

  const [nicknameDraft, setNicknameDraft] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState<string | null>(null)
  const [sexDraft, setSexDraft] = useState<0 | 1 | 2 | null>(null)
  const [avatarUrlInput, setAvatarUrlInput] = useState("")
  const [avatarFile, setAvatarFile] = useState<QqEncodedImage | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const nickname = nicknameDraft ?? profileQuery.data?.nickname ?? ""
  const personalNote = noteDraft ?? profileQuery.data?.personalNote ?? ""
  const sex =
    sexDraft ?? (profileQuery.data ? sexEnumToCode(profileQuery.data.sex) : 0)

  const resetDrafts = () => {
    setNicknameDraft(null)
    setNoteDraft(null)
    setSexDraft(null)
  }

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetDrafts()
      setAvatarFile(null)
      setAvatarUrlInput("")
    }
    onOpenChange(nextOpen)
  }

  const handlePickAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    try {
      const encoded = await readQqImageFileAsBase64(file)
      setAvatarFile(encoded)
      setAvatarUrlInput("")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const trimmedAvatarUrl = avatarUrlInput.trim()
  const resolvedAvatarSource =
    avatarFile?.source ??
    (isQqHttpImageUrl(trimmedAvatarUrl) ? trimmedAvatarUrl : "")
  const avatarPreviewUrl =
    avatarFile?.previewUrl ??
    (isQqHttpImageUrl(trimmedAvatarUrl) ? trimmedAvatarUrl : "")

  const handleSaveProfile = async () => {
    if (!nickname.trim()) return
    await updateProfile.mutateAsync({
      nickname: nickname.trim(),
      personalNote: personalNote.trim(),
      sex,
    })
    resetDrafts()
  }

  const handleSaveAvatar = async () => {
    if (!resolvedAvatarSource) return
    await updateAvatar.mutateAsync(resolvedAvatarSource)
    setAvatarFile(null)
    setAvatarUrlInput("")
  }

  const idPrefix = `napcat-profile-${hostId ?? "local"}-${instanceName}`
  const nicknameId = `${idPrefix}-nickname`
  const noteId = `${idPrefix}-note`
  const avatarUrlId = `${idPrefix}-avatar-url`

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-h-[90vh] overflow-y-auto md:max-w-lg">
        <DialogHeader>
          <DialogTitle>{displayName} · 个人资料与状态</DialogTitle>
        </DialogHeader>

        {profileQuery.isPending ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-32" />
          </div>
        ) : profileQuery.error ? (
          <p className="text-sm text-destructive">
            读取资料失败：{describeError(profileQuery.error)}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 rounded-md border bg-subtle/20 p-3">
              <QqAvatar
                src={getQqAvatarUrl(
                  "private",
                  profileQuery.data?.userId ?? selfId
                )}
                name={profileQuery.data?.nickname || displayName}
                fallbackText={profileQuery.data?.userId ?? selfId ?? undefined}
                size="lg"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">
                    {profileQuery.data?.nickname || displayName}
                  </span>
                  <Badge variant="outline" size="sm" className="font-mono">
                    {profileQuery.data?.userId ?? selfId ?? "—"}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  {profileQuery.data?.qid ? (
                    <span>QID：{profileQuery.data.qid}</span>
                  ) : null}
                  {profileQuery.data?.level !== null &&
                  profileQuery.data?.level !== undefined ? (
                    <span>等级：{profileQuery.data.level}</span>
                  ) : null}
                  {profileQuery.data?.age !== null &&
                  profileQuery.data?.age !== undefined ? (
                    <span>年龄：{profileQuery.data.age}</span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                切换在线状态
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ONLINE_STATUS_OPTIONS.map((item) => (
                  <Button
                    key={item.code}
                    size="sm"
                    variant="outline"
                    disabled={setOnlineStatus.isPending}
                    onClick={() => setOnlineStatus.mutate(item.code)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <Separator />

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={nicknameId}>QQ 昵称</Label>
                <Input
                  id={nicknameId}
                  value={nickname}
                  maxLength={64}
                  placeholder="输入新昵称"
                  onChange={(e) => setNicknameDraft(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={noteId}>个性签名</Label>
                <Textarea
                  id={noteId}
                  rows={2}
                  value={personalNote}
                  maxLength={200}
                  placeholder="留空则清空签名"
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">性别</span>
                <div className="flex flex-wrap gap-1.5">
                  {SEX_OPTIONS.map((item) => (
                    <Button
                      key={item.value}
                      size="sm"
                      variant={sex === item.value ? "default" : "outline"}
                      onClick={() => setSexDraft(item.value)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!nickname.trim() || updateProfile.isPending}
                  onClick={() => void handleSaveProfile()}
                >
                  {updateProfile.isPending ? (
                    <Loader2 className="animate-spin" />
                  ) : null}
                  保存资料
                </Button>
              </div>
            </div>

            <Separator />

            <div className="flex flex-col gap-2.5">
              <Label htmlFor={avatarUrlId}>更换头像（图片 URL 或上传）</Label>
              <div className="flex items-center gap-2">
                <Input
                  id={avatarUrlId}
                  className="min-w-0 flex-1 font-mono"
                  value={avatarUrlInput}
                  placeholder="https://example.com/avatar.jpg"
                  onChange={(e) => {
                    setAvatarUrlInput(e.target.value)
                    if (avatarFile) setAvatarFile(null)
                  }}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handlePickAvatarFile(e)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload />
                  选图
                </Button>
              </div>
              {avatarPreviewUrl ? (
                <div className="flex items-center gap-2.5 rounded-md border bg-subtle/20 p-2">
                  <img
                    src={avatarPreviewUrl}
                    alt="新头像预览"
                    referrerPolicy="no-referrer"
                    className="size-12 rounded-md object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {avatarFile?.label ?? trimmedAvatarUrl}
                  </span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="清除待上传头像"
                    onClick={() => {
                      setAvatarFile(null)
                      setAvatarUrlInput("")
                    }}
                  >
                    <X />
                  </Button>
                </div>
              ) : null}
              <p className="text-xs text-muted-foreground">
                本地选图限 5 MB 以内，频繁修改资料或头像可能触发腾讯风控。
              </p>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!resolvedAvatarSource || updateAvatar.isPending}
                  onClick={() => void handleSaveAvatar()}
                >
                  {updateAvatar.isPending ? (
                    <Loader2 className="animate-spin" />
                  ) : null}
                  更新头像
                </Button>
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
