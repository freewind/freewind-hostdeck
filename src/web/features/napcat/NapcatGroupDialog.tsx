import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { NapcatGroupMember } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { QqAvatar } from "@web/components/qq"
import {
  AtSign,
  Ban,
  IdCard,
  Loader2,
  LogOut,
  MoreHorizontal,
  RefreshCw,
  Shield,
  ShieldOff,
  UserX,
} from "lucide-react"
import { useMemo, useState } from "react"
import { getQqAvatarUrl } from "./avatar"
import {
  useKickNapcatGroupMember,
  useLeaveNapcatGroup,
  useNapcatGroupInfo,
  useNapcatGroupMembers,
  useSendNapcatGroupNotice,
  useSetNapcatGroupAdmin,
  useSetNapcatGroupBan,
  useSetNapcatGroupCard,
  useSetNapcatGroupName,
  useSetNapcatGroupWholeBan,
} from "./queries"

const ROLE_LABEL: Record<NapcatGroupMember["role"], string> = {
  owner: "群主",
  admin: "管理员",
  member: "成员",
}

const formatNoticeTime = (ms: number): string => {
  if (!ms) return ""
  return new Date(ms).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export const NapcatGroupDialog = ({
  open,
  onOpenChange,
  instanceName,
  hostId,
  groupId,
  groupTitle,
  selfId,
  onMentionMember,
  onLeftGroup,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  instanceName: string
  hostId?: string
  groupId: string
  groupTitle: string
  selfId: string | null
  onMentionMember: (userId: string) => void
  onLeftGroup: () => void
}) => {
  const infoQuery = useNapcatGroupInfo(instanceName, groupId, open, hostId)
  const membersQuery = useNapcatGroupMembers(
    instanceName,
    groupId,
    open,
    hostId
  )

  const setGroupName = useSetNapcatGroupName(instanceName, groupId, hostId)
  const setWholeBan = useSetNapcatGroupWholeBan(instanceName, groupId, hostId)
  const sendNotice = useSendNapcatGroupNotice(instanceName, groupId, hostId)
  const leaveGroup = useLeaveNapcatGroup(instanceName, groupId, hostId)
  const setCard = useSetNapcatGroupCard(instanceName, groupId, hostId)
  const setBan = useSetNapcatGroupBan(instanceName, groupId, hostId)
  const setAdmin = useSetNapcatGroupAdmin(instanceName, groupId, hostId)
  const kickMember = useKickNapcatGroupMember(instanceName, groupId, hostId)

  const [groupNameDraft, setGroupNameDraft] = useState<string | null>(null)
  const [myCardDraft, setMyCardDraft] = useState<string | null>(null)
  const [noticeInput, setNoticeInput] = useState("")
  const [wholeBanEnabled, setWholeBanEnabled] = useState(false)
  const [memberSearch, setMemberSearch] = useState("")

  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<NapcatGroupMember | null>(
    null
  )
  const [memberCardInput, setMemberCardInput] = useState("")
  const [kickTarget, setKickTarget] = useState<NapcatGroupMember | null>(null)
  const [rejectRejoin, setRejectRejoin] = useState(false)

  const groupNameInput =
    groupNameDraft ?? (infoQuery.data?.groupName || groupTitle)

  const selfMember = useMemo(
    () =>
      selfId
        ? (membersQuery.data?.members.find((m) => m.userId === selfId) ?? null)
        : null,
    [membersQuery.data?.members, selfId]
  )

  const myCardInput = myCardDraft ?? selfMember?.card ?? ""

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setGroupNameDraft(null)
      setMyCardDraft(null)
      setMemberSearch("")
    }
    onOpenChange(nextOpen)
  }

  const filteredMembers = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase()
    const list = membersQuery.data?.members ?? []
    if (!keyword) return list
    return list.filter(
      (m) =>
        m.userId.includes(keyword) ||
        m.nickname.toLowerCase().includes(keyword) ||
        m.card.toLowerCase().includes(keyword)
    )
  }, [membersQuery.data?.members, memberSearch])

  const handleToggleWholeBan = (next: boolean) => {
    setWholeBan.mutate(next, {
      onSuccess: () => setWholeBanEnabled(next),
    })
  }

  const handleSendNotice = async () => {
    const content = noticeInput.trim()
    if (!content) return
    await sendNotice.mutateAsync(content)
    setNoticeInput("")
  }

  const handleConfirmLeave = async () => {
    await leaveGroup.mutateAsync(false)
    setLeaveConfirmOpen(false)
    onOpenChange(false)
    onLeftGroup()
  }

  const handleConfirmMemberCard = async () => {
    if (!editingMember) return
    await setCard.mutateAsync({
      userId: editingMember.userId,
      card: memberCardInput.trim(),
    })
    setEditingMember(null)
  }

  const handleConfirmKick = async () => {
    if (!kickTarget) return
    await kickMember.mutateAsync({
      userId: kickTarget.userId,
      rejectAddRequest: rejectRejoin,
    })
    setKickTarget(null)
    setRejectRejoin(false)
  }

  const idPrefix = `napcat-group-${hostId ?? "local"}-${instanceName}-${groupId}`
  const groupNameId = `${idPrefix}-name`
  const myCardId = `${idPrefix}-my-card`
  const noticeId = `${idPrefix}-notice`
  const wholeBanId = `${idPrefix}-whole-ban`
  const searchId = `${idPrefix}-member-search`
  const editCardId = `${idPrefix}-edit-card`
  const rejectId = `${idPrefix}-reject-rejoin`

  const nowMs = Date.now()
  const memberCountLabel =
    infoQuery.data?.memberCount !== null &&
    infoQuery.data?.memberCount !== undefined
      ? `${infoQuery.data.memberCount}${infoQuery.data.maxMemberCount ? ` / ${infoQuery.data.maxMemberCount}` : ""} 人`
      : null

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden md:max-w-2xl">
          <DialogHeader>
            <div className="flex min-w-0 items-center gap-2 pr-6">
              <QqAvatar
                src={getQqAvatarUrl("group", groupId)}
                name={infoQuery.data?.groupName || groupTitle}
                fallbackText={groupId}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate">
                  {infoQuery.data?.groupName || groupTitle}
                </DialogTitle>
                <p className="font-mono text-xs text-muted-foreground">
                  群号 {groupId}
                  {memberCountLabel ? ` · ${memberCountLabel}` : ""}
                </p>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="刷新群信息与成员"
                disabled={infoQuery.isFetching || membersQuery.isFetching}
                onClick={() => {
                  void infoQuery.refetch()
                  void membersQuery.refetch()
                }}
              >
                <RefreshCw
                  className={
                    infoQuery.isFetching || membersQuery.isFetching
                      ? "animate-spin"
                      : ""
                  }
                />
              </Button>
            </div>
          </DialogHeader>

          <Tabs
            defaultValue="settings"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <TabsList fullWidth>
              <TabsTrigger value="settings">群设置与公告</TabsTrigger>
              <TabsTrigger value="members">
                群成员 ({membersQuery.data?.members.length ?? "—"})
              </TabsTrigger>
            </TabsList>

            <TabsContent
              value="settings"
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-2"
            >
              {infoQuery.isPending ? (
                <Skeleton className="h-32" />
              ) : infoQuery.error ? (
                <p className="text-sm text-destructive">
                  读取群信息失败：{describeError(infoQuery.error)}
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={groupNameId}>群名称（需管理员/群主）</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id={groupNameId}
                        value={groupNameInput}
                        maxLength={64}
                        onChange={(e) => setGroupNameDraft(e.target.value)}
                      />
                      <Button
                        size="sm"
                        disabled={
                          !groupNameInput.trim() || setGroupName.isPending
                        }
                        onClick={() =>
                          setGroupName.mutate(groupNameInput.trim(), {
                            onSuccess: () => setGroupNameDraft(null),
                          })
                        }
                      >
                        修改
                      </Button>
                    </div>
                  </div>

                  {selfId ? (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={myCardId}>我的群名片</Label>
                      <div className="flex items-center gap-2">
                        <Input
                          id={myCardId}
                          value={myCardInput}
                          maxLength={64}
                          placeholder="留空则清除名片"
                          onChange={(e) => setMyCardDraft(e.target.value)}
                        />
                        <Button
                          size="sm"
                          disabled={setCard.isPending}
                          onClick={() =>
                            setCard.mutate(
                              {
                                userId: selfId,
                                card: myCardInput.trim(),
                              },
                              {
                                onSuccess: () => setMyCardDraft(null),
                              }
                            )
                          }
                        >
                          保存
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
                    <div>
                      <Label htmlFor={wholeBanId}>全员禁言</Label>
                      <p className="text-xs text-muted-foreground">
                        需管理员或群主权限，切换后立即下发到 QQ 群
                      </p>
                    </div>
                    <Switch
                      id={wholeBanId}
                      checked={wholeBanEnabled}
                      disabled={setWholeBan.isPending}
                      onCheckedChange={handleToggleWholeBan}
                    />
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-2">
                    <Label htmlFor={noticeId}>发布群公告</Label>
                    <Textarea
                      id={noticeId}
                      rows={2}
                      value={noticeInput}
                      maxLength={2000}
                      placeholder="输入新的群公告内容…"
                      onChange={(e) => setNoticeInput(e.target.value)}
                    />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={!noticeInput.trim() || sendNotice.isPending}
                        onClick={() => void handleSendNotice()}
                      >
                        {sendNotice.isPending ? (
                          <Loader2 className="animate-spin" />
                        ) : null}
                        发布公告
                      </Button>
                    </div>
                    {infoQuery.data?.noticesNote ? (
                      <p className="text-xs text-muted-foreground">
                        {infoQuery.data.noticesNote}
                      </p>
                    ) : (infoQuery.data?.notices.length ?? 0) === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        暂无群公告
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          近期公告
                        </span>
                        {infoQuery.data?.notices.slice(0, 10).map((notice) => (
                          <div
                            key={notice.noticeId}
                            className="rounded-md border bg-subtle/20 p-2 text-xs"
                          >
                            <p className="break-words whitespace-pre-wrap">
                              {notice.text || "[非文本公告]"}
                            </p>
                            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                              {notice.senderId ? `QQ ${notice.senderId}` : ""}
                              {notice.publishTime
                                ? ` · ${formatNoticeTime(notice.publishTime)}`
                                : ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <Separator />

                  <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-destructive">
                        退出群聊
                      </p>
                      <p className="text-xs text-muted-foreground">
                        退出后需重新申请入群，请谨慎操作
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setLeaveConfirmOpen(true)}
                    >
                      <LogOut />
                      退群
                    </Button>
                  </div>
                </>
              )}
            </TabsContent>

            <TabsContent
              value="members"
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden pt-2"
            >
              <Input
                id={searchId}
                aria-label="搜索群成员"
                value={memberSearch}
                placeholder="搜索昵称 / 群名片 / QQ 号…"
                onChange={(e) => setMemberSearch(e.target.value)}
              />
              <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1">
                {membersQuery.isPending ? (
                  <Skeleton className="h-40" />
                ) : membersQuery.error ? (
                  <p className="text-sm text-destructive">
                    读取群成员失败：{describeError(membersQuery.error)}
                  </p>
                ) : filteredMembers.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    无匹配成员
                  </p>
                ) : (
                  filteredMembers.map((member) => {
                    const name = member.card || member.nickname || member.userId
                    const isSelf = selfId !== null && member.userId === selfId
                    const isMuted =
                      member.shutUpTimestamp !== null &&
                      member.shutUpTimestamp > nowMs
                    return (
                      <div
                        key={member.userId}
                        className="flex min-w-0 items-center gap-2 rounded-md border px-2.5 py-2"
                      >
                        <QqAvatar
                          src={getQqAvatarUrl("private", member.userId)}
                          name={name}
                          fallbackText={member.userId}
                          size="md"
                        />
                        <div className="flex min-w-0 flex-1 flex-col">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium">
                              {name}
                            </span>
                            {member.role !== "member" ? (
                              <Badge
                                variant={
                                  member.role === "owner"
                                    ? "default"
                                    : "secondary"
                                }
                                size="sm"
                              >
                                {ROLE_LABEL[member.role]}
                              </Badge>
                            ) : null}
                            {isSelf ? (
                              <Badge variant="info" size="sm">
                                本人
                              </Badge>
                            ) : null}
                            {isMuted ? (
                              <Badge variant="destructive" size="sm">
                                禁言中
                              </Badge>
                            ) : null}
                          </div>
                          <span className="truncate font-mono text-[11px] text-muted-foreground">
                            {member.userId}
                            {member.card &&
                            member.nickname &&
                            member.card !== member.nickname
                              ? ` · 昵称：${member.nickname}`
                              : ""}
                          </span>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`管理成员 ${name}`}
                              />
                            }
                          >
                            <MoreHorizontal />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuGroup>
                              <DropdownMenuLabel>{name}</DropdownMenuLabel>
                              <DropdownMenuItem
                                onClick={() => {
                                  onMentionMember(member.userId)
                                  onOpenChange(false)
                                }}
                              >
                                <AtSign />
                                在输入框 @TA
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingMember(member)
                                  setMemberCardInput(member.card)
                                }}
                              >
                                <IdCard />
                                修改群名片
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                            {!isSelf ? (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuGroup>
                                  <DropdownMenuLabel>
                                    禁言控制
                                  </DropdownMenuLabel>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setBan.mutate({
                                        userId: member.userId,
                                        duration: 600,
                                      })
                                    }
                                  >
                                    <Ban />
                                    禁言 10 分钟
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setBan.mutate({
                                        userId: member.userId,
                                        duration: 3600,
                                      })
                                    }
                                  >
                                    <Ban />
                                    禁言 1 小时
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setBan.mutate({
                                        userId: member.userId,
                                        duration: 86_400,
                                      })
                                    }
                                  >
                                    <Ban />
                                    禁言 1 天
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setBan.mutate({
                                        userId: member.userId,
                                        duration: 0,
                                      })
                                    }
                                  >
                                    <ShieldOff />
                                    解除禁言
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                                <DropdownMenuSeparator />
                                <DropdownMenuGroup>
                                  {member.role !== "owner" ? (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        setAdmin.mutate({
                                          userId: member.userId,
                                          enable: member.role !== "admin",
                                        })
                                      }
                                    >
                                      <Shield />
                                      {member.role === "admin"
                                        ? "取消管理员"
                                        : "设为管理员"}
                                    </DropdownMenuItem>
                                  ) : null}
                                  {member.role !== "owner" ? (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setRejectRejoin(false)
                                        setKickTarget(member)
                                      }}
                                    >
                                      <UserX />
                                      踢出群聊…
                                    </DropdownMenuItem>
                                  ) : null}
                                </DropdownMenuGroup>
                              </>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )
                  })
                )}
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editingMember !== null}
        onOpenChange={(next) => {
          if (!next) setEditingMember(null)
        }}
      >
        <DialogContent className="md:max-w-sm">
          <DialogHeader>
            <DialogTitle>修改群名片</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={editCardId}>
              {editingMember?.nickname || editingMember?.userId} 的群名片
            </Label>
            <Input
              id={editCardId}
              value={memberCardInput}
              maxLength={64}
              placeholder="留空则清除名片"
              onChange={(e) => setMemberCardInput(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingMember(null)}>
              取消
            </Button>
            <Button
              disabled={setCard.isPending}
              onClick={() => void handleConfirmMemberCard()}
            >
              保存名片
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={kickTarget !== null}
        onOpenChange={(next) => {
          if (!next) setKickTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>踢出群成员？</AlertDialogTitle>
            <AlertDialogDescription>
              将把{" "}
              <strong>
                {kickTarget?.card || kickTarget?.nickname || kickTarget?.userId}
              </strong>{" "}
              （{kickTarget?.userId}）移出群聊 {groupId}。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-center gap-2 py-1">
            <Checkbox
              id={rejectId}
              checked={rejectRejoin}
              onCheckedChange={(checked) => setRejectRejoin(checked === true)}
            />
            <Label htmlFor={rejectId} className="text-sm font-normal">
              同时拒绝对方再次申请加群
            </Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={kickMember.isPending}
              onClick={() => void handleConfirmKick()}
            >
              踢出群聊
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={leaveConfirmOpen} onOpenChange={setLeaveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>退出该群聊？</AlertDialogTitle>
            <AlertDialogDescription>
              即将让当前机器人退出{" "}
              <strong>{infoQuery.data?.groupName || groupTitle}</strong>（群号{" "}
              {groupId}）。退出后需重新申请入群。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={leaveGroup.isPending}
              onClick={() => void handleConfirmLeave()}
            >
              确认退群
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
