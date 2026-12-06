/**
 * MCP Servers 页面纯函数状态机（SSOT）。
 *
 * 核心规则：
 * - 互斥弹窗：overlay.kind 同一时刻只有一个激活值。
 * - URL 选择守卫：切换服务器回到 tools 分区；服务器被删除或重载消失时自动清空选中态，不留悬空 ID。
 * - 连接互斥与停用保护：enabled 为 false 的服务器禁止发起连接；connecting 或动作中禁用编辑与删除。
 * - 危险工具二次确认：destructive === true 必须先进入 destructiveToolConfirm 明确确认后才发起调用。
 * - 防重复执行与结果未知：busyToolCall 在途时拒绝并发工具调用；timeout-unknown 如实留存记录不自动重试。
 * - 无意义事件原样返回上一状态引用（nextState === prevState）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  type McpServer,
  type McpServerInput,
  parseMcpJsonImport,
  sanitizeMcpServerInput,
} from "./protocol"
import { MCP_LIMITS } from "./storage"
import type {
  McpOverlay,
  McpServerFormDraft,
  McpServersEvent,
  McpServersState,
} from "./types"

const emptyServerForm = (): McpServerFormDraft => ({
  name: "",
  description: "",
  transport: "stdio",
  command: "",
  argsText: "",
  cwd: "",
  env: [],
  url: "",
  headers: [],
  enabled: true,
  tagsText: "",
  timeoutText: "",
})

const formFromServer = (server: McpServer): McpServerFormDraft => ({
  name: server.config.name,
  description: server.config.description,
  transport: server.config.transport,
  command: server.config.command,
  argsText: server.config.args.join("\n"),
  cwd: server.config.cwd ?? "",
  env: server.config.env,
  url: server.config.url,
  headers: server.config.headers,
  enabled: server.config.enabled,
  tagsText: server.config.tags.join("、"),
  timeoutText:
    server.config.timeoutSeconds === null
      ? ""
      : String(server.config.timeoutSeconds),
})

export const serverFormToInput = (
  form: McpServerFormDraft
): McpServerInput => ({
  name: form.name.trim(),
  description: form.description.trim(),
  transport: form.transport,
  command: form.transport === "stdio" ? form.command.trim() : "",
  args:
    form.transport === "stdio"
      ? form.argsText
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "")
      : [],
  cwd:
    form.transport === "stdio" && form.cwd.trim() !== ""
      ? form.cwd.trim()
      : null,
  env: form.transport === "stdio" ? form.env : [],
  url: form.transport === "http" ? form.url.trim() : "",
  headers: form.transport === "http" ? form.headers : [],
  enabled: form.enabled,
  tags: form.tagsText
    .split(/[、,，]/)
    .map((tag) => tag.trim())
    .filter((tag) => tag !== ""),
  timeoutSeconds:
    form.timeoutText.trim() === "" ? null : Number(form.timeoutText.trim()),
})

const validateServerFormDraft = (
  form: McpServerFormDraft
): Readonly<Record<string, string>> => {
  const errors: Record<string, string> = {}
  if (form.name.trim() === "") errors.name = "请填写名称"
  if (form.transport === "stdio" && form.command.trim() === "") {
    errors.command = "请填写启动命令"
  }
  if (form.transport === "http") {
    const url = form.url.trim()
    if (url === "") errors.url = "请填写服务地址"
    else if (!/^https?:\/\//.test(url)) {
      errors.url = "地址需要以 http:// 或 https:// 开头"
    }
  }
  const timeout = form.timeoutText.trim()
  if (timeout !== "") {
    const seconds = Number(timeout)
    if (
      !Number.isInteger(seconds) ||
      seconds < MCP_LIMITS.minTimeoutSeconds ||
      seconds > MCP_LIMITS.maxTimeoutSeconds
    ) {
      errors.timeout = "超时需要填 1–3600 的整数秒"
    }
  }
  return errors
}

export const toolKey = (serverId: string, toolName: string): string =>
  `${serverId}:${toolName}`

export const isServerBusy = (
  state: McpServersState,
  serverId: string
): boolean => {
  if (state.busyServerIds.includes(serverId)) return true
  const found = state.servers.find((item) => item.config.id === serverId)
  return found?.status.state === "connecting"
}

const upsertServer = (
  servers: readonly McpServer[],
  nextServer: McpServer
): readonly McpServer[] => {
  const exists = servers.some((item) => item.config.id === nextServer.config.id)
  const next = exists
    ? servers.map((item) =>
        item.config.id === nextServer.config.id ? nextServer : item
      )
    : [...servers, nextServer]
  return [...next].sort((a, b) => a.config.name.localeCompare(b.config.name))
}

const patchServerState = (
  servers: readonly McpServer[],
  serverId: string,
  nextState: McpServer["status"]["state"]
): readonly McpServer[] =>
  servers.map((item) =>
    item.config.id === serverId
      ? {
          ...item,
          status: { ...item.status, state: nextState, lastError: null },
        }
      : item
  )

const overlayCloseBlocked = (overlay: McpOverlay): boolean => {
  switch (overlay.kind) {
    case "serverForm":
      return overlay.submitting
    case "deleteServer":
      return overlay.deleting
    case "destructiveToolConfirm":
      return overlay.submitting
    case "none":
      return false
  }
}

export const createInitialMcpServersState = (
  initial?: Partial<McpServersState>
): McpServersState => ({
  loadStatus: "idle",
  loadError: null,
  servers: [],
  readAt: null,
  selectedServerId: null,
  activeTab: "tools",
  serverKeyword: "",
  toolKeyword: "",
  busyServerIds: [],
  busyToolCall: null,
  busyResourceUri: null,
  busyPromptName: null,
  toolLastResults: {},
  toolFailures: {},
  callsStatus: "idle",
  callsError: null,
  calls: [],
  expandedCallId: null,
  logsStatus: "idle",
  logsError: null,
  logs: null,
  overlay: { kind: "none" },
  ...initial,
})

export const transitionMcpServers = createStateTable<
  McpServersState,
  McpServersEvent,
  McpOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      OPEN_CREATE_SERVER: (state) => ({
        ...state,
        overlay: {
          kind: "serverForm",
          mode: "create",
          editingId: null,
          form: emptyServerForm(),
          fieldErrors: {},
          jsonImportText: "",
          jsonParseError: null,
          jsonParseNotes: [],
          submitting: false,
          submitError: null,
        },
      }),
      OPEN_EDIT_SERVER: (state, event) => {
        if (isServerBusy(state, event.serverId)) return state
        const target = state.servers.find(
          (item) => item.config.id === event.serverId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "serverForm",
            mode: "edit",
            editingId: target.config.id,
            form: formFromServer(target),
            fieldErrors: {},
            jsonImportText: "",
            jsonParseError: null,
            jsonParseNotes: [],
            submitting: false,
            submitError: null,
          },
        }
      },
      OPEN_DELETE_SERVER: (state, event) => {
        if (isServerBusy(state, event.serverId)) return state
        const target = state.servers.find(
          (item) => item.config.id === event.serverId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "deleteServer",
            serverId: target.config.id,
            serverName: target.config.name,
            deleting: false,
            error: null,
          },
        }
      },
      REQUEST_TOOL_CALL: (state, event) => {
        if (state.busyToolCall !== null) return state
        const server = state.servers.find(
          (item) => item.config.id === event.serverId
        )
        if (server?.status.state !== "connected") return state
        const tool = server.capabilities?.tools.find(
          (item) => item.name === event.toolName
        )
        if (!tool) return state

        const key = toolKey(event.serverId, event.toolName)
        const nextFailures = { ...state.toolFailures }
        delete nextFailures[key]

        if (tool.annotations.destructive) {
          return {
            ...state,
            toolFailures: nextFailures,
            overlay: {
              kind: "destructiveToolConfirm",
              serverId: server.config.id,
              serverName: server.config.name,
              toolName: tool.name,
              args: event.args,
              submitting: false,
            },
          }
        }
        return {
          ...state,
          busyToolCall: { serverId: server.config.id, toolName: tool.name },
          toolFailures: nextFailures,
        }
      },
    },
    serverForm: {
      UPDATE_SERVER_FORM: (state, event) => {
        if (state.overlay.kind !== "serverForm" || state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            form: { ...state.overlay.form, ...event.patch },
            fieldErrors: {},
            submitError: null,
          },
        }
      },
      SET_JSON_IMPORT_TEXT: (state, event) => {
        if (
          state.overlay.kind !== "serverForm" ||
          state.overlay.mode !== "create" ||
          state.overlay.submitting
        ) {
          return state
        }
        if (state.overlay.jsonImportText === event.text) return state
        return {
          ...state,
          overlay: { ...state.overlay, jsonImportText: event.text },
        }
      },
      APPLY_JSON_IMPORT: (state) => {
        if (
          state.overlay.kind !== "serverForm" ||
          state.overlay.mode !== "create" ||
          state.overlay.submitting
        ) {
          return state
        }
        const parsed = parseMcpJsonImport(state.overlay.jsonImportText)
        if (!parsed.ok) {
          return {
            ...state,
            overlay: {
              ...state.overlay,
              jsonParseError: parsed.message,
              jsonParseNotes: [],
            },
          }
        }
        const input = parsed.input
        return {
          ...state,
          overlay: {
            ...state.overlay,
            jsonParseError: null,
            jsonParseNotes: parsed.notes,
            fieldErrors: {},
            form: {
              ...state.overlay.form,
              name: input.name,
              description: input.description,
              transport: input.transport,
              command: input.command,
              argsText: input.args.join("\n"),
              cwd: input.cwd ?? "",
              env: input.env,
              url: input.url,
              headers: input.headers,
              enabled: input.enabled,
              timeoutText:
                input.timeoutSeconds === null
                  ? ""
                  : String(input.timeoutSeconds),
            },
          },
        }
      },
      SUBMIT_SERVER_FORM: (state) => {
        if (state.overlay.kind !== "serverForm" || state.overlay.submitting) {
          return state
        }
        const fieldErrors = validateServerFormDraft(state.overlay.form)
        if (Object.keys(fieldErrors).length > 0) {
          return {
            ...state,
            overlay: { ...state.overlay, fieldErrors },
          }
        }
        const sanitized = sanitizeMcpServerInput(
          serverFormToInput(state.overlay.form)
        )
        if (!sanitized.ok) {
          return {
            ...state,
            overlay: {
              ...state.overlay,
              submitError: sanitized.message,
            },
          }
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            fieldErrors: {},
            submitError: null,
            submitting: true,
          },
        }
      },
      SUBMIT_SERVER_FORM_OK: (state, event) => {
        if (state.overlay.kind !== "serverForm") return state
        const wasCreate = state.overlay.mode === "create"
        return {
          ...state,
          servers: upsertServer(state.servers, event.server),
          selectedServerId: wasCreate
            ? event.server.config.id
            : state.selectedServerId,
          activeTab: wasCreate ? "tools" : state.activeTab,
          overlay: { kind: "none" },
        }
      },
      SUBMIT_SERVER_FORM_ERR: (state, event) => {
        if (state.overlay.kind !== "serverForm") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            submitting: false,
            submitError: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
    deleteServer: {
      CONFIRM_DELETE_SERVER: (state) => {
        if (state.overlay.kind !== "deleteServer" || state.overlay.deleting) {
          return state
        }
        if (isServerBusy(state, state.overlay.serverId)) return state
        return {
          ...state,
          overlay: { ...state.overlay, deleting: true, error: null },
        }
      },
      DELETE_SERVER_OK: (state, event) => {
        if (state.overlay.kind !== "deleteServer") return state
        const remaining = state.servers.filter(
          (item) => item.config.id !== event.serverId
        )
        return {
          ...state,
          servers: remaining,
          calls: state.calls.filter((call) => call.serverId !== event.serverId),
          selectedServerId:
            state.selectedServerId === event.serverId
              ? null
              : state.selectedServerId,
          overlay: { kind: "none" },
        }
      },
      DELETE_SERVER_ERR: (state, event) => {
        if (state.overlay.kind !== "deleteServer") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            deleting: false,
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
    destructiveToolConfirm: {
      CONFIRM_DESTRUCTIVE_TOOL_CALL: (state) => {
        const overlay = state.overlay
        if (
          overlay.kind !== "destructiveToolConfirm" ||
          overlay.submitting ||
          state.busyToolCall !== null
        ) {
          return state
        }
        const server = state.servers.find(
          (item) => item.config.id === overlay.serverId
        )
        if (server?.status.state !== "connected") return state
        return {
          ...state,
          busyToolCall: {
            serverId: overlay.serverId,
            toolName: overlay.toolName,
          },
          overlay: { ...overlay, submitting: true },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
  },
  onAny: {
    FETCH_SERVERS_START: (state) => {
      if (state.loadStatus === "loading") return state
      return { ...state, loadStatus: "loading", loadError: null }
    },
    FETCH_SERVERS_OK: (state, event) => {
      const stillExists =
        state.selectedServerId !== null &&
        event.servers.some((item) => item.config.id === state.selectedServerId)
      return {
        ...state,
        loadStatus: "ready",
        loadError: null,
        servers: event.servers,
        readAt: event.readAt,
        selectedServerId: stillExists ? state.selectedServerId : null,
      }
    },
    FETCH_SERVERS_ERR: (state, event) => ({
      ...state,
      loadStatus: "error",
      loadError: event.message,
    }),
    SET_SERVER_KEYWORD: (state, event) => {
      if (state.serverKeyword === event.keyword) return state
      return { ...state, serverKeyword: event.keyword }
    },
    SET_TOOL_KEYWORD: (state, event) => {
      if (state.toolKeyword === event.keyword) return state
      return { ...state, toolKeyword: event.keyword }
    },
    SELECT_SERVER: (state, event) => {
      if (event.serverId === null) {
        if (state.selectedServerId === null) return state
        return {
          ...state,
          selectedServerId: null,
          activeTab: "tools",
          toolKeyword: "",
          logs: null,
        }
      }
      if (!state.servers.some((item) => item.config.id === event.serverId)) {
        return state
      }
      if (state.selectedServerId === event.serverId) return state
      return {
        ...state,
        selectedServerId: event.serverId,
        activeTab: "tools",
        toolKeyword: "",
        logs: null,
      }
    },
    SELECT_TAB: (state, event) => {
      if (state.activeTab === event.tab) return state
      return { ...state, activeTab: event.tab }
    },
    REQUEST_CONNECT: (state, event) => {
      const server = state.servers.find(
        (item) => item.config.id === event.serverId
      )
      if (!server?.config.enabled) return state
      if (isServerBusy(state, event.serverId)) return state
      if (server.status.state === "connected") return state
      return {
        ...state,
        busyServerIds: [...state.busyServerIds, event.serverId],
        servers: patchServerState(state.servers, event.serverId, "connecting"),
      }
    },
    CONNECT_OK: (state, event) => ({
      ...state,
      busyServerIds: state.busyServerIds.filter(
        (id) => id !== event.server.config.id
      ),
      servers: upsertServer(state.servers, event.server),
    }),
    CONNECT_ERR: (state, event) => {
      if (!state.busyServerIds.includes(event.serverId)) return state
      return {
        ...state,
        busyServerIds: state.busyServerIds.filter(
          (id) => id !== event.serverId
        ),
        servers: state.servers.map((item) =>
          item.config.id === event.serverId
            ? {
                ...item,
                status: {
                  ...item.status,
                  state: "failed",
                  lastError: event.message,
                },
              }
            : item
        ),
      }
    },
    REQUEST_DISCONNECT: (state, event) => {
      const server = state.servers.find(
        (item) => item.config.id === event.serverId
      )
      if (!server || isServerBusy(state, event.serverId)) return state
      if (server.status.state !== "connected") return state
      return {
        ...state,
        busyServerIds: [...state.busyServerIds, event.serverId],
        servers: patchServerState(
          state.servers,
          event.serverId,
          "disconnected"
        ),
      }
    },
    DISCONNECT_OK: (state, event) => ({
      ...state,
      busyServerIds: state.busyServerIds.filter(
        (id) => id !== event.server.config.id
      ),
      servers: upsertServer(state.servers, event.server),
    }),
    DISCONNECT_ERR: (state, event) => {
      if (!state.busyServerIds.includes(event.serverId)) return state
      return {
        ...state,
        busyServerIds: state.busyServerIds.filter(
          (id) => id !== event.serverId
        ),
      }
    },
    TOOL_CALL_OK: (state, event) => {
      const key = toolKey(event.record.serverId, event.record.name)
      const nextFailures = { ...state.toolFailures }
      delete nextFailures[key]
      return {
        ...state,
        busyToolCall: null,
        toolLastResults: { ...state.toolLastResults, [key]: event.record },
        toolFailures: nextFailures,
        calls: [
          event.record,
          ...state.calls.filter((item) => item.id !== event.record.id),
        ],
        overlay:
          state.overlay.kind === "destructiveToolConfirm"
            ? { kind: "none" }
            : state.overlay,
      }
    },
    TOOL_CALL_ERR: (state, event) => {
      const key = toolKey(event.serverId, event.toolName)
      return {
        ...state,
        busyToolCall: null,
        toolFailures: { ...state.toolFailures, [key]: event.message },
        overlay:
          state.overlay.kind === "destructiveToolConfirm"
            ? { kind: "none" }
            : state.overlay,
      }
    },
    CLEAR_TOOL_RESULT: (state, event) => {
      const key = toolKey(event.serverId, event.toolName)
      if (!(key in state.toolLastResults)) return state
      const next = { ...state.toolLastResults }
      delete next[key]
      return { ...state, toolLastResults: next }
    },
    REQUEST_RESOURCE_READ: (state, event) => {
      if (state.busyResourceUri !== null) return state
      const server = state.servers.find(
        (item) => item.config.id === event.serverId
      )
      if (server?.status.state !== "connected") return state
      return { ...state, busyResourceUri: event.uri }
    },
    RESOURCE_READ_OK: (state, event) => ({
      ...state,
      busyResourceUri: null,
      calls: [
        event.record,
        ...state.calls.filter((item) => item.id !== event.record.id),
      ],
    }),
    RESOURCE_READ_ERR: (state) => {
      if (state.busyResourceUri === null) return state
      return { ...state, busyResourceUri: null }
    },
    REQUEST_PROMPT_GET: (state, event) => {
      if (state.busyPromptName !== null) return state
      const server = state.servers.find(
        (item) => item.config.id === event.serverId
      )
      if (server?.status.state !== "connected") return state
      return { ...state, busyPromptName: event.name }
    },
    PROMPT_GET_OK: (state, event) => ({
      ...state,
      busyPromptName: null,
      calls: [
        event.record,
        ...state.calls.filter((item) => item.id !== event.record.id),
      ],
    }),
    PROMPT_GET_ERR: (state) => {
      if (state.busyPromptName === null) return state
      return { ...state, busyPromptName: null }
    },
    FETCH_CALLS_START: (state) => {
      if (state.callsStatus === "loading") return state
      return { ...state, callsStatus: "loading", callsError: null }
    },
    FETCH_CALLS_OK: (state, event) => ({
      ...state,
      callsStatus: "ready",
      callsError: null,
      calls: event.calls,
    }),
    FETCH_CALLS_ERR: (state, event) => ({
      ...state,
      callsStatus: "error",
      callsError: event.message,
    }),
    TOGGLE_EXPAND_CALL: (state, event) => {
      const next = state.expandedCallId === event.callId ? null : event.callId
      if (next === state.expandedCallId) return state
      return { ...state, expandedCallId: next }
    },
    FETCH_LOGS_START: (state) => {
      if (state.logsStatus === "loading") return state
      return { ...state, logsStatus: "loading", logsError: null }
    },
    FETCH_LOGS_OK: (state, event) => ({
      ...state,
      logsStatus: "ready",
      logsError: null,
      logs: { lines: event.lines, truncated: event.truncated },
    }),
    FETCH_LOGS_ERR: (state, event) => ({
      ...state,
      logsStatus: "error",
      logsError: event.message,
    }),
  },
})

export const createMcpServersStore = (
  initial?: Partial<McpServersState>
): StateStore<McpServersState, McpServersEvent> =>
  createStore(createInitialMcpServersState(initial), transitionMcpServers)
