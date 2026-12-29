import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@freewind-ui/primitives/combobox"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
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
import type { NapcatChatType } from "@shared/api-contract"
import { AI_ASSISTANT_THINKING_LEVELS } from "@shared/api-contract/schemas/ai-assistant"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { useResolveActiveHostUrl } from "@web/hooks/use-active-host-url"
import {
  Bot,
  Container,
  ExternalLink,
  Loader2,
  MessageSquare,
  Send,
  Settings,
  Sparkles,
  Users,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  napcatKeys,
  useEnableNapcatAutoLogin,
  useGenerateNapcatAiReply,
  useNapcatContacts,
  useNapcatInstances,
  useNapcatMessages,
  useNapcatPiModels,
  useNapcatSettings,
  useNapcatStatus,
  useSendNapcatMessage,
  useUpdateNapcatSettings,
} from "./queries"

type SelectedTarget = {
  type: NapcatChatType
  targetId: string
  title: string
}

const formatMsgTime = (ms: number): string => {
  if (!ms) return ""
  return new Date(ms).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export const NapcatPage = ({
  instance,
  onSelectInstance,
  onOpenDocker,
}: {
  instance?: string
  onSelectInstance?: (instance: string) => void
  onOpenDocker?: () => void
}) => {
  const qc = useQueryClient()
  const resolveHostUrl = useResolveActiveHostUrl()

  const instancesQuery = useNapcatInstances()
  const instances = instancesQuery.data?.instances ?? []
  const activeInstance =
    instance || instancesQuery.data?.defaultInstance || "napcat-1"
  const activeInstanceMeta =
    instances.find((item) => item.name === activeInstance) ?? null
  const fetchingCount = useIsFetching({
    queryKey: napcatKeys.instanceAll(activeInstance),
  })

  const statusQuery = useNapcatStatus(activeInstance)
  const connected = statusQuery.data?.connected === true
  const contactsQuery = useNapcatContacts(activeInstance, connected)

  const [contactTab, setContactTab] = useState<"private" | "group">("private")
  const [search, setSearch] = useState("")
  const [manualId, setManualId] = useState("")
  const [selected, setSelected] = useState<SelectedTarget | null>(null)
  const [draft, setDraft] = useState("")

  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsQuery = useNapcatSettings(activeInstance, true)
  const piModelsQuery = useNapcatPiModels(settingsOpen)
  const [baseUrlInput, setBaseUrlInput] = useState("")
  const [wsUrlInput, setWsUrlInput] = useState("")
  const [tokenInput, setTokenInput] = useState("")
  const [initialConnection, setInitialConnection] = useState({
    baseUrl: "",
    wsUrl: "",
    accessToken: "",
  })
  const [modelValue, setModelValue] = useState("")
  const [thinkingLevelInput, setThinkingLevelInput] = useState("__default__")
  const [systemPromptInput, setSystemPromptInput] = useState("")
  const [autoReplyPrivateInput, setAutoReplyPrivateInput] = useState(false)
  const [autoReplyGroupInput, setAutoReplyGroupInput] = useState(false)

  const updateSettings = useUpdateNapcatSettings(activeInstance)
  const enableAutoLogin = useEnableNapcatAutoLogin(activeInstance)
  const sendMutation = useSendNapcatMessage(activeInstance)
  const aiReplyMutation = useGenerateNapcatAiReply(activeInstance)

  const handleSelectInstance = (next: string | null) => {
    if (!next || next === activeInstance) return
    setSelected(null)
    setSearch("")
    setManualId("")
    setDraft("")
    onSelectInstance?.(next)
  }

  const modelOptions = useMemo(() => {
    const options: {
      value: string
      label: string
      providerId: string
      modelId: string
    }[] = []
    for (const entry of piModelsQuery.data?.providers ?? []) {
      const providerLabel = entry.provider.name || entry.id
      for (const model of entry.provider.models) {
        options.push({
          value: `${entry.id}::${model.id}`,
          label: `${providerLabel} / ${model.name || model.id}`,
          providerId: entry.id,
          modelId: model.id,
        })
      }
    }
    return options
  }, [piModelsQuery.data?.providers])

  const selectedModelOption =
    modelOptions.find((opt) => opt.value === modelValue) ?? null
  const thinkingOptions = ["__default__", ...AI_ASSISTANT_THINKING_LEVELS]

  const hasBoundModel = Boolean(
    settingsQuery.data?.aiProviderId && settingsQuery.data?.aiModelId
  )

  const messagesQuery = useNapcatMessages(
    activeInstance,
    {
      instance: activeInstance,
      type: selected?.type ?? "private",
      targetId: selected?.targetId ?? "",
      count: 30,
    },
    connected && selected !== null
  )

  const filteredFriends = useMemo(() => {
    const kw = search.trim().toLowerCase()
    const list = contactsQuery.data?.friends ?? []
    if (!kw) return list
    return list.filter(
      (f) =>
        f.userId.includes(kw) ||
        f.nickname.toLowerCase().includes(kw) ||
        f.remark.toLowerCase().includes(kw)
    )
  }, [contactsQuery.data?.friends, search])

  const filteredGroups = useMemo(() => {
    const kw = search.trim().toLowerCase()
    const list = contactsQuery.data?.groups ?? []
    if (!kw) return list
    return list.filter(
      (g) => g.groupId.includes(kw) || g.groupName.toLowerCase().includes(kw)
    )
  }, [contactsQuery.data?.groups, search])

  const openSettings = () => {
    const initialBaseUrl =
      settingsQuery.data?.baseUrl ??
      statusQuery.data?.baseUrl ??
      "http://127.0.0.1:3000"
    const initialWsUrl = settingsQuery.data?.wsUrl ?? "ws://127.0.0.1:3001"
    const initialToken = settingsQuery.data?.accessToken ?? ""
    setBaseUrlInput(initialBaseUrl)
    setWsUrlInput(initialWsUrl)
    setTokenInput(initialToken)
    setInitialConnection({
      baseUrl: initialBaseUrl.trim(),
      wsUrl: initialWsUrl.trim(),
      accessToken: initialToken.trim(),
    })
    setModelValue(
      settingsQuery.data?.aiProviderId && settingsQuery.data?.aiModelId
        ? `${settingsQuery.data.aiProviderId}::${settingsQuery.data.aiModelId}`
        : ""
    )
    setThinkingLevelInput(settingsQuery.data?.aiThinkingLevel || "__default__")
    setSystemPromptInput(settingsQuery.data?.aiSystemPrompt ?? "")
    setAutoReplyPrivateInput(settingsQuery.data?.autoReplyPrivate ?? false)
    setAutoReplyGroupInput(settingsQuery.data?.autoReplyGroup ?? false)
    setSettingsOpen(true)
  }

  const handleSaveSettings = async () => {
    const sepIndex = modelValue.indexOf("::")
    const aiProviderId = sepIndex > 0 ? modelValue.slice(0, sepIndex) : ""
    const aiModelId = sepIndex > 0 ? modelValue.slice(sepIndex + 2) : ""
    const nextBaseUrl = baseUrlInput.trim()
    const nextWsUrl = wsUrlInput.trim()
    const nextToken = tokenInput.trim()
    const connectionChanged =
      nextBaseUrl !== initialConnection.baseUrl ||
      nextWsUrl !== initialConnection.wsUrl ||
      nextToken !== initialConnection.accessToken
    await updateSettings.mutateAsync({
      ...(connectionChanged
        ? {
            baseUrl: nextBaseUrl,
            wsUrl: nextWsUrl,
            accessToken: nextToken,
          }
        : {}),
      aiProviderId,
      aiModelId,
      aiThinkingLevel:
        thinkingLevelInput === "__default__" ? "" : thinkingLevelInput,
      aiSystemPrompt: systemPromptInput.trim(),
      autoReplyPrivate: autoReplyPrivateInput,
      autoReplyGroup: autoReplyGroupInput,
    })
    setSettingsOpen(false)
  }

  const handleAiReply = async (send: boolean) => {
    if (!selected) return
    const res = await aiReplyMutation.mutateAsync({
      type: selected.type,
      targetId: selected.targetId,
      instruction: draft.trim(),
      send,
    })
    setDraft(send ? "" : res.text)
  }

  const handleOpenManual = () => {
    const trimmed = manualId.trim()
    if (!/^\d+$/.test(trimmed)) return
    setSelected({
      type: contactTab,
      targetId: trimmed,
      title: contactTab === "private" ? `QQ ${trimmed}` : `群 ${trimmed}`,
    })
  }

  const handleSend = async () => {
    if (!selected) return
    const text = draft.trim()
    if (!text) return
    await sendMutation.mutateAsync({
      type: selected.type,
      targetId: selected.targetId,
      message: text,
    })
    setDraft("")
  }

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: napcatKeys.instances }),
      qc.invalidateQueries({
        queryKey: napcatKeys.instanceAll(activeInstance),
      }),
    ])
  }

  const formatInstanceLabel = (item: {
    name: string
    displayName: string | null
  }): string =>
    item.displayName ? `${item.displayName} (${item.name})` : item.name

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Bot className="size-4" />
        <PageHeader title="QQ 机器人" />
        {instances.length > 1 && onSelectInstance ? (
          <Select value={activeInstance} onValueChange={handleSelectInstance}>
            <SelectTrigger className="w-auto min-w-36" size="sm">
              <SelectValue>
                {activeInstanceMeta
                  ? formatInstanceLabel(activeInstanceMeta)
                  : activeInstance}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {instances.map((item) => (
                <SelectItem key={item.name} value={item.name}>
                  {formatInstanceLabel(item)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="outline" className="font-mono">
            {activeInstanceMeta
              ? formatInstanceLabel(activeInstanceMeta)
              : activeInstance}
          </Badge>
        )}
        {statusQuery.data ? (
          <Badge variant={connected ? "default" : "destructive"}>
            {connected
              ? `在线 · ${statusQuery.data.nickname ?? ""} (${statusQuery.data.selfId ?? ""})`
              : "未连接"}
          </Badge>
        ) : null}
        {statusQuery.data ? (
          <Badge
            variant={statusQuery.data.wsConnected ? "secondary" : "outline"}
          >
            {statusQuery.data.wsConnected ? "监听中" : "WS 未连接"}
          </Badge>
        ) : null}
        <Badge
          variant={hasBoundModel ? "secondary" : "outline"}
          className="cursor-pointer font-mono"
          onClick={openSettings}
        >
          <Sparkles className="size-3" />
          {hasBoundModel
            ? `${settingsQuery.data?.aiProviderId} / ${settingsQuery.data?.aiModelId}${settingsQuery.data?.aiThinkingLevel ? ` (${settingsQuery.data.aiThinkingLevel})` : ""}`
            : "未绑定 Pi 模型"}
        </Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openSettings}>
            <Settings />
            连接与模型
          </Button>
          <RefreshButton
            onRefresh={() => void refreshAll()}
            loading={fetchingCount > 0}
            disabled={fetchingCount > 0}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-3 sm:p-4">
        {statusQuery.data && !connected ? (
          <Alert variant="destructive">
            <AlertTitle>未连接到 NapCat OneBot11 接口</AlertTitle>
            <AlertDescription className="flex flex-col gap-2 text-xs">
              <p>
                {statusQuery.data.error ??
                  `请确认 ${activeInstance} 容器正在运行`}
                （当前地址：{statusQuery.data.baseUrl}）
              </p>
              {statusQuery.data.instanceDir ? (
                <p className="font-mono break-all text-muted-foreground">
                  安装目录：{statusQuery.data.instanceDir}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {onOpenDocker ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenDocker()}
                  >
                    <Container />去 Docker 开启 / 重启
                  </Button>
                ) : null}
                {statusQuery.data.webUiUrl ? (
                  <Button
                    size="sm"
                    variant="outline"
                    render={
                      <a
                        href={resolveHostUrl(statusQuery.data.webUiUrl)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink />
                        打开 NapCat WebUI 登录
                      </a>
                    }
                  />
                ) : null}
              </div>
            </AlertDescription>
          </Alert>
        ) : statusQuery.data &&
          connected &&
          statusQuery.data.selfId &&
          statusQuery.data.instanceDir &&
          statusQuery.data.autoLoginAccount !== statusQuery.data.selfId ? (
          <Alert>
            <AlertTitle>未启用重启自动登录</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0">
                {statusQuery.data.autoLoginAccount
                  ? `当前配置自动登录 QQ ${statusQuery.data.autoLoginAccount}，与在线账号 ${statusQuery.data.selfId} 不一致。`
                  : `容器重启后可能需重新扫码，可将当前 QQ ${statusQuery.data.selfId} 写入 webui.json 自动登录。`}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={enableAutoLogin.isPending}
                onClick={() => enableAutoLogin.mutate()}
              >
                {enableAutoLogin.isPending ? (
                  <Loader2 className="animate-spin" />
                ) : null}
                启用自动登录
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Card className="flex min-h-0 flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">联系人与群聊</CardTitle>
              <Input
                value={search}
                placeholder="搜索昵称 / 备注 / 号码"
                onChange={(e) => setSearch(e.target.value)}
              />
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-2">
              <Tabs
                value={contactTab}
                onValueChange={(next) =>
                  setContactTab(next as "private" | "group")
                }
                className="flex min-h-0 flex-1 flex-col gap-2"
              >
                <TabsList className="w-full">
                  <TabsTrigger value="private" className="flex-1">
                    <MessageSquare className="size-3.5" />
                    好友（{contactsQuery.data?.friends.length ?? 0}）
                  </TabsTrigger>
                  <TabsTrigger value="group" className="flex-1">
                    <Users className="size-3.5" />
                    群聊（{contactsQuery.data?.groups.length ?? 0}）
                  </TabsTrigger>
                </TabsList>

                <div className="flex gap-2">
                  <Input
                    value={manualId}
                    placeholder={
                      contactTab === "private"
                        ? "直接输入 QQ 号"
                        : "直接输入群号"
                    }
                    onChange={(e) => setManualId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleOpenManual()
                    }}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!/^\d+$/.test(manualId.trim())}
                    onClick={handleOpenManual}
                  >
                    打开
                  </Button>
                </div>

                <TabsContent
                  value="private"
                  className="min-h-0 flex-1 overflow-auto"
                >
                  {contactsQuery.isPending ? (
                    <Skeleton className="h-32" />
                  ) : filteredFriends.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      暂无匹配好友
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {filteredFriends.map((friend) => {
                        const displayName =
                          friend.remark || friend.nickname || friend.userId
                        const active =
                          selected?.type === "private" &&
                          selected.targetId === friend.userId
                        return (
                          <button
                            key={friend.userId}
                            type="button"
                            onClick={() =>
                              setSelected({
                                type: "private",
                                targetId: friend.userId,
                                title: displayName,
                              })
                            }
                            className={`flex flex-col rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                              active
                                ? "border-primary bg-primary/5"
                                : "border-transparent hover:bg-muted/60"
                            }`}
                          >
                            <span className="truncate font-medium">
                              {displayName}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {friend.userId}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </TabsContent>

                <TabsContent
                  value="group"
                  className="min-h-0 flex-1 overflow-auto"
                >
                  {contactsQuery.isPending ? (
                    <Skeleton className="h-32" />
                  ) : filteredGroups.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      暂无匹配群聊
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {filteredGroups.map((group) => {
                        const displayName = group.groupName || group.groupId
                        const active =
                          selected?.type === "group" &&
                          selected.targetId === group.groupId
                        return (
                          <button
                            key={group.groupId}
                            type="button"
                            onClick={() =>
                              setSelected({
                                type: "group",
                                targetId: group.groupId,
                                title: displayName,
                              })
                            }
                            className={`flex flex-col rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                              active
                                ? "border-primary bg-primary/5"
                                : "border-transparent hover:bg-muted/60"
                            }`}
                          >
                            <span className="truncate font-medium">
                              {displayName}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {group.groupId}
                              {group.memberCount !== null
                                ? ` · ${group.memberCount} 人`
                                : ""}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <Card className="flex min-h-[360px] flex-col">
            {!selected ? (
              <CardContent className="flex flex-1 items-center justify-center">
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>选择一个好友或群聊</EmptyTitle>
                    <EmptyDescription>
                      从左侧列表点选，或直接输入 QQ 号 /
                      群号即可查看最近消息并发送。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </CardContent>
            ) : (
              <>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">
                      {selected.title}
                    </CardTitle>
                    <p className="font-mono text-xs text-muted-foreground">
                      {selected.type === "private" ? "私聊" : "群聊"} ·{" "}
                      {selected.targetId}
                    </p>
                  </div>
                  <RefreshButton
                    onRefresh={() => void messagesQuery.refetch()}
                    loading={messagesQuery.isFetching}
                    disabled={messagesQuery.isFetching}
                  />
                </CardHeader>
                <Separator />
                <CardContent className="flex min-h-0 flex-1 flex-col gap-3 pt-3">
                  <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto rounded-md border bg-muted/20 p-3">
                    {messagesQuery.isPending ? (
                      <Skeleton className="h-32" />
                    ) : messagesQuery.data?.note ? (
                      <p className="text-xs text-muted-foreground">
                        {messagesQuery.data.note}
                      </p>
                    ) : (messagesQuery.data?.messages.length ?? 0) === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        暂无历史消息
                      </p>
                    ) : (
                      messagesQuery.data?.messages.map((msg) => (
                        <div
                          key={msg.messageId}
                          className={`flex flex-col gap-0.5 ${
                            msg.isSelf ? "items-end" : "items-start"
                          }`}
                        >
                          <span className="text-[11px] text-muted-foreground">
                            {msg.isSelf ? "我" : msg.senderName} ·{" "}
                            {formatMsgTime(msg.time)}
                          </span>
                          <div
                            className={`max-w-[85%] rounded-lg px-3 py-1.5 text-sm break-words whitespace-pre-wrap ${
                              msg.isSelf
                                ? "bg-primary text-primary-foreground"
                                : "border bg-background"
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                    <Textarea
                      rows={3}
                      value={draft}
                      placeholder="输入消息内容…（Ctrl/Cmd + Enter 发送）"
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault()
                          void handleSend()
                        }
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        API: POST /api/napcat/messages · /api/napcat/ai-reply
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            !connected ||
                            !hasBoundModel ||
                            aiReplyMutation.isPending ||
                            sendMutation.isPending
                          }
                          onClick={() => void handleAiReply(false)}
                        >
                          {aiReplyMutation.isPending ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Sparkles />
                          )}
                          AI 起草
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={
                            !connected ||
                            !hasBoundModel ||
                            aiReplyMutation.isPending ||
                            sendMutation.isPending
                          }
                          onClick={() => void handleAiReply(true)}
                        >
                          <Sparkles />
                          AI 发送
                        </Button>
                        <Button
                          size="sm"
                          disabled={
                            !connected ||
                            !draft.trim() ||
                            sendMutation.isPending ||
                            aiReplyMutation.isPending
                          }
                          onClick={() => void handleSend()}
                        >
                          {sendMutation.isPending ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Send />
                          )}
                          发送
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </>
            )}
          </Card>
        </div>
      </div>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>NapCat 连接与 Pi 模型接入</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="napcat-url">HTTP 接口地址</Label>
              <Input
                id="napcat-url"
                className="font-mono"
                value={baseUrlInput}
                placeholder="http://127.0.0.1:3000"
                onChange={(e) => setBaseUrlInput(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="napcat-ws-url">
                WebSocket 监听地址（用于自动回复）
              </Label>
              <Input
                id="napcat-ws-url"
                className="font-mono"
                value={wsUrlInput}
                placeholder="ws://127.0.0.1:3001"
                onChange={(e) => setWsUrlInput(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="napcat-token">Access Token</Label>
              <Input
                id="napcat-token"
                className="font-mono"
                value={tokenInput}
                placeholder="留空则不带鉴权头"
                onChange={(e) => setTokenInput(e.target.value)}
              />
            </div>
            <Separator />
            <div className="flex flex-col gap-1.5">
              <Label>接入 Pi 模型（可搜索）</Label>
              {piModelsQuery.isPending ? (
                <Skeleton className="h-9" />
              ) : piModelsQuery.error ? (
                <p className="text-xs text-destructive">
                  读取 Pi 模型失败：{piModelsQuery.error.message}
                </p>
              ) : modelOptions.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Pi 配置中暂无模型，请先在「Pi Agent」页面添加 Provider
                  与模型。
                </p>
              ) : (
                <Combobox
                  value={selectedModelOption}
                  onValueChange={(opt) => setModelValue(opt?.value ?? "")}
                  items={modelOptions}
                  itemToStringLabel={(opt) => opt?.label ?? ""}
                  isItemEqualToValue={(a, b) => a.value === b.value}
                >
                  <ComboboxInput
                    aria-label="接入 Pi 模型"
                    placeholder="搜索 Provider 或模型…"
                  />
                  <ComboboxContent>
                    <ComboboxEmpty>无匹配模型</ComboboxEmpty>
                    <ComboboxList>
                      {modelOptions.map((opt) => (
                        <ComboboxItem key={opt.value} value={opt}>
                          {opt.label}
                        </ComboboxItem>
                      ))}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Thinking 档位</Label>
              <Combobox
                items={thinkingOptions}
                value={thinkingLevelInput}
                onValueChange={(value) =>
                  setThinkingLevelInput(value ?? "__default__")
                }
              >
                <ComboboxInput aria-label="Thinking 档位" />
                <ComboboxContent>
                  <ComboboxEmpty>无匹配项</ComboboxEmpty>
                  <ComboboxList>
                    {(item) => (
                      <ComboboxItem key={item} value={item}>
                        {item === "__default__" ? "跟随 Pi 默认" : item}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor="napcat-auto-private">私聊自动回复</Label>
                <p className="text-xs text-muted-foreground">
                  收到好友私聊后，自动用所选模型生成并回复
                </p>
              </div>
              <Switch
                id="napcat-auto-private"
                checked={autoReplyPrivateInput}
                onCheckedChange={setAutoReplyPrivateInput}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor="napcat-auto-group">群聊 @自动回复</Label>
                <p className="text-xs text-muted-foreground">
                  仅在群里 @机器人 时自动回复，避免刷屏
                </p>
              </div>
              <Switch
                id="napcat-auto-group"
                checked={autoReplyGroupInput}
                onCheckedChange={setAutoReplyGroupInput}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="napcat-system-prompt">
                AI 系统提示词（可选）
              </Label>
              <Textarea
                id="napcat-system-prompt"
                rows={3}
                value={systemPromptInput}
                placeholder="留空使用默认：用自然、简洁、直接的中文回复，只输出消息正文。"
                onChange={(e) => setSystemPromptInput(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenDocker ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSettingsOpen(false)
                    onOpenDocker()
                  }}
                >
                  <Container />去 Docker 管理容器
                </Button>
              ) : null}
              {statusQuery.data?.webUiUrl ? (
                <Button
                  size="sm"
                  variant="outline"
                  render={
                    <a
                      href={resolveHostUrl(statusQuery.data.webUiUrl)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                      打开 NapCat WebUI 登录
                    </a>
                  }
                />
              ) : null}
            </div>
            {statusQuery.data?.instanceDir ? (
              <p className="font-mono text-xs break-all text-muted-foreground">
                实例目录：{statusQuery.data.instanceDir}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              默认会自动读取本机{" "}
              <code className="font-mono">
                ~/napcat/instances/*/config/onebot11_*.json
              </code>{" "}
              中已启用的 HTTP 与 WebSocket 服务配置；模型直接复用「Pi Agent」
              页面配置。
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsOpen(false)}>
              取消
            </Button>
            <Button
              disabled={updateSettings.isPending || !baseUrlInput.trim()}
              onClick={() => void handleSaveSettings()}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
