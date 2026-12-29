import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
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
import { Switch } from "@freewind-ui/primitives/switch"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { NapcatChatType, NapcatInstance } from "@shared/api-contract"
import { AI_ASSISTANT_THINKING_LEVELS } from "@shared/api-contract/schemas/ai-assistant"
import { getActiveHostId, subscribeActiveHostId } from "@shared/client-api"
import { HOST_URL_PARAM, LOCAL_HOST_ID } from "@shared/hosts"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import {
  resolveLoopbackHostUrl,
  useResolveActiveHostUrl,
} from "@web/hooks/use-active-host-url"
import {
  Bot,
  Container,
  ExternalLink,
  Hash,
  Loader2,
  RefreshCw,
  Send,
  Server,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react"
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { isSelfAccount } from "./avatar"
import { NapcatAiSuggestPopover } from "./NapcatAiSuggestPopover"
import { QqAvatar } from "./QqAvatar"
import {
  napcatKeys,
  useEnableNapcatAutoLogin,
  useNapcatAiPersonas,
  useNapcatContacts,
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

type ContactOption = {
  key: string
  type: NapcatChatType
  targetId: string
  title: string
  meta: string
  label: string
  isSelf: boolean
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

const makeContactLabel = (
  type: NapcatChatType,
  title: string,
  targetId: string
): string => `${type === "private" ? "好友" : "群"} · ${title} (${targetId})`

const buildHostFeatureHref = (
  feature: string,
  activeHostId: string
): string => {
  const params = new URLSearchParams()
  if (activeHostId && activeHostId !== LOCAL_HOST_ID) {
    params.set(HOST_URL_PARAM, activeHostId)
  }
  params.set("feature", feature)
  return `/?${params.toString()}`
}

const isHttpUrl = (value: string | null | undefined): value is string =>
  Boolean(
    value && (value.startsWith("http://") || value.startsWith("https://"))
  )

// OneBot11 HTTP 接口需要 access_token 鉴权，直接打开根路径会返回 token verify failed
const buildOneBotStatusLink = (
  resolvedBaseUrl: string,
  accessToken: string | undefined
): { href: string; label: string } | null => {
  try {
    const url = new URL(resolvedBaseUrl)
    if (!url.pathname || url.pathname === "/") {
      url.pathname = "/get_status"
    }
    const label = `${url.origin}${url.pathname}`
    const token = accessToken?.trim()
    if (token) {
      url.searchParams.set("access_token", token)
    }
    return { href: url.toString(), label }
  } catch {
    return null
  }
}

export const NapcatInstanceColumn = ({
  instance,
  hostId,
  hostLabel,
  hostAddress,
  focused = false,
  onOpenDocker,
  onRemove,
  headerSlot,
}: {
  instance: NapcatInstance
  hostId?: string
  hostLabel?: string
  hostAddress?: string | null
  focused?: boolean
  onOpenDocker?: () => void
  onRemove?: () => void
  headerSlot?: ReactNode
}) => {
  const instanceName = instance.name
  const columnRef = useRef<HTMLDivElement | null>(null)
  const qc = useQueryClient()
  const resolveActiveHostUrl = useResolveActiveHostUrl()
  const globalActiveHostId = useSyncExternalStore(
    subscribeActiveHostId,
    getActiveHostId,
    () => LOCAL_HOST_ID
  )
  const effectiveHostId = hostId ?? globalActiveHostId
  const resolveHostUrl = useCallback(
    (rawUrl: string) =>
      hostId
        ? resolveLoopbackHostUrl(
            rawUrl,
            hostAddress ||
              (typeof window !== "undefined" ? window.location.hostname : null)
          )
        : resolveActiveHostUrl(rawUrl),
    [hostId, hostAddress, resolveActiveHostUrl]
  )

  useEffect(() => {
    if (!focused || !columnRef.current) return
    columnRef.current.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    })
  }, [focused])

  const fetchingCount = useIsFetching({
    queryKey: napcatKeys.instanceAll(instanceName, hostId),
  })
  const statusQuery = useNapcatStatus(instanceName, hostId)
  const connected = statusQuery.data?.connected === true
  const selfId = statusQuery.data?.selfId ?? null
  const contactsQuery = useNapcatContacts(instanceName, connected, hostId)
  const settingsQuery = useNapcatSettings(instanceName, true, hostId)

  const [selected, setSelected] = useState<SelectedTarget | null>(null)
  const [draft, setDraft] = useState("")
  const [manualOpen, setManualOpen] = useState(false)
  const [manualType, setManualType] = useState<NapcatChatType>("private")
  const [manualId, setManualId] = useState("")

  const [settingsOpen, setSettingsOpen] = useState(false)
  const piModelsQuery = useNapcatPiModels(settingsOpen, hostId)
  const personasQuery = useNapcatAiPersonas(settingsOpen, hostId)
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
  const [personaIdInput, setPersonaIdInput] = useState("")
  const [systemPromptInput, setSystemPromptInput] = useState("")
  const [autoReplyPrivateInput, setAutoReplyPrivateInput] = useState(false)
  const [autoReplyGroupInput, setAutoReplyGroupInput] = useState(false)

  const updateSettings = useUpdateNapcatSettings(instanceName, hostId)
  const enableAutoLogin = useEnableNapcatAutoLogin(instanceName, hostId)
  const sendMutation = useSendNapcatMessage(instanceName, hostId)

  const messagesQuery = useNapcatMessages(
    instanceName,
    {
      instance: instanceName,
      type: selected?.type ?? "private",
      targetId: selected?.targetId ?? "",
      count: 30,
    },
    connected && selected !== null,
    hostId
  )

  const contactOptions = useMemo<ContactOption[]>(() => {
    const friends: ContactOption[] = (contactsQuery.data?.friends ?? []).map(
      (friend) => {
        const display = friend.remark || friend.nickname || friend.userId
        const title =
          friend.remark && friend.nickname && friend.remark !== friend.nickname
            ? `${friend.remark} (${friend.nickname})`
            : display
        return {
          key: `private:${friend.userId}`,
          type: "private",
          targetId: friend.userId,
          title: display,
          meta: friend.userId,
          label: makeContactLabel("private", title, friend.userId),
          isSelf: isSelfAccount("private", friend.userId, selfId),
        }
      }
    )
    const groups: ContactOption[] = (contactsQuery.data?.groups ?? []).map(
      (group) => {
        const display = group.groupName || group.groupId
        return {
          key: `group:${group.groupId}`,
          type: "group",
          targetId: group.groupId,
          title: display,
          meta:
            group.memberCount !== null
              ? `${group.groupId} · ${group.memberCount} 人`
              : group.groupId,
          label: makeContactLabel("group", display, group.groupId),
          isSelf: false,
        }
      }
    )
    return [...friends, ...groups]
  }, [contactsQuery.data?.friends, contactsQuery.data?.groups, selfId])

  const selectedOption = useMemo<ContactOption | null>(() => {
    if (!selected) return null
    const key = `${selected.type}:${selected.targetId}`
    const matched = contactOptions.find((item) => item.key === key)
    if (matched) return matched
    return {
      key,
      type: selected.type,
      targetId: selected.targetId,
      title: selected.title,
      meta: selected.targetId,
      label: makeContactLabel(selected.type, selected.title, selected.targetId),
      isSelf: isSelfAccount(selected.type, selected.targetId, selfId),
    }
  }, [contactOptions, selected, selfId])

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
  const personaOptions = useMemo(
    () =>
      (personasQuery.data?.personas ?? []).map((persona) => ({
        value: persona.id,
        label: persona.badge
          ? `${persona.name} · ${persona.badge}`
          : persona.name,
        tagline: persona.tagline,
      })),
    [personasQuery.data?.personas]
  )
  const selectedPersonaOption =
    personaOptions.find((opt) => opt.value === personaIdInput) ?? null
  const missingBoundPersona =
    Boolean(personaIdInput) && personasQuery.isSuccess && !selectedPersonaOption
  const thinkingOptions = ["__default__", ...AI_ASSISTANT_THINKING_LEVELS]
  const hasBoundModel = Boolean(
    settingsQuery.data?.aiProviderId && settingsQuery.data?.aiModelId
  )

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
    setPersonaIdInput(settingsQuery.data?.aiPersonaId ?? "")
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
      aiPersonaId: personaIdInput.trim(),
      aiSystemPrompt: systemPromptInput.trim(),
      autoReplyPrivate: autoReplyPrivateInput,
      autoReplyGroup: autoReplyGroupInput,
    })
    setSettingsOpen(false)
  }

  const handleOpenManual = () => {
    const trimmed = manualId.trim()
    if (!/^\d+$/.test(trimmed)) return
    setSelected({
      type: manualType,
      targetId: trimmed,
      title: manualType === "private" ? `QQ ${trimmed}` : `群 ${trimmed}`,
    })
    setManualId("")
    setManualOpen(false)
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

  const refreshInstance = () => {
    void qc.invalidateQueries({
      queryKey: napcatKeys.instanceAll(instanceName, hostId),
    })
  }

  const friendCount = contactsQuery.data?.friends.length ?? 0
  const groupCount = contactsQuery.data?.groups.length ?? 0
  const rawWebUiUrl = statusQuery.data?.webUiUrl ?? instance.webUiUrl ?? null
  const webUiHref = rawWebUiUrl ? resolveHostUrl(rawWebUiUrl) : null
  const rawOneBotUrl =
    settingsQuery.data?.baseUrl ?? statusQuery.data?.baseUrl ?? null
  const oneBotLink = isHttpUrl(rawOneBotUrl)
    ? buildOneBotStatusLink(
        resolveHostUrl(rawOneBotUrl),
        settingsQuery.data?.accessToken
      )
    : null
  const idPrefix = hostId ? `${hostId}-` : ""
  const urlId = `napcat-url-${idPrefix}${instanceName}`
  const wsUrlId = `napcat-ws-url-${idPrefix}${instanceName}`
  const tokenId = `napcat-token-${idPrefix}${instanceName}`
  const autoPrivateId = `napcat-auto-private-${idPrefix}${instanceName}`
  const autoGroupId = `napcat-auto-group-${idPrefix}${instanceName}`
  const promptId = `napcat-system-prompt-${idPrefix}${instanceName}`
  const manualInputId = `napcat-manual-id-${idPrefix}${instanceName}`

  return (
    <Card
      ref={columnRef}
      size="sm"
      className={`flex min-h-[520px] min-w-0 flex-1 flex-col overflow-hidden md:h-full md:min-h-0 md:min-w-[340px] ${
        focused ? "border-primary/60" : ""
      }`}
    >
      <div className="flex min-w-0 flex-col gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <QqAvatar
            type="private"
            id={selfId}
            name={
              statusQuery.data?.nickname || instance.displayName || instanceName
            }
            size="lg"
            fallbackIcon={selfId ? undefined : <Bot className="size-4" />}
          />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-sm font-semibold">
                {instance.displayName || instanceName}
              </span>
              {instance.displayName ? (
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {instanceName}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`${instanceName} 后台链接`}
                    title="后台链接"
                  />
                }
              >
                <ExternalLink />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>机器人后台</DropdownMenuLabel>
                  {webUiHref ? (
                    <DropdownMenuItem
                      render={
                        <a href={webUiHref} target="_blank" rel="noreferrer" />
                      }
                    >
                      <ExternalLink />
                      <span className="min-w-0 flex-1 truncate">
                        NapCat WebUI 登录
                      </span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem disabled>
                      <ExternalLink />
                      <span className="min-w-0 flex-1 truncate">
                        NapCat WebUI（未获取到地址）
                      </span>
                    </DropdownMenuItem>
                  )}
                  {oneBotLink ? (
                    <DropdownMenuItem
                      render={
                        <a
                          href={oneBotLink.href}
                          target="_blank"
                          rel="noreferrer"
                        />
                      }
                    >
                      <Server />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">OneBot11 HTTP 状态</span>
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {oneBotLink.label}
                        </span>
                      </span>
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>HostDeck 页面</DropdownMenuLabel>
                  <DropdownMenuItem
                    render={
                      <a
                        href={buildHostFeatureHref("docker", effectiveHostId)}
                        target="_blank"
                        rel="noreferrer"
                      />
                    }
                  >
                    <Container />
                    <span className="min-w-0 flex-1 truncate">Docker 容器</span>
                    <ExternalLink className="ml-auto text-muted-foreground" />
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    render={
                      <a
                        href={buildHostFeatureHref(
                          "ai-personas",
                          effectiveHostId
                        )}
                        target="_blank"
                        rel="noreferrer"
                      />
                    }
                  >
                    <Users />
                    <span className="min-w-0 flex-1 truncate">AI 角色定义</span>
                    <ExternalLink className="ml-auto text-muted-foreground" />
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    render={
                      <a
                        href={buildHostFeatureHref("pi", effectiveHostId)}
                        target="_blank"
                        rel="noreferrer"
                      />
                    }
                  >
                    <Sparkles />
                    <span className="min-w-0 flex-1 truncate">
                      Pi Agent 模型
                    </span>
                    <ExternalLink className="ml-auto text-muted-foreground" />
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`${instanceName} 连接与模型设置`}
              onClick={openSettings}
            >
              <Settings />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`刷新 ${instanceName}`}
              disabled={fetchingCount > 0}
              onClick={refreshInstance}
            >
              <RefreshCw className={fetchingCount > 0 ? "animate-spin" : ""} />
            </Button>
            {onRemove ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`移除 ${hostLabel ? `${hostLabel} ` : ""}${instanceName}`}
                title="从当前编排页移除"
                onClick={onRemove}
              >
                <X />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {hostLabel ? (
            <Badge variant="outline" className="max-w-full truncate">
              <Server className="size-3 shrink-0" />
              <span className="truncate">{hostLabel}</span>
            </Badge>
          ) : null}
          {headerSlot}
          {statusQuery.data ? (
            <Badge
              variant={connected ? "default" : "destructive"}
              className="max-w-full truncate"
            >
              {connected
                ? `在线 · ${statusQuery.data.nickname ?? ""} (${statusQuery.data.selfId ?? ""})`
                : "未连接"}
            </Badge>
          ) : (
            <Skeleton className="h-5 w-24" />
          )}
          {statusQuery.data ? (
            <Badge
              variant={statusQuery.data.wsConnected ? "secondary" : "outline"}
            >
              {statusQuery.data.wsConnected ? "监听中" : "WS 未连接"}
            </Badge>
          ) : null}
          <Badge
            variant={hasBoundModel ? "secondary" : "outline"}
            className="max-w-full cursor-pointer truncate font-mono"
            onClick={openSettings}
          >
            <Sparkles className="size-3 shrink-0" />
            <span className="truncate">
              {hasBoundModel
                ? `${settingsQuery.data?.aiProviderId} / ${settingsQuery.data?.aiModelId}${settingsQuery.data?.aiThinkingLevel ? ` (${settingsQuery.data.aiThinkingLevel})` : ""}`
                : "未绑定 Pi 模型"}
            </span>
          </Badge>
        </div>
      </div>

      <Separator />

      <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden p-3">
        {statusQuery.data && !connected ? (
          <Alert variant="destructive" className="shrink-0">
            <AlertTitle>未连接到 NapCat OneBot11 接口</AlertTitle>
            <AlertDescription className="flex flex-col gap-2 text-xs">
              <p className="break-words">
                {statusQuery.data.error ??
                  `请确认 ${instanceName} 容器正在运行`}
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
          <Alert className="shrink-0">
            <AlertTitle>未启用重启自动登录</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0 break-words">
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

        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Combobox
              value={selectedOption}
              onValueChange={(opt) => {
                if (!opt) {
                  setSelected(null)
                  return
                }
                setSelected({
                  type: opt.type,
                  targetId: opt.targetId,
                  title: opt.title,
                })
              }}
              items={contactOptions}
              itemToStringLabel={(opt) => opt?.label ?? ""}
              isItemEqualToValue={(a, b) => a.key === b.key}
              disabled={!connected}
            >
              <ComboboxInput
                size="sm"
                aria-label={`${instanceName} 选择好友或群聊`}
                placeholder={
                  !connected
                    ? "未连接，暂不可选择联系人"
                    : contactsQuery.isPending
                      ? "正在加载联系人…"
                      : `选择好友 (${friendCount}) 或群聊 (${groupCount})…`
                }
                showClear={Boolean(selected)}
                disabled={!connected}
              />
              <ComboboxContent>
                <ComboboxEmpty>
                  {contactsQuery.isPending ? "正在加载…" : "无匹配好友或群聊"}
                </ComboboxEmpty>
                <ComboboxList>
                  {(opt: ContactOption) => (
                    <ComboboxItem key={opt.key} value={opt}>
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <QqAvatar
                          type={opt.type}
                          id={opt.targetId}
                          name={opt.title}
                          size="md"
                        />
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium">
                            {opt.title}
                          </span>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-mono text-[11px] text-muted-foreground">
                              {opt.type === "private" ? "好友" : "群聊"} ·{" "}
                              {opt.meta}
                            </span>
                            {opt.isSelf ? (
                              <Badge
                                variant="info"
                                size="sm"
                                className="shrink-0"
                              >
                                本人
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </div>

          <Popover open={manualOpen} onOpenChange={setManualOpen}>
            <PopoverTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label="手动输入 QQ 号或群号"
                  disabled={!connected}
                />
              }
            >
              <Hash />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64">
              <PopoverHeader>
                <PopoverTitle>打开指定号码</PopoverTitle>
              </PopoverHeader>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  className="flex-1"
                  variant={manualType === "private" ? "default" : "outline"}
                  onClick={() => setManualType("private")}
                >
                  好友私聊
                </Button>
                <Button
                  size="sm"
                  className="flex-1"
                  variant={manualType === "group" ? "default" : "outline"}
                  onClick={() => setManualType("group")}
                >
                  群聊
                </Button>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={manualInputId}>
                  {manualType === "private" ? "QQ 号" : "群号"}
                </Label>
                <Input
                  id={manualInputId}
                  inputMode="numeric"
                  value={manualId}
                  placeholder={
                    manualType === "private" ? "输入 QQ 号" : "输入群号"
                  }
                  onChange={(e) => setManualId(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleOpenManual()
                  }}
                />
              </div>
              <Button
                size="sm"
                disabled={!/^\d+$/.test(manualId.trim())}
                onClick={handleOpenManual}
              >
                打开对话
              </Button>
            </PopoverContent>
          </Popover>

          {selected ? (
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={`刷新 ${selected.title} 消息`}
              disabled={messagesQuery.isFetching || !connected}
              onClick={() => void messagesQuery.refetch()}
            >
              <RefreshCw
                className={messagesQuery.isFetching ? "animate-spin" : ""}
              />
            </Button>
          ) : null}
        </div>

        {!selected ? (
          <div className="flex min-h-0 flex-1 items-center justify-center rounded-md border border-dashed bg-muted/15 p-4">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>选择好友或群聊</EmptyTitle>
                <EmptyDescription>
                  从上方下拉列表点选，或点击右侧 # 按钮直接输入 QQ 号 / 群号。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border bg-muted/20">
              <div className="flex min-w-0 shrink-0 items-center gap-2 border-b bg-background/80 px-2.5 py-2">
                <QqAvatar
                  type={selected.type}
                  id={selected.targetId}
                  name={selectedOption?.title ?? selected.title}
                  size="md"
                />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm leading-tight font-medium">
                    {selectedOption?.title ?? selected.title}
                  </span>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {selected.type === "private" ? "好友" : "群聊"} ·{" "}
                      {selectedOption?.meta ?? selected.targetId}
                    </span>
                    {selectedOption?.isSelf ? (
                      <Badge variant="info" size="sm" className="shrink-0">
                        本人
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5">
                {messagesQuery.isPending ? (
                  <Skeleton className="h-32" />
                ) : messagesQuery.data?.note ? (
                  <p className="text-xs break-words text-muted-foreground">
                    {messagesQuery.data.note}
                  </p>
                ) : (messagesQuery.data?.messages.length ?? 0) === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    暂无历史消息
                  </p>
                ) : (
                  messagesQuery.data?.messages.map((msg) => {
                    const senderQq = msg.isSelf
                      ? msg.senderId || selfId
                      : msg.senderId ||
                        (selected.type === "private" ? selected.targetId : null)
                    const avatarName = msg.isSelf
                      ? statusQuery.data?.nickname || "我"
                      : msg.senderName
                    return (
                      <div
                        key={msg.messageId}
                        className={`flex min-w-0 items-start gap-2 ${
                          msg.isSelf ? "flex-row-reverse" : "flex-row"
                        }`}
                      >
                        <QqAvatar
                          type="private"
                          id={senderQq}
                          name={avatarName}
                          size="sm"
                          className="mt-0.5"
                        />
                        <div
                          className={`flex min-w-0 flex-1 flex-col gap-0.5 ${
                            msg.isSelf ? "items-end" : "items-start"
                          }`}
                        >
                          <span className="max-w-full truncate text-[11px] text-muted-foreground">
                            {msg.isSelf ? "我" : msg.senderName} ·{" "}
                            {formatMsgTime(msg.time)}
                          </span>
                          <div
                            className={`max-w-[92%] rounded-lg px-2.5 py-1.5 text-sm break-words whitespace-pre-wrap ${
                              msg.isSelf
                                ? "bg-primary text-primary-foreground"
                                : "border bg-background"
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            <div className="flex min-w-0 shrink-0 flex-col gap-1.5">
              <Textarea
                rows={2}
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
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <NapcatAiSuggestPopover
                  key={`${effectiveHostId}:${selected.type}:${selected.targetId}`}
                  instanceName={instanceName}
                  hostId={hostId}
                  type={selected.type}
                  targetId={selected.targetId}
                  disabled={
                    !connected || !hasBoundModel || sendMutation.isPending
                  }
                  onSelectCandidate={(text) => setDraft(text)}
                />
                <Button
                  size="sm"
                  disabled={
                    !connected || !draft.trim() || sendMutation.isPending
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
        )}
      </CardContent>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto md:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {instance.displayName
                ? `${instance.displayName} (${instanceName})`
                : instanceName}{" "}
              · 连接与 Pi 模型接入
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={urlId}>HTTP 接口地址</Label>
              <Input
                id={urlId}
                className="font-mono"
                value={baseUrlInput}
                placeholder="http://127.0.0.1:3000"
                onChange={(e) => setBaseUrlInput(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={wsUrlId}>
                WebSocket 监听地址（用于自动回复）
              </Label>
              <Input
                id={wsUrlId}
                className="font-mono"
                value={wsUrlInput}
                placeholder="ws://127.0.0.1:3001"
                onChange={(e) => setWsUrlInput(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={tokenId}>Access Token</Label>
              <Input
                id={tokenId}
                className="font-mono"
                value={tokenInput}
                placeholder="留空则不带鉴权头"
                onChange={(e) => setTokenInput(e.target.value)}
              />
            </div>
            <Separator />
            <div className="flex flex-col gap-1.5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_minmax(0,1.2fr)]">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label className="truncate">接入 Pi 模型</Label>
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
                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label className="truncate">Thinking 档位</Label>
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
                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label className="truncate">关联角色（可选）</Label>
                  {personasQuery.isPending ? (
                    <Skeleton className="h-9" />
                  ) : personasQuery.error ? (
                    <p className="text-xs text-destructive">
                      读取 AI 角色失败：{personasQuery.error.message}
                    </p>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <div className="min-w-0 flex-1">
                        <Combobox
                          value={selectedPersonaOption}
                          onValueChange={(opt) =>
                            setPersonaIdInput(opt?.value ?? "")
                          }
                          items={personaOptions}
                          itemToStringLabel={(opt) => opt?.label ?? ""}
                          isItemEqualToValue={(a, b) => a.value === b.value}
                        >
                          <ComboboxInput
                            aria-label="关联 AI 角色"
                            placeholder="不绑定角色（使用默认提示词）"
                          />
                          <ComboboxContent>
                            <ComboboxEmpty>无匹配角色</ComboboxEmpty>
                            <ComboboxList>
                              {personaOptions.map((opt) => (
                                <ComboboxItem key={opt.value} value={opt}>
                                  {opt.label}
                                </ComboboxItem>
                              ))}
                            </ComboboxList>
                          </ComboboxContent>
                        </Combobox>
                      </div>
                      {personaIdInput ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="清除关联角色"
                          onClick={() => setPersonaIdInput("")}
                        >
                          <X />
                        </Button>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
              {selectedPersonaOption?.tagline ? (
                <p className="text-xs text-muted-foreground">
                  {selectedPersonaOption.tagline}
                </p>
              ) : missingBoundPersona ? (
                <p className="text-xs text-destructive">
                  当前关联的角色（{personaIdInput}）已不存在，请重新选择或清除。
                </p>
              ) : null}
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor={autoPrivateId}>私聊自动回复</Label>
                <p className="text-xs text-muted-foreground">
                  收到好友私聊后，自动用所选模型生成并回复
                </p>
              </div>
              <Switch
                id={autoPrivateId}
                checked={autoReplyPrivateInput}
                onCheckedChange={setAutoReplyPrivateInput}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div>
                <Label htmlFor={autoGroupId}>群聊 @自动回复</Label>
                <p className="text-xs text-muted-foreground">
                  仅在群里 @机器人 时自动回复，避免刷屏
                </p>
              </div>
              <Switch
                id={autoGroupId}
                checked={autoReplyGroupInput}
                onCheckedChange={setAutoReplyGroupInput}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={promptId}>补充提示词（可选）</Label>
              <Textarea
                id={promptId}
                rows={3}
                value={systemPromptInput}
                placeholder={
                  personaIdInput
                    ? "追加在所选角色人设之后（仅作用于当前机器人实例）。"
                    : "留空使用默认：用自然、简洁、直接的中文回复，只输出消息正文。"
                }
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
    </Card>
  )
}
