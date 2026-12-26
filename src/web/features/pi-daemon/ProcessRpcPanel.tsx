import { CodeBlock } from "@freewind-ui/components/code-block"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import type {
  PiDaemonProcessInfo,
  PiDaemonRpcResult,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { ConfirmActionDialog } from "@web/features/pi-daemon/ConfirmActionDialog"
import { prettyJson } from "@web/features/pi-daemon/display"
import {
  usePiDaemonModelOptionsMutation,
  usePiDaemonRpcMutation,
} from "@web/features/pi-daemon/queries"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useState } from "react"
import { toast } from "sonner"

type ReadMethod = "getState" | "getSessionStats" | "getCommands"

const READ_ACTIONS: readonly { method: ReadMethod; label: string }[] = [
  { method: "getState", label: "读取状态" },
  { method: "getSessionStats", label: "读取会话统计" },
  { method: "getCommands", label: "读取命令列表" },
]

type ModelOption = { provider: string; id: string }

type CommandItem = {
  name: string
  description: string
  source: string
}

type SessionStateView = {
  provider: string
  modelId: string
  thinkingLevel: string
  sessionName: string
  isStreaming: boolean
  isCompacting: boolean
  messageCount: number | null
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const stringField = (
  record: Record<string, unknown> | null,
  key: string
): string => {
  const value = record?.[key]
  return typeof value === "string" ? value : ""
}

const numberField = (
  record: Record<string, unknown> | null,
  key: string
): number | null => {
  const value = record?.[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

const parseModels = (data: unknown): ModelOption[] => {
  if (!Array.isArray(data)) return []
  const models: ModelOption[] = []
  for (const item of data) {
    const record = asRecord(item)
    const provider = stringField(record, "provider")
    const id = stringField(record, "id")
    if (provider !== "" && id !== "") models.push({ provider, id })
  }
  return models
}

const parseLevels = (data: unknown): string[] =>
  Array.isArray(data)
    ? data.filter((item): item is string => typeof item === "string")
    : []

const parseCommands = (data: unknown): CommandItem[] => {
  if (!Array.isArray(data)) return []
  const commands: CommandItem[] = []
  for (const item of data) {
    const record = asRecord(item)
    const name = stringField(record, "name")
    if (name === "") continue
    commands.push({
      name,
      description: stringField(record, "description"),
      source: stringField(record, "source"),
    })
  }
  return commands
}

const parseSessionState = (data: unknown): SessionStateView | null => {
  const record = asRecord(data)
  if (!record) return null
  const model = asRecord(record.model)
  return {
    provider: stringField(model, "provider"),
    modelId: stringField(model, "id"),
    thinkingLevel: stringField(record, "thinkingLevel"),
    sessionName: stringField(record, "sessionName"),
    isStreaming: record.isStreaming === true,
    isCompacting: record.isCompacting === true,
    messageCount: numberField(record, "messageCount"),
  }
}

const modelKey = (provider: string, id: string): string =>
  JSON.stringify([provider, id])

const parseModelKey = (key: string): ModelOption | null => {
  try {
    const parsed: unknown = JSON.parse(key)
    if (
      Array.isArray(parsed) &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "string"
    ) {
      return { provider: parsed[0], id: parsed[1] }
    }
  } catch {
    // 非法 key 视为未选择
  }
  return null
}

const modelLabel = (key: string, models: readonly ModelOption[]): string => {
  const option = parseModelKey(key)
  if (!option) return "选择模型"
  const matched = models.find(
    (item) => item.provider === option.provider && item.id === option.id
  )
  return matched
    ? `${matched.provider} / ${matched.id}`
    : `${option.provider} / ${option.id}`
}

type ProcessRpcPanelProps = {
  process: PiDaemonProcessInfo
}

/** 进程详情里的会话 RPC 面板：按需读取、重命名、压缩上下文与模型/思考档位切换。 */
export const ProcessRpcPanel = ({ process }: ProcessRpcPanelProps) => {
  const rpcMutation = usePiDaemonRpcMutation()
  const modelOptionsMutation = usePiDaemonModelOptionsMutation()
  const [results, setResults] = useState<
    Partial<Record<ReadMethod, PiDaemonRpcResult>>
  >({})
  const [readErrors, setReadErrors] = useState<
    Partial<Record<ReadMethod, string>>
  >({})
  const [actionError, setActionError] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState("")
  const [compactResult, setCompactResult] = useState<PiDaemonRpcResult | null>(
    null
  )
  const [compactConfirmOpen, setCompactConfirmOpen] = useState(false)
  const [models, setModels] = useState<ModelOption[]>([])
  const [levels, setLevels] = useState<string[]>([])
  const [sessionState, setSessionState] = useState<SessionStateView | null>(
    null
  )
  const [modelsLoaded, setModelsLoaded] = useState(false)
  const [selectedModel, setSelectedModel] = useState("")
  const [selectedLevel, setSelectedLevel] = useState("")

  const pendingMethod = rpcMutation.isPending
    ? rpcMutation.variables?.method
    : undefined
  const actionBusy = rpcMutation.isPending || modelOptionsMutation.isPending
  const compactPending = pendingMethod === "compact"
  const busyFor = (method: string): boolean => pendingMethod === method

  useHistoryOverlay(compactConfirmOpen, () => {
    if (!compactPending) setCompactConfirmOpen(false)
  })

  const requestRead = (method: ReadMethod): void => {
    if (!process.alive || rpcMutation.isPending) return
    setReadErrors((previous) => {
      const next = { ...previous }
      delete next[method]
      return next
    })
    rpcMutation.mutate(
      { id: process.id, method, args: [] },
      {
        onSuccess: (result) => {
          setResults((previous) => ({ ...previous, [method]: result }))
        },
        onError: (error, variables) => {
          setReadErrors((previous) => ({
            ...previous,
            [variables.method as ReadMethod]: describeError(error),
          }))
        },
      }
    )
  }

  const loadModelOptions = (): void => {
    if (!process.alive || modelOptionsMutation.isPending) return
    setActionError(null)
    modelOptionsMutation.mutate(
      { id: process.id },
      {
        onSuccess: (data) => {
          const nextState = parseSessionState(data.state.data)
          const nextModels = parseModels(data.models.data)
          const nextLevels = parseLevels(data.levels.data)
          setModels(nextModels)
          setLevels(nextLevels)
          setModelsLoaded(true)
          setSessionState(nextState)
          if (nextState) {
            setSelectedModel(
              nextState.provider !== "" && nextState.modelId !== ""
                ? modelKey(nextState.provider, nextState.modelId)
                : ""
            )
            setSelectedLevel(nextState.thinkingLevel)
            if (nextState.sessionName !== "")
              setNameDraft(nextState.sessionName)
          }
        },
        onError: (error) => setActionError(describeError(error)),
      }
    )
  }

  const renameSession = (): void => {
    const next = nameDraft.trim()
    if (next === "" || !process.alive || actionBusy) return
    setActionError(null)
    rpcMutation.mutate(
      { id: process.id, method: "setSessionName", args: [next] },
      {
        onSuccess: () => {
          setSessionState((previous) =>
            previous ? { ...previous, sessionName: next } : previous
          )
          toast.success(`已将会话重命名为 ${next}`)
        },
        onError: (error) => setActionError(describeError(error)),
      }
    )
  }

  const compactSession = (): void => {
    if (!process.alive || actionBusy) return
    setActionError(null)
    rpcMutation.mutate(
      { id: process.id, method: "compact", args: [] },
      {
        onSuccess: (result) => {
          setCompactResult(result)
          setCompactConfirmOpen(false)
          const record = asRecord(result.data)
          const tokensBefore = numberField(record, "tokensBefore")
          toast.success(
            tokensBefore !== null
              ? `已压缩会话上下文（压缩前 ${tokensBefore} tokens）`
              : "已压缩会话上下文"
          )
        },
        onError: (error) => {
          setCompactConfirmOpen(false)
          setActionError(describeError(error))
        },
      }
    )
  }

  const applyModel = (): void => {
    const option = parseModelKey(selectedModel)
    if (!option || !process.alive || actionBusy) return
    setActionError(null)
    rpcMutation.mutate(
      {
        id: process.id,
        method: "setModel",
        args: [option.provider, option.id],
      },
      {
        onSuccess: () => {
          setSessionState((previous) =>
            previous
              ? {
                  ...previous,
                  provider: option.provider,
                  modelId: option.id,
                }
              : previous
          )
          toast.success(`已切换模型为 ${option.provider}/${option.id}`)
          // 不同模型支持的思考档位不同，切换后重新读取可选项。
          loadModelOptions()
        },
        onError: (error) => setActionError(describeError(error)),
      }
    )
  }

  const applyThinkingLevel = (): void => {
    if (selectedLevel === "" || !process.alive || actionBusy) return
    setActionError(null)
    rpcMutation.mutate(
      {
        id: process.id,
        method: "setThinkingLevel",
        args: [selectedLevel],
      },
      {
        onSuccess: () => {
          setSessionState((previous) =>
            previous ? { ...previous, thinkingLevel: selectedLevel } : previous
          )
          toast.success(`已设置思考档位为 ${selectedLevel}`)
        },
        onError: (error) => setActionError(describeError(error)),
      }
    )
  }

  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">会话 RPC</h3>
        <div className="flex flex-wrap items-center gap-2">
          {READ_ACTIONS.map((item) => (
            <Button
              key={item.method}
              variant="outline"
              size="sm"
              loading={busyFor(item.method)}
              loadingLabel="读取中…"
              disabled={!process.alive || rpcMutation.isPending}
              onClick={() => requestRead(item.method)}
            >
              {item.label}
              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                {item.method}
              </span>
            </Button>
          ))}
        </div>
        {READ_ACTIONS.map((item) => {
          const result = results[item.method]
          const error = readErrors[item.method]
          if (!result && !error) return null
          return (
            <div key={item.method} className="flex flex-col gap-1.5">
              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                {item.method}
              </span>
              {error ? (
                <Alert variant="destructive">
                  <AlertTitle>读取 {item.method} 失败</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : item.method === "getCommands" ? (
                <CommandList commands={parseCommands(result?.data)} />
              ) : (
                <CodeBlock
                  lang="json"
                  code={
                    typeof (result?.data ?? null) === "string"
                      ? String(result?.data)
                      : prettyJson(result?.data ?? null)
                  }
                  className="max-h-56 overflow-auto"
                />
              )}
            </div>
          )
        })}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-medium">会话操作</h3>

        {actionError !== null ? (
          <Alert variant="destructive">
            <AlertTitle>会话操作失败</AlertTitle>
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">会话名称</span>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              aria-label="会话名称"
              placeholder="输入新的会话名称"
              className="min-w-0 flex-1 basis-48"
              disabled={!process.alive || actionBusy}
            />
            <Button
              variant="outline"
              size="sm"
              loading={busyFor("setSessionName")}
              loadingLabel="保存中…"
              disabled={!process.alive || actionBusy || nameDraft.trim() === ""}
              onClick={renameSession}
            >
              保存名称
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={compactPending}
            loadingLabel="压缩中…"
            disabled={!process.alive || actionBusy}
            onClick={() => setCompactConfirmOpen(true)}
          >
            压缩上下文
          </Button>
        </div>
        {compactResult ? (
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[0.6875rem] text-muted-foreground">
              compact
            </span>
            <CodeBlock
              lang="json"
              code={
                typeof compactResult.data === "string"
                  ? compactResult.data
                  : prettyJson(compactResult.data)
              }
              className="max-h-56 overflow-auto"
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">
              模型与思考档位
            </span>
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              loading={modelOptionsMutation.isPending}
              loadingLabel="读取中…"
              disabled={!process.alive || actionBusy}
              onClick={loadModelOptions}
            >
              {modelsLoaded ? "重新读取" : "读取模型与档位"}
            </Button>
          </div>

          {modelsLoaded && sessionState ? (
            <div className="flex flex-col gap-3 rounded-md border p-3">
              <div className="flex flex-col gap-1 text-xs">
                <span>
                  当前模型：
                  <span className="font-mono">
                    {sessionState.provider !== ""
                      ? `${sessionState.provider}/${sessionState.modelId}`
                      : "—"}
                  </span>
                </span>
                <span>
                  当前档位：
                  <span className="font-mono">
                    {sessionState.thinkingLevel || "—"}
                  </span>
                </span>
                <span>会话名称：{sessionState.sessionName || "—"}</span>
                <span>
                  运行状态：
                  {sessionState.isStreaming ? "执行中" : "空闲"}
                  {sessionState.isCompacting ? "（压缩中）" : ""}
                </span>
                {sessionState.messageCount !== null ? (
                  <span>消息数：{sessionState.messageCount}</span>
                ) : null}
              </div>

              {models.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <Select
                    value={selectedModel}
                    onValueChange={(next) => {
                      if (typeof next === "string") setSelectedModel(next)
                    }}
                  >
                    <SelectTrigger
                      aria-label="选择模型"
                      className="w-full min-w-0"
                    >
                      <SelectValue>
                        {modelLabel(selectedModel, models)}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {models.map((model) => (
                        <SelectItem
                          key={modelKey(model.provider, model.id)}
                          value={modelKey(model.provider, model.id)}
                        >
                          {`${model.provider} / ${model.id}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    loading={busyFor("setModel")}
                    loadingLabel="切换中…"
                    disabled={
                      !process.alive ||
                      actionBusy ||
                      parseModelKey(selectedModel) === null
                    }
                    onClick={applyModel}
                  >
                    切换模型
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">没有可用模型</p>
              )}

              {levels.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <Select
                    value={selectedLevel}
                    onValueChange={(next) => {
                      if (typeof next === "string") setSelectedLevel(next)
                    }}
                  >
                    <SelectTrigger
                      aria-label="选择思考档位"
                      className="w-full min-w-0"
                    >
                      <SelectValue>
                        {selectedLevel || "选择思考档位"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {levels.map((level) => (
                        <SelectItem key={level} value={level}>
                          {level}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    loading={busyFor("setThinkingLevel")}
                    loadingLabel="应用中…"
                    disabled={
                      !process.alive || actionBusy || selectedLevel === ""
                    }
                    onClick={applyThinkingLevel}
                  >
                    应用档位
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  没有可用思考档位
                </p>
              )}
            </div>
          ) : modelsLoaded ? (
            <p className="text-xs text-muted-foreground">未读取到会话状态</p>
          ) : null}
        </div>
      </section>

      {compactConfirmOpen ? (
        <ConfirmActionDialog
          open
          onOpenChange={(open) => {
            if (!open && !compactPending) setCompactConfirmOpen(false)
          }}
          title="压缩会话上下文？"
          description={
            <>
              将把进程 <span className="font-mono">{process.id}</span>{" "}
              当前会话的较早消息压缩为摘要以释放上下文窗口；后续请求使用摘要与保留的最近消息，
              原始会话文件仍保留。
            </>
          }
          confirmLabel="压缩上下文"
          busyLabel="正在压缩…"
          busy={compactPending}
          destructive
          onConfirm={compactSession}
        />
      ) : null}
    </>
  )
}

const CommandList = (props: { commands: readonly CommandItem[] }) => {
  if (props.commands.length === 0) {
    return <p className="text-xs text-muted-foreground">该会话没有可用命令</p>
  }
  return (
    <ul className="flex flex-col gap-1.5 rounded-md border p-2.5 text-xs">
      {props.commands.map((command) => (
        <li
          key={`${command.source}:${command.name}`}
          className="flex flex-col gap-0.5"
        >
          <span className="font-mono">
            /{command.name}
            <span className="ml-1.5 text-[0.6875rem] text-muted-foreground">
              {command.source}
            </span>
          </span>
          {command.description !== "" ? (
            <span className="text-muted-foreground">{command.description}</span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
