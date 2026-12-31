import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { createAssistantModelRuntime } from "@server/ai-assistant/model-runtime"
import { buildPersonaSystemPrompt } from "@server/ai-personas/prompt"
import { getAiPersona } from "@server/ai-personas/store"
import { logduck } from "@server/common/logduck/client"
import { currentTraceId } from "@server/common/logduck/trace"
import { PublicOperationError } from "@server/common/public-error"
import { dockerCli } from "@server/docker/cli"
import { recognizeImageBuffer } from "@server/ocr/service"
import type {
  ActionResponse,
  DockerContainer,
  LinuxQqActionBody,
  LinuxQqAiSuggestBody,
  LinuxQqAiSuggestResponse,
  LinuxQqClipboardBody,
  LinuxQqContactsResponse,
  LinuxQqCreateBody,
  LinuxQqHistoryQuery,
  LinuxQqHistoryResponse,
  LinuxQqHistorySyncBody,
  LinuxQqHistorySyncResponse,
  LinuxQqInputBody,
  LinuxQqInstance,
  LinuxQqInstancesResponse,
  LinuxQqLogsResponse,
  LinuxQqMetaUpdateBody,
  LinuxQqOcrResponse,
  LinuxQqOpenChatBody,
  LinuxQqOpenChatResponse,
  LinuxQqSearchBody,
  LinuxQqSearchResponse,
  LinuxQqSendBody,
  LinuxQqSendResponse,
  LinuxQqSessionsResponse,
  LinuxQqShortcutKey,
  LinuxQqStage,
} from "@shared/api-contract"
import {
  isLinuxQqContainer,
  LINUX_QQ_CONTAINER_LABEL_KEY,
  LINUX_QQ_CONTAINER_LABEL_VALUE,
  LINUX_QQ_DEFAULT_IMAGE,
} from "@shared/api-contract"
import {
  ATSPI_PYTHON_SCRIPT,
  type AtspiContactsPayload,
  type AtspiHistoryRawPayload,
  type AtspiOpenPayload,
  type AtspiSearchPayload,
  type AtspiSendPayload,
  type AtspiSessionsPayload,
  dedupeMessagesByMsgId,
  indexMessagesOldestFirst,
  normalizeLiveMessages,
  normalizeModalMessages,
} from "./atspi"
import { cropPngRect, pngToDataUrl } from "./png-crop"
import {
  getLinuxQqStore,
  type LinuxQqMetaRecord,
  type LinuxQqStore,
} from "./store"

const execFileAsync = promisify(execFile)

const LABEL_FILTER = `${LINUX_QQ_CONTAINER_LABEL_KEY}=${LINUX_QQ_CONTAINER_LABEL_VALUE}`
const BASE_VNC_PORT = 5911
const COMMAND_TIMEOUT_MS = 20_000
const SCREEN_TIMEOUT_MS = 15_000
const ATSPI_TIMEOUT_MS = 25_000
const ATSPI_SYNC_TIMEOUT_MS = 180_000
const ANOMALY_SCREEN_TIMEOUT_MS = 3_000
const ANOMALY_REPORT_COOLDOWN_MS = 30_000
const PEER_QQ_PEEK_COOLDOWN_MS = 60_000
const AI_TIMEOUT_MS = 60_000
const AVATAR_TTL_MS = 10 * 60 * 1000
const ATSPI_DBUS_ADDR = "unix:path=/home/qq/.run/bus"

const LOG_BUDGET_MS = {
  sessions: 5_000,
  contacts: 8_000,
  search: 6_000,
  open: 6_000,
  send: 8_000,
  historyIncremental: 15_000,
  historyBackfill: 120_000,
} as const

/** 按「实例名:事件」节流异常截图上报，避免轮询故障实例时刷爆 LogDuck。 */
const lastAnomalyReportAt = new Map<string, number>()

/** 按「实例名:会话名」节流名片弹窗读取，避免无法识别的会话反复点击弹窗。 */
const lastPeerQqPeekAt = new Map<string, number>()

const describeErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const captureAnomalyScreenPng = async (
  name: string
): Promise<Buffer | null> => {
  try {
    const png = await dockerExecBuffer(
      [
        "exec",
        name,
        "env",
        "DISPLAY=:1",
        "sh",
        "-c",
        "scrot -z -q 80 -o /tmp/hd-anomaly.png && cat /tmp/hd-anomaly.png; rm -f /tmp/hd-anomaly.png",
      ],
      ANOMALY_SCREEN_TIMEOUT_MS
    )
    return png.length >= 32 ? png : null
  } catch {
    return null
  }
}

/**
 * 画面不符合预期或 AT-SPI 报错时，在持有实例锁期间立即抓拍当前屏幕，
 * 再异步随日志上传到 LogDuck（带节流，失败绝不遮蔽原始业务错误）。
 */
const reportLinuxQqAnomaly = async (input: {
  name: string
  event: string
  level: "warn" | "error"
  traceId?: string
  durationMs?: number
  stack?: string
  extra: Record<string, unknown>
  captureScreenshot?: boolean
}): Promise<void> => {
  if (!logduck.isEnabled()) return
  const key = `${input.name}:${input.event}`
  const now = Date.now()
  const prev = lastAnomalyReportAt.get(key) ?? 0
  const shouldCapture =
    input.captureScreenshot !== false &&
    now - prev >= ANOMALY_REPORT_COOLDOWN_MS
  let png: Buffer | null = null
  if (shouldCapture) {
    lastAnomalyReportAt.set(key, now)
    png = await captureAnomalyScreenPng(input.name)
  }
  const safeName = input.name.replaceAll(/[^a-zA-Z0-9._-]/g, "_")
  const images = png
    ? [
        {
          buffer: png,
          filename: `${input.event}-${safeName}.png`,
          mimeType: "image/png",
        },
      ]
    : []
  logduck.emitWithImages(input.level, input.event, images, {
    tag: "linux-qq",
    ...(input.traceId ? { traceId: input.traceId } : {}),
    ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
    ...(input.stack ? { stack: input.stack } : {}),
    extra: {
      instance: input.name,
      screenshot_captured: png !== null,
      screenshot_throttled: input.captureScreenshot !== false && !shouldCapture,
      ...input.extra,
    },
  })
}

const logLinuxQqOp = (input: {
  message: string
  traceId?: string
  durationMs: number
  budgetMs: number
  extra: Record<string, unknown>
}): void => {
  const exceeded = input.durationMs > input.budgetMs
  logduck[exceeded ? "warn" : "info"](input.message, {
    tag: "linux-qq",
    ...(input.traceId ? { traceId: input.traceId } : {}),
    durationMs: input.durationMs,
    extra: {
      ...input.extra,
      budget_ms: input.budgetMs,
      slow: exceeded,
    },
  })
}

/**
 * 按容器实例名串行化所有会抢焦点/剪贴板/滚动条的 UI 操作。
 */
const instanceLocks = new Map<string, Promise<unknown>>()

const runExclusive = <T>(name: string, fn: () => Promise<T>): Promise<T> => {
  const prev = instanceLocks.get(name) ?? Promise.resolve()
  const next = prev.catch(() => undefined).then(fn)
  // 队列尾链必须吞掉拒绝，否则单个业务 409 会变成 unhandledRejection 崩溃整个进程
  const settled = next.then(
    () => undefined,
    () => undefined
  )
  instanceLocks.set(name, settled)
  void settled.then(() => {
    if (instanceLocks.get(name) === settled) {
      instanceLocks.delete(name)
    }
  })
  return next
}

const DOCKER_BIN_CANDIDATES = [
  "docker",
  "/usr/bin/docker",
  "/usr/local/bin/docker",
  "/opt/homebrew/bin/docker",
  path.join(os.homedir(), ".docker", "bin", "docker"),
]

const resolveDockerBin = (): string => {
  for (const candidate of DOCKER_BIN_CANDIDATES) {
    if (candidate === "docker") return candidate
    if (existsSync(candidate)) return candidate
  }
  return "docker"
}

const dockerExec = async (
  args: string[],
  timeout = COMMAND_TIMEOUT_MS
): Promise<{ stdout: string; stderr: string }> => {
  const bin = resolveDockerBin()
  try {
    return await execFileAsync(bin, args, {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8",
    })
  } catch (error) {
    const err = error as NodeJS.ErrnoException & {
      stdout?: string
      stderr?: string
    }
    if (err.code === "ENOENT") {
      throw new PublicOperationError(409, "未找到 docker 命令，请先安装 Docker")
    }
    const detail = (err.stderr || err.stdout || err.message || "").trim()
    throw new PublicOperationError(409, detail || "Docker 命令执行失败")
  }
}

const dockerExecBuffer = async (
  args: string[],
  timeout = SCREEN_TIMEOUT_MS
): Promise<Buffer> => {
  const bin = resolveDockerBin()
  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      encoding: "buffer",
    })
    return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout)
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: Buffer | string }
    const stderrText = Buffer.isBuffer(err.stderr)
      ? err.stderr.toString("utf8")
      : err.stderr || ""
    const detail = (stderrText || err.message || "").trim()
    throw new PublicOperationError(500, detail || "读取容器截图失败")
  }
}

const dockerExecWithStdin = (
  args: string[],
  input: Buffer,
  timeout = COMMAND_TIMEOUT_MS
): Promise<void> =>
  new Promise((resolve, reject) => {
    const bin = resolveDockerBin()
    const child = spawn(bin, args, { stdio: ["pipe", "ignore", "pipe"] })
    const stderrChunks: Buffer[] = []
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill("SIGKILL")
      reject(new PublicOperationError(409, "写入容器剪贴板超时"))
    }, timeout)
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk))
    child.on("error", (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new PublicOperationError(409, `剪贴板操作失败：${err.message}`))
    })
    child.on("close", (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code === 0) {
        resolve()
        return
      }
      const detail = Buffer.concat(stderrChunks).toString("utf8").trim()
      reject(new PublicOperationError(409, detail || `xclip 退出码 ${code}`))
    })
    child.stdin.on("error", () => {
      // 子进程提前退出时忽略 EPIPE，交由 close 回调统一报错
    })
    child.stdin.end(input)
  })

type RawInspect = {
  Name?: string
  State?: { Status?: string; Running?: boolean }
  Config?: {
    Image?: string
    Hostname?: string
    Env?: string[]
    Labels?: Record<string, string>
  }
  HostConfig?: {
    Memory?: number
    RestartPolicy?: { Name?: string }
    PortBindings?: Record<
      string,
      Array<{ HostIp?: string; HostPort?: string }> | null
    >
  }
  NetworkSettings?: {
    Ports?: Record<string, Array<{ HostIp?: string; HostPort?: string }> | null>
  }
  Mounts?: Array<{ Source?: string; Destination?: string }>
}

const formatMemoryBytes = (bytes: number | undefined): string | null => {
  if (!bytes || bytes <= 0) return null
  const mb = Math.round(bytes / (1024 * 1024))
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GiB` : `${mb} MiB`
}

const envValueOf = (
  envList: string[] | undefined,
  key: string
): string | null => {
  if (!envList) return null
  const prefix = `${key}=`
  for (const entry of envList) {
    if (entry.startsWith(prefix)) {
      const value = entry.slice(prefix.length).trim()
      return value || null
    }
  }
  return null
}

const extractVncPort = (item: RawInspect): number | null => {
  const active = item.NetworkSettings?.Ports?.["5900/tcp"]
  const bound = item.HostConfig?.PortBindings?.["5900/tcp"]
  const entry = active?.[0] ?? bound?.[0]
  if (!entry?.HostPort) return null
  const hostIp = (entry.HostIp ?? "").trim()
  if (hostIp && hostIp !== "127.0.0.1" && hostIp !== "::1") return null
  const port = Number.parseInt(entry.HostPort, 10)
  return Number.isInteger(port) && port > 0 ? port : null
}

const readMachineIdFromMounts = (
  mounts: RawInspect["Mounts"]
): string | null => {
  const mount = mounts?.find((m) => m.Destination === "/etc/machine-id")
  if (!mount?.Source || !existsSync(mount.Source)) return null
  try {
    return readFileSync(mount.Source, "utf8").trim() || null
  } catch {
    return null
  }
}

const buildInstance = (
  inspect: RawInspect,
  stats: Pick<DockerContainer, "cpuPercent" | "memoryUsage"> | undefined,
  meta: LinuxQqMetaRecord
): LinuxQqInstance => {
  const name = (inspect.Name ?? "").replace(/^\//, "")
  const qqMount = inspect.Mounts?.find(
    (m) => m.Destination === "/home/qq/.config/QQ"
  )
  const instanceDir = qqMount?.Source ? path.dirname(qqMount.Source) : null
  const state = inspect.State?.Status ?? "unknown"
  const proxyUrl =
    envValueOf(inspect.Config?.Env, "ALL_PROXY") ??
    envValueOf(inspect.Config?.Env, "HTTPS_PROXY") ??
    envValueOf(inspect.Config?.Env, "HTTP_PROXY")
  return {
    name,
    displayName: meta.displayName || null,
    image: inspect.Config?.Image ?? LINUX_QQ_DEFAULT_IMAGE,
    state,
    statusText: inspect.State?.Running ? "运行中" : state,
    cpuPercent: stats?.cpuPercent ?? null,
    memoryUsage: stats?.memoryUsage ?? null,
    vncPort: extractVncPort(inspect),
    hostname: inspect.Config?.Hostname ?? null,
    restartPolicy: inspect.HostConfig?.RestartPolicy?.Name ?? "no",
    geometry: envValueOf(inspect.Config?.Env, "VNC_GEOMETRY") ?? "1024x768",
    memoryLimit: formatMemoryBytes(inspect.HostConfig?.Memory),
    proxyUrl,
    instanceDir,
    machineId: readMachineIdFromMounts(inspect.Mounts),
    aiPersonaId: meta.aiPersonaId,
    aiProviderId: meta.aiProviderId,
    aiModelId: meta.aiModelId,
    aiThinkingLevel: meta.aiThinkingLevel,
    notes: meta.notes,
  }
}

const checkImageReady = async (): Promise<boolean> => {
  try {
    await dockerExec(
      ["image", "inspect", "--format", "{{.Id}}", LINUX_QQ_DEFAULT_IMAGE],
      5_000
    )
    return true
  } catch (error) {
    if (
      error instanceof PublicOperationError &&
      /no such image/i.test(error.message)
    ) {
      return false
    }
    throw error
  }
}

const inspectManagedContainer = async (name: string): Promise<RawInspect> => {
  let stdout = ""
  try {
    const res = await dockerExec(["inspect", name], 8_000)
    stdout = res.stdout
  } catch (error) {
    if (
      error instanceof PublicOperationError &&
      /no such (object|container)/i.test(error.message)
    ) {
      throw new PublicOperationError(404, `未找到 Linux QQ 容器：${name}`)
    }
    throw error
  }
  const parsed = JSON.parse(stdout) as RawInspect[]
  const item = parsed[0]
  if (!item) {
    throw new PublicOperationError(404, `未找到 Linux QQ 容器：${name}`)
  }
  if (
    item.Config?.Labels?.[LINUX_QQ_CONTAINER_LABEL_KEY] !==
    LINUX_QQ_CONTAINER_LABEL_VALUE
  ) {
    throw new PublicOperationError(
      403,
      `容器 ${name} 不是由 HostDeck 管理的纯官方 Linux QQ 容器，已拒绝操作`
    )
  }
  return item
}

const ensureRunning = async (name: string): Promise<RawInspect> => {
  const inspect = await inspectManagedContainer(name)
  if (!inspect.State?.Running) {
    throw new PublicOperationError(409, `容器 ${name} 当前未运行，请先启动`)
  }
  return inspect
}

export const resolveLinuxQqVncPort = async (
  name: string
): Promise<number | null> => {
  const inspect = await inspectManagedContainer(name)
  if (!inspect.State?.Running) return null
  return extractVncPort(inspect)
}

export const listLinuxQqInstances = async (
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqInstancesResponse> => {
  const [imageReady, containers] = await Promise.all([
    checkImageReady(),
    dockerCli.listContainers(),
  ])
  const managed = containers.filter(isLinuxQqContainer)
  if (managed.length === 0) {
    return {
      sampledAt: Date.now(),
      imageName: LINUX_QQ_DEFAULT_IMAGE,
      imageReady,
      instances: [],
    }
  }

  const containerByName = new Map(managed.map((item) => [item.name, item]))
  const inspectRes = await dockerExec(
    ["inspect", ...managed.map((item) => item.id)],
    10_000
  )
  const inspected = JSON.parse(inspectRes.stdout) as RawInspect[]
  const metaMap = store.getAllMeta()

  const instances = inspected
    .filter(
      (item) =>
        item.Config?.Labels?.[LINUX_QQ_CONTAINER_LABEL_KEY] ===
        LINUX_QQ_CONTAINER_LABEL_VALUE
    )
    .map((item) => {
      const name = (item.Name ?? "").replace(/^\//, "")
      return buildInstance(
        item,
        containerByName.get(name),
        metaMap.get(name) ?? store.getMeta(name)
      )
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

  return {
    sampledAt: Date.now(),
    imageName: LINUX_QQ_DEFAULT_IMAGE,
    imageReady,
    instances,
  }
}

const isPortFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = net.createServer()
    server.once("error", () => resolve(false))
    server.once("listening", () => {
      server.close(() => resolve(true))
    })
    server.listen(port, "127.0.0.1")
  })

const parseDockerJsonLineNamesAndPorts = (
  stdout: string
): Array<{ names: string; ports: string }> => {
  const result: Array<{ names: string; ports: string }> = []
  for (const raw of stdout.split("\n")) {
    const line = raw.trim()
    if (!line.startsWith("{")) continue
    try {
      const parsed = JSON.parse(line) as {
        Names?: unknown
        Ports?: unknown
      }
      result.push({
        names: typeof parsed.Names === "string" ? parsed.Names.trim() : "",
        ports: typeof parsed.Ports === "string" ? parsed.Ports.trim() : "",
      })
    } catch {
      // 忽略异常输出行
    }
  }
  return result
}

const collectUsedDockerPorts = async (): Promise<Set<number>> => {
  const used = new Set<number>()
  const res = await dockerExec(["ps", "-a", "--format", "json"], 8_000)
  for (const item of parseDockerJsonLineNamesAndPorts(res.stdout)) {
    const matches = item.ports.matchAll(/:(\d+)->/g)
    for (const m of matches) {
      if (m[1]) used.add(Number.parseInt(m[1], 10))
    }
  }
  return used
}

const pickFreeVncPort = async (): Promise<number> => {
  const used = await collectUsedDockerPorts()
  for (let port = BASE_VNC_PORT; port < BASE_VNC_PORT + 200; port += 1) {
    if (used.has(port)) continue
    if (await isPortFree(port)) return port
  }
  throw new PublicOperationError(409, "未找到可用的本机 VNC 端口（5911-6110）")
}

const pickNextInstanceName = async (): Promise<string> => {
  const res = await dockerExec(["ps", "-a", "--format", "json"], 8_000)
  const existing = new Set(
    parseDockerJsonLineNamesAndPorts(res.stdout)
      .map((item) => item.names)
      .filter(Boolean)
  )
  for (let i = 1; i <= 999; i += 1) {
    const candidate = `linux-qq-${i}`
    if (!existing.has(candidate)) return candidate
  }
  throw new PublicOperationError(409, "无法自动分配 Linux QQ 实例名")
}

export const createLinuxQqInstance = async (
  body: LinuxQqCreateBody,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqInstance> => {
  if (!(await checkImageReady())) {
    throw new PublicOperationError(
      409,
      `未找到镜像 ${LINUX_QQ_DEFAULT_IMAGE}，请先在目标主机构建纯官方 Linux QQ 镜像`
    )
  }

  const name = body.name?.trim() || (await pickNextInstanceName())
  const existsRes = await dockerExec(
    ["ps", "-a", "--filter", `name=^/${name}$`, "--format", "json"],
    8_000
  )
  if (
    parseDockerJsonLineNamesAndPorts(existsRes.stdout).some(
      (item) => item.names === name
    )
  ) {
    throw new PublicOperationError(409, `容器 ${name} 已存在，请更换名称`)
  }

  const vncPort = await pickFreeVncPort()
  const instanceDir = path.join(os.homedir(), "linux-qq", "instances", name)
  const qqDir = path.join(instanceDir, "qq")
  const cacheDir = path.join(instanceDir, "cache")
  const machineIdFile = path.join(instanceDir, "machine-id")
  mkdirSync(qqDir, { recursive: true })
  mkdirSync(cacheDir, { recursive: true })
  if (!existsSync(machineIdFile)) {
    writeFileSync(machineIdFile, `${randomBytes(16).toString("hex")}\n`, {
      encoding: "utf8",
      mode: 0o644,
    })
  }

  const args = [
    body.autoStart ? "run" : "create",
    ...(body.autoStart ? ["--detach"] : []),
    "--name",
    name,
    "--hostname",
    name,
    "--label",
    LABEL_FILTER,
    "--shm-size",
    `${body.shmSizeMb}m`,
    "--memory",
    `${body.memoryLimitMb}m`,
    "--cpus",
    String(body.cpus),
    "--restart",
    body.restartPolicy,
    "--publish",
    `127.0.0.1:${vncPort}:5900`,
    "--env",
    `VNC_GEOMETRY=${body.geometry}`,
    "--env",
    `VNC_DEPTH=${body.depth}`,
    "--env",
    `QQ_MAX_OLD_SPACE_MB=${body.maxOldSpaceMb}`,
    "--volume",
    `${qqDir}:/home/qq/.config/QQ`,
    "--volume",
    `${cacheDir}:/home/qq/.cache`,
    "--volume",
    `${machineIdFile}:/etc/machine-id:ro`,
  ]

  const proxy = body.proxyUrl.trim()
  if (proxy) {
    args.push(
      "--env",
      `HTTP_PROXY=${proxy}`,
      "--env",
      `HTTPS_PROXY=${proxy}`,
      "--env",
      `ALL_PROXY=${proxy}`,
      "--env",
      `http_proxy=${proxy}`,
      "--env",
      `https_proxy=${proxy}`,
      "--env",
      `all_proxy=${proxy}`
    )
  }

  args.push(LINUX_QQ_DEFAULT_IMAGE)
  await dockerExec(args, 30_000)

  if (body.displayName.trim()) {
    store.upsertMeta(name, {
      displayName: body.displayName.trim(),
      aiPersonaId: "",
      aiProviderId: "",
      aiModelId: "",
      aiThinkingLevel: "",
      notes: "",
    })
  }

  const inspect = await inspectManagedContainer(name)
  return buildInstance(inspect, undefined, store.getMeta(name))
}

export const runLinuxQqAction = async (
  name: string,
  body: LinuxQqActionBody,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<ActionResponse> => {
  await inspectManagedContainer(name)
  switch (body.action) {
    case "start":
      await dockerExec(["start", name], 20_000)
      return { message: `已启动 ${name}` }
    case "stop":
      await dockerExec(["stop", name], 20_000)
      return { message: `已停止 ${name}` }
    case "restart":
      await dockerExec(["restart", name], 25_000)
      return { message: `已重启 ${name}` }
    case "remove":
      await dockerExec(["rm", "-f", name], 20_000)
      store.deleteMeta(name)
      return { message: `已删除容器 ${name}（账号数据目录已保留）` }
  }
}

export const updateLinuxQqMeta = async (
  name: string,
  body: LinuxQqMetaUpdateBody,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqInstance> => {
  const inspect = await inspectManagedContainer(name)
  const meta = store.upsertMeta(name, body)
  return buildInstance(inspect, undefined, meta)
}

export const readLinuxQqLogs = async (
  name: string,
  tail: number
): Promise<LinuxQqLogsResponse> => {
  await inspectManagedContainer(name)
  const { stdout, stderr } = await dockerExec(
    ["logs", "--tail", String(tail), name],
    10_000
  )
  return {
    name,
    sampledAt: Date.now(),
    logs: [stdout, stderr].filter(Boolean).join("\n").trim(),
  }
}

export const captureLinuxQqScreenPng = async (
  name: string
): Promise<Buffer> => {
  await ensureRunning(name)
  const png = await dockerExecBuffer([
    "exec",
    name,
    "env",
    "DISPLAY=:1",
    "sh",
    "-c",
    "scrot -z -q 80 -o /tmp/hd-screen.png && cat /tmp/hd-screen.png; rm -f /tmp/hd-screen.png",
  ])
  if (png.length < 32) {
    throw new PublicOperationError(500, "容器截屏为空，请确认 Xtigervnc 已启动")
  }
  return png
}

const classifyStage = (
  texts: string[]
): { stage: LinuxQqStage; stageLabel: string } => {
  const joined = texts.join(" ")
  if (
    /扫码登录|手机\s*QQ|快捷登录|密码登录|注册账号|使用其他账号|二维码已失效|二维码/.test(
      joined
    )
  ) {
    return { stage: "login", stageLabel: "登录页（未登录）" }
  }
  if (/搜索|消息|联系人|文件传输助手|群聊|频道/.test(joined)) {
    return { stage: "main", stageLabel: "主界面（已登录）" }
  }
  return { stage: "unknown", stageLabel: "未识别界面" }
}

export const inspectLinuxQqOcr = async (
  name: string
): Promise<LinuxQqOcrResponse> => {
  const png = await captureLinuxQqScreenPng(name)
  const result = await recognizeImageBuffer(png)
  const { stage, stageLabel } = classifyStage(
    result.items.map((item) => item.text)
  )
  return {
    sampledAt: Date.now(),
    width: result.width,
    height: result.height,
    engine: result.engine,
    durationMs: result.durationMs,
    stage,
    stageLabel,
    items: result.items,
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

const decodeBase64Image = (raw: string): Buffer => {
  const commaIndex = raw.indexOf(",")
  const stripped =
    raw.startsWith("data:") && commaIndex !== -1
      ? raw.slice(commaIndex + 1)
      : raw
  const buf = Buffer.from(stripped, "base64")
  if (buf.length === 0) {
    throw new PublicOperationError(400, "图片 base64 数据无效")
  }
  return buf
}

export const sendLinuxQqClipboard = async (
  name: string,
  body: LinuxQqClipboardBody
): Promise<ActionResponse> =>
  runExclusive(name, async () => {
    await ensureRunning(name)
    if (body.kind === "text") {
      await dockerExecWithStdin(
        [
          "exec",
          "-i",
          name,
          "env",
          "DISPLAY=:1",
          "xclip",
          "-selection",
          "clipboard",
        ],
        Buffer.from(body.text, "utf8")
      )
    } else {
      const imgBuf = decodeBase64Image(body.imageBase64)
      await dockerExecWithStdin(
        [
          "exec",
          "-i",
          name,
          "env",
          "DISPLAY=:1",
          "xclip",
          "-selection",
          "clipboard",
          "-t",
          "image/png",
        ],
        imgBuf
      )
    }

    if (body.mode === "copy") {
      return {
        message:
          body.kind === "text"
            ? "已复制到容器剪贴板"
            : "已复制图片到容器剪贴板",
      }
    }

    await sleep(80)
    await dockerExec(
      [
        "exec",
        name,
        "env",
        "DISPLAY=:1",
        "xdotool",
        "key",
        "--clearmodifiers",
        "ctrl+v",
      ],
      8_000
    )

    if (body.mode === "send") {
      await sleep(120)
      await dockerExec(
        ["exec", name, "env", "DISPLAY=:1", "xdotool", "key", "Return"],
        8_000
      )
      return {
        message: body.kind === "text" ? "已粘贴并发送文本" : "已粘贴并发送图片",
      }
    }
    return {
      message:
        body.kind === "text" ? "已粘贴到当前输入框" : "已粘贴图片到当前输入框",
    }
  })

const KEY_MAP: Record<LinuxQqShortcutKey, string> = {
  search: "ctrl+f",
  paste: "ctrl+v",
  copy: "ctrl+c",
  select_all: "ctrl+a",
  enter: "Return",
  escape: "Escape",
  backspace: "BackSpace",
  tab: "Tab",
  up: "Up",
  down: "Down",
}

export const runLinuxQqInput = async (
  name: string,
  body: LinuxQqInputBody
): Promise<ActionResponse> =>
  runExclusive(name, async () => {
    await ensureRunning(name)
    if (body.action === "click") {
      const args = [
        "exec",
        name,
        "env",
        "DISPLAY=:1",
        "xdotool",
        "mousemove",
        String(body.x),
        String(body.y),
        "click",
        ...(body.double ? ["--repeat", "2"] : []),
        String(body.button),
      ]
      await dockerExec(args, 8_000)
      return { message: `已点击 (${body.x}, ${body.y})` }
    }
    if (body.action === "scroll") {
      const button = body.direction === "up" ? "4" : "5"
      const args = ["exec", name, "env", "DISPLAY=:1", "xdotool"]
      if (body.x !== undefined && body.y !== undefined) {
        args.push("mousemove", String(body.x), String(body.y))
      }
      args.push("click", "--repeat", String(body.steps), button)
      await dockerExec(args, 8_000)
      return {
        message: body.direction === "up" ? "已向上滚动" : "已向下滚动",
      }
    }
    const key = KEY_MAP[body.key]
    await dockerExec(
      [
        "exec",
        name,
        "env",
        "DISPLAY=:1",
        "xdotool",
        "key",
        "--clearmodifiers",
        key,
      ],
      8_000
    )
    return { message: `已发送按键 ${key}` }
  })

const dockerExecAtspi = <T>(
  name: string,
  command:
    | "sessions"
    | "contacts"
    | "search"
    | "open"
    | "send"
    | "history_sync",
  payload: Record<string, unknown>,
  timeout = ATSPI_TIMEOUT_MS
): Promise<T> =>
  new Promise((resolve, reject) => {
    const bin = resolveDockerBin()
    const child = spawn(
      bin,
      [
        "exec",
        "-i",
        name,
        "env",
        "DISPLAY=:1",
        `DBUS_SESSION_BUS_ADDRESS=${ATSPI_DBUS_ADDR}`,
        "python3",
        "-",
        command,
        JSON.stringify(payload),
      ],
      { stdio: ["pipe", "pipe", "pipe"] }
    )
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill("SIGKILL")
      reject(
        new PublicOperationError(409, "AT-SPI 操作超时，请确认 QQ 画面响应正常")
      )
    }, timeout)

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk))
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk))
    child.on("error", (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new PublicOperationError(409, `AT-SPI 执行失败：${err.message}`))
    })
    child.on("close", (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim()
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
      if (code !== 0) {
        reject(
          new PublicOperationError(
            409,
            stderr || stdout || `AT-SPI 退出码 ${code}`
          )
        )
        return
      }
      try {
        resolve(JSON.parse(stdout) as T)
      } catch {
        reject(
          new PublicOperationError(
            500,
            `AT-SPI 返回结果解析失败：${stdout.slice(0, 200)}`
          )
        )
      }
    })
    child.stdin.on("error", () => {
      // 子进程提前退出时忽略 EPIPE，交由 close 统一报错
    })
    child.stdin.end(Buffer.from(ATSPI_PYTHON_SCRIPT, "utf8"))
  })

export const listLinuxQqSessions = async (
  name: string,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqSessionsResponse> => {
  const traceId = currentTraceId()
  return runExclusive(name, async () => {
    const started = performance.now()
    await ensureRunning(name)
    const peerQqs = store.getPeerQqs(name)
    let res: AtspiSessionsPayload
    try {
      res = await dockerExecAtspi<AtspiSessionsPayload>(name, "sessions", {})
    } catch (error) {
      const durationMs = Math.round(performance.now() - started)
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_atspi_error",
        level: "error",
        ...(traceId ? { traceId } : {}),
        durationMs,
        ...(error instanceof Error && error.stack
          ? { stack: error.stack }
          : {}),
        extra: {
          command: "sessions",
          http_status:
            error instanceof PublicOperationError ? error.status : 500,
          error: describeErrorMessage(error),
        },
      })
      throw error
    }

    if (res.selfName) {
      store.setSelfName(name, res.selfName)
    }
    if (res.selfQq) {
      store.setSelfQq(name, res.selfQq)
    }
    let activeChatQq = res.activeChat
      ? (peerQqs.get(res.activeChat) ?? null)
      : null
    if (res.stage === "main" && res.activeChat && !activeChatQq) {
      const peekKey = `${name}:${res.activeChat}`
      const nowMs = Date.now()
      const prevPeek = lastPeerQqPeekAt.get(peekKey) ?? 0
      if (nowMs - prevPeek >= PEER_QQ_PEEK_COOLDOWN_MS) {
        lastPeerQqPeekAt.set(peekKey, nowMs)
        try {
          const peekRes = await dockerExecAtspi<AtspiSessionsPayload>(
            name,
            "sessions",
            { peekActiveChatQq: true }
          )
          if (peekRes.activeChatQq) {
            store.setPeerQq(name, res.activeChat, peekRes.activeChatQq)
            peerQqs.set(res.activeChat, peekRes.activeChatQq)
            activeChatQq = peekRes.activeChatQq
          }
        } catch (error) {
          logduck.warn("linux_qq_peer_qq_peek", {
            tag: "linux-qq",
            ...(traceId ? { traceId } : {}),
            extra: {
              instance: name,
              chat: res.activeChat,
              error: describeErrorMessage(error),
            },
          })
        }
      }
    }
    const avatarMap = store.getAvatars(name)
    const now = Date.now()
    const targets: Array<{
      label: string
      rect: { x: number; y: number; w: number; h: number }
    }> = []
    if (res.selfName && res.selfAvatarRect) {
      const cached = avatarMap.get(res.selfName)
      if (!cached || now - cached.updatedAt > AVATAR_TTL_MS) {
        targets.push({ label: res.selfName, rect: res.selfAvatarRect })
      }
    }
    for (const item of res.sessions) {
      if (!item.avatarRect) continue
      const cached = avatarMap.get(item.name)
      if (!cached || now - cached.updatedAt > AVATAR_TTL_MS) {
        targets.push({ label: item.name, rect: item.avatarRect })
      }
    }

    let avatarsCaptured = 0
    if (targets.length > 0 && res.stage === "main") {
      try {
        // 用无损 PNG（scrot -z -o）一次性裁切当前屏可见的全部头像并缓存入 SQLite
        const png = await dockerExecBuffer([
          "exec",
          name,
          "env",
          "DISPLAY=:1",
          "sh",
          "-c",
          "scrot -z -o /tmp/hd-avatars.png && cat /tmp/hd-avatars.png; rm -f /tmp/hd-avatars.png",
        ])
        const fresh: Array<{ label: string; dataUrl: string }> = []
        for (const target of targets) {
          const cropped = cropPngRect(png, target.rect)
          if (!cropped) continue
          const dataUrl = pngToDataUrl(cropped)
          fresh.push({ label: target.label, dataUrl })
          avatarMap.set(target.label, { dataUrl, updatedAt: now })
        }
        store.upsertAvatars(name, fresh)
        avatarsCaptured = fresh.length
      } catch (error) {
        // 头像抓拍失败不影响会话列表主流程
        logduck.warn("linux_qq_avatars_capture", {
          tag: "linux-qq",
          ...(traceId ? { traceId } : {}),
          extra: {
            instance: name,
            requested: targets.length,
            error: describeErrorMessage(error),
          },
        })
      }
    }

    const durationMs = Math.round(performance.now() - started)
    if (res.stage === "unknown") {
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_screen_unexpected",
        level: "warn",
        ...(traceId ? { traceId } : {}),
        durationMs,
        extra: {
          command: "sessions",
          stage: res.stage,
          session_count: res.sessions.length,
        },
      })
    } else {
      logLinuxQqOp({
        message: "linux_qq_sessions",
        ...(traceId ? { traceId } : {}),
        durationMs,
        budgetMs: LOG_BUDGET_MS.sessions,
        extra: {
          instance: name,
          stage: res.stage,
          active_chat: res.activeChat,
          session_count: res.sessions.length,
          avatars_captured: avatarsCaptured,
          ...(res.timingsMs ? { timings_ms: res.timingsMs } : {}),
        },
      })
    }

    return {
      sampledAt: Date.now(),
      stage: res.stage,
      selfName: res.selfName ?? null,
      selfQq: res.selfQq ?? (store.getMeta(name).selfQq || null),
      selfAvatar: res.selfName
        ? (avatarMap.get(res.selfName)?.dataUrl ?? null)
        : null,
      activeChat: res.activeChat,
      activeChatQq,
      sessions: res.sessions.map((item) => ({
        name: item.name,
        qq: peerQqs.get(item.name) ?? null,
        lastTime: item.lastTime,
        preview: item.preview,
        avatar: avatarMap.get(item.name)?.dataUrl ?? null,
      })),
    }
  })
}

export const listLinuxQqContacts = async (
  name: string,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqContactsResponse> => {
  const traceId = currentTraceId()
  return runExclusive(name, async () => {
    const started = performance.now()
    await ensureRunning(name)
    const friendsShotPath = "/tmp/hd-contacts-friends.png"
    const groupsShotPath = "/tmp/hd-contacts-groups.png"
    let res: AtspiContactsPayload
    try {
      res = await dockerExecAtspi<AtspiContactsPayload>(name, "contacts", {
        friendsShotPath,
        groupsShotPath,
      })
    } catch (error) {
      const durationMs = Math.round(performance.now() - started)
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_atspi_error",
        level: "error",
        ...(traceId ? { traceId } : {}),
        durationMs,
        ...(error instanceof Error && error.stack
          ? { stack: error.stack }
          : {}),
        extra: {
          command: "contacts",
          http_status:
            error instanceof PublicOperationError ? error.status : 500,
          error: describeErrorMessage(error),
        },
      })
      throw error
    }

    const avatarMap = store.getAvatars(name)
    const now = Date.now()
    const fresh: Array<{ label: string; dataUrl: string }> = []

    const harvestAvatars = async (
      shotPath: string,
      saved: boolean | undefined,
      items: Array<{
        name: string
        avatarRect: { x: number; y: number; w: number; h: number } | null
      }>
    ) => {
      if (!saved) return
      const targets = items.filter((item) => {
        if (!item.avatarRect) return false
        const cached = avatarMap.get(item.name)
        return !cached || now - cached.updatedAt > AVATAR_TTL_MS
      })
      if (targets.length === 0) {
        await dockerExecBuffer(["exec", name, "rm", "-f", shotPath]).catch(
          () => undefined
        )
        return
      }
      try {
        const png = await dockerExecBuffer([
          "exec",
          name,
          "sh",
          "-c",
          `cat ${shotPath} && rm -f ${shotPath}`,
        ])
        for (const target of targets) {
          if (!target.avatarRect) continue
          const cropped = cropPngRect(png, target.avatarRect)
          if (!cropped) continue
          const dataUrl = pngToDataUrl(cropped)
          fresh.push({ label: target.name, dataUrl })
          avatarMap.set(target.name, { dataUrl, updatedAt: now })
        }
      } catch (error) {
        logduck.warn("linux_qq_contacts_avatars_capture", {
          tag: "linux-qq",
          ...(traceId ? { traceId } : {}),
          extra: {
            instance: name,
            requested: targets.length,
            error: describeErrorMessage(error),
          },
        })
      }
    }

    try {
      await harvestAvatars(friendsShotPath, res.friendsShotSaved, res.friends)
      await harvestAvatars(groupsShotPath, res.groupsShotSaved, res.groups)
      if (fresh.length > 0) {
        store.upsertAvatars(name, fresh)
      }
    } finally {
      if (res.friendsShotSaved || res.groupsShotSaved) {
        await dockerExecBuffer([
          "exec",
          name,
          "rm",
          "-f",
          friendsShotPath,
          groupsShotPath,
        ]).catch(() => undefined)
      }
    }

    const durationMs = Math.round(performance.now() - started)
    logLinuxQqOp({
      message: "linux_qq_contacts",
      ...(traceId ? { traceId } : {}),
      durationMs,
      budgetMs: LOG_BUDGET_MS.contacts,
      extra: {
        instance: name,
        stage: res.stage,
        friend_count: res.friends.length,
        group_count: res.groups.length,
        avatars_captured: fresh.length,
        ...(res.timingsMs ? { timings_ms: res.timingsMs } : {}),
      },
    })

    const peerQqs = store.getPeerQqs(name)
    return {
      sampledAt: Date.now(),
      stage: res.stage,
      friends: res.friends.map((item) => ({
        name: item.name,
        qq: peerQqs.get(item.name) ?? null,
        category: item.category,
        status: item.status,
        avatar: avatarMap.get(item.name)?.dataUrl ?? null,
      })),
      groups: res.groups.map((item) => ({
        name: item.name,
        qq: peerQqs.get(item.name) ?? null,
        category: item.category,
        avatar: avatarMap.get(item.name)?.dataUrl ?? null,
      })),
    }
  })
}

export const searchLinuxQqContacts = async (
  name: string,
  body: LinuxQqSearchBody
): Promise<LinuxQqSearchResponse> => {
  const traceId = currentTraceId()
  return runExclusive(name, async () => {
    const started = performance.now()
    await ensureRunning(name)
    try {
      const res = await dockerExecAtspi<AtspiSearchPayload>(name, "search", {
        query: body.query,
      })
      logLinuxQqOp({
        message: "linux_qq_search",
        ...(traceId ? { traceId } : {}),
        durationMs: Math.round(performance.now() - started),
        budgetMs: LOG_BUDGET_MS.search,
        extra: {
          instance: name,
          query_len: body.query.length,
          candidate_count: res.candidates.length,
        },
      })
      return res
    } catch (error) {
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_atspi_error",
        level: "error",
        ...(traceId ? { traceId } : {}),
        durationMs: Math.round(performance.now() - started),
        ...(error instanceof Error && error.stack
          ? { stack: error.stack }
          : {}),
        extra: {
          command: "search",
          query_len: body.query.length,
          http_status:
            error instanceof PublicOperationError ? error.status : 500,
          error: describeErrorMessage(error),
        },
      })
      throw error
    }
  })
}

export const openLinuxQqChat = async (
  name: string,
  body: LinuxQqOpenChatBody,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqOpenChatResponse> => {
  const traceId = currentTraceId()
  return runExclusive(name, async () => {
    const started = performance.now()
    await ensureRunning(name)
    const peerQqs = store.getPeerQqs(name)
    const shouldPeek = !peerQqs.has(body.query)
    try {
      const res = await dockerExecAtspi<AtspiOpenPayload>(name, "open", {
        query: body.query,
        peekChatQq: shouldPeek,
      })
      const resolvedName = res.activeChat || res.target || body.query
      let activeChatQq = res.activeChatQq ?? peerQqs.get(resolvedName) ?? null
      if (res.opened && res.activeChatQq && resolvedName) {
        store.setPeerQq(name, resolvedName, res.activeChatQq)
        activeChatQq = res.activeChatQq
      }
      const durationMs = Math.round(performance.now() - started)
      if (!res.opened) {
        await reportLinuxQqAnomaly({
          name,
          event: "linux_qq_open_missed",
          level: "warn",
          ...(traceId ? { traceId } : {}),
          durationMs,
          extra: {
            command: "open",
            query: body.query,
            active_chat: res.activeChat,
            candidate_count: res.candidates.length,
          },
        })
      } else {
        logLinuxQqOp({
          message: "linux_qq_open",
          ...(traceId ? { traceId } : {}),
          durationMs,
          budgetMs: LOG_BUDGET_MS.open,
          extra: {
            instance: name,
            query: body.query,
            opened: res.opened,
            active_chat: res.activeChat,
            candidate_count: res.candidates.length,
          },
        })
      }
      return {
        opened: res.opened,
        target: res.target,
        activeChat: res.activeChat,
        activeChatQq,
        candidates: res.candidates,
      }
    } catch (error) {
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_atspi_error",
        level: "error",
        ...(traceId ? { traceId } : {}),
        durationMs: Math.round(performance.now() - started),
        ...(error instanceof Error && error.stack
          ? { stack: error.stack }
          : {}),
        extra: {
          command: "open",
          query: body.query,
          http_status:
            error instanceof PublicOperationError ? error.status : 500,
          error: describeErrorMessage(error),
        },
      })
      throw error
    }
  })
}

export const sendLinuxQqMessage = async (
  name: string,
  body: LinuxQqSendBody
): Promise<LinuxQqSendResponse> => {
  const traceId = currentTraceId()
  return runExclusive(name, async () => {
    const started = performance.now()
    await ensureRunning(name)
    let imagePath = ""
    let imageBytes = 0
    if (body.kind === "image") {
      const imgBuf = decodeBase64Image(body.imageBase64)
      imageBytes = imgBuf.length
      imagePath = `/tmp/hd-send-${Date.now()}-${randomBytes(4).toString("hex")}.png`
      await dockerExecWithStdin(
        ["exec", "-i", name, "sh", "-c", `cat > '${imagePath}'`],
        imgBuf
      )
    }
    try {
      const res = await dockerExecAtspi<AtspiSendPayload>(name, "send", {
        target: body.target,
        kind: body.kind,
        autoOpen: body.autoOpen,
        ...(body.kind === "text" ? { text: body.text } : { imagePath }),
      })
      const durationMs = Math.round(performance.now() - started)
      if (!res.sent) {
        await reportLinuxQqAnomaly({
          name,
          event: "linux_qq_screen_unexpected",
          level: "error",
          ...(traceId ? { traceId } : {}),
          durationMs,
          extra: {
            command: "send",
            target: body.target,
            kind: body.kind,
            active_chat: res.activeChat,
            sent: res.sent,
          },
        })
      } else {
        logLinuxQqOp({
          message: "linux_qq_send",
          ...(traceId ? { traceId } : {}),
          durationMs,
          budgetMs: LOG_BUDGET_MS.send,
          extra: {
            instance: name,
            target: res.target,
            active_chat: res.activeChat,
            kind: res.kind,
            auto_open: body.autoOpen,
            ...(body.kind === "text"
              ? { text_len: body.text.length }
              : { image_bytes: imageBytes }),
            ...(res.timingsMs ? { timings_ms: res.timingsMs } : {}),
          },
        })
      }
      return {
        sent: res.sent,
        target: res.target,
        activeChat: res.activeChat,
        kind: res.kind,
        message:
          res.kind === "text"
            ? `已核对目标并发送文本到「${res.activeChat}」`
            : `已核对目标并发送图片到「${res.activeChat}」`,
      }
    } catch (error) {
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_atspi_error",
        level: "error",
        ...(traceId ? { traceId } : {}),
        durationMs: Math.round(performance.now() - started),
        ...(error instanceof Error && error.stack
          ? { stack: error.stack }
          : {}),
        extra: {
          command: "send",
          target: body.target,
          kind: body.kind,
          auto_open: body.autoOpen,
          http_status:
            error instanceof PublicOperationError ? error.status : 500,
          error: describeErrorMessage(error),
        },
      })
      throw error
    }
  })
}

export const syncLinuxQqHistory = async (
  name: string,
  body: LinuxQqHistorySyncBody,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqHistorySyncResponse> => {
  const traceId = currentTraceId()
  const enqueuedAt = performance.now()
  return runExclusive(name, async () => {
    const started = performance.now()
    const queueWaitMs = Math.round(started - enqueuedAt)
    await ensureRunning(name)
    let raw: AtspiHistoryRawPayload
    try {
      raw = await dockerExecAtspi<AtspiHistoryRawPayload>(
        name,
        "history_sync",
        {
          mode: body.mode,
          chatName: body.chatName ?? "",
          maxScrolls: body.maxScrolls,
        },
        ATSPI_SYNC_TIMEOUT_MS
      )
    } catch (error) {
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_atspi_error",
        level: "error",
        ...(traceId ? { traceId } : {}),
        durationMs: Math.round(performance.now() - started),
        ...(error instanceof Error && error.stack
          ? { stack: error.stack }
          : {}),
        extra: {
          command: "history_sync",
          mode: body.mode,
          chat_name: body.chatName ?? "",
          max_scrolls: body.maxScrolls,
          queue_wait_ms: queueWaitMs,
          http_status:
            error instanceof PublicOperationError ? error.status : 500,
          error: describeErrorMessage(error),
        },
      })
      throw error
    }

    const chatName = raw.chatName
    const durationMs = Math.round(performance.now() - started)
    const isLive = raw.source === "live"
    const normalizedNewestFirst = isLive
      ? normalizeLiveMessages(raw.liveMessages ?? [])
      : normalizeModalMessages(raw.modalMessages ?? [])

    if (normalizedNewestFirst.length === 0) {
      await reportLinuxQqAnomaly({
        name,
        event: "linux_qq_screen_unexpected",
        level: "warn",
        ...(traceId ? { traceId } : {}),
        durationMs,
        extra: {
          command: "history_sync",
          source: raw.source,
          mode: body.mode,
          chat_name: chatName,
          parsed: 0,
          scrolls: raw.scrolls,
          closed_modal: raw.closedModal,
          queue_wait_ms: queueWaitMs,
        },
      })
    }

    const incomingMsgIds = normalizedNewestFirst
      .map((m) => m.msgId)
      .filter(Boolean)
    const existingMsgIds = store.getExistingMsgIds(
      name,
      chatName,
      incomingMsgIds
    )
    const legacyRows = store.getLegacyMessagesWithoutId(
      name,
      chatName,
      isLive ? 80 : 1000
    )
    const { toInsert, toBackfill, matchedAnchor } = dedupeMessagesByMsgId(
      normalizedNewestFirst,
      existingMsgIds,
      legacyRows
    )
    const backfilledIds = store.attachMsgIds(name, chatName, toBackfill)

    const baseOccurrence =
      toInsert.length > 0
        ? store.getFingerprintCounts(
            name,
            chatName,
            toInsert.map((m) => m.fingerprint)
          )
        : new Map<string, number>()
    const maxSeq = store.getMaxSeq(name, chatName)
    const indexed = indexMessagesOldestFirst(toInsert, baseOccurrence, maxSeq)
    const stats = store.insertMessages(name, chatName, indexed, {
      mode: body.mode,
      reachedEnd: raw.reachedEnd,
    })
    const skippedTotal = normalizedNewestFirst.length - stats.inserted
    logLinuxQqOp({
      message: "linux_qq_history_sync",
      ...(traceId ? { traceId } : {}),
      durationMs,
      budgetMs: isLive
        ? LOG_BUDGET_MS.historyIncremental
        : LOG_BUDGET_MS.historyBackfill,
      extra: {
        instance: name,
        chat_name: chatName,
        source: raw.source,
        dedup_mode: "msg_id",
        mode: body.mode,
        inserted: stats.inserted,
        skipped: skippedTotal,
        backfilled_ids: backfilledIds,
        with_msg_id: incomingMsgIds.length,
        parsed: normalizedNewestFirst.length,
        total: stats.total,
        scrolls: raw.scrolls,
        reached_end: raw.reachedEnd,
        closed_modal: raw.closedModal,
        reused_modal: raw.reusedModal ?? false,
        matched_anchor: matchedAnchor,
        queue_wait_ms: queueWaitMs,
        ...(raw.timingsMs ? { timings_ms: raw.timingsMs } : {}),
      },
    })
    return {
      chatName,
      mode: body.mode,
      inserted: stats.inserted,
      skipped: skippedTotal,
      parsed: normalizedNewestFirst.length,
      total: stats.total,
      scrolls: raw.scrolls,
      reachedEnd: raw.reachedEnd,
      closedModal: raw.closedModal,
      matchedAnchor,
      syncedAt: stats.syncedAt,
    }
  })
}

export const listLinuxQqHistory = async (
  name: string,
  query: LinuxQqHistoryQuery,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqHistoryResponse> => {
  await inspectManagedContainer(name)
  const meta = store.getMeta(name)
  const chats = store.listSyncStates(name)
  const effectiveChat = query.chatName || chats[0]?.chatName || null
  const result = store.listMessages(name, {
    ...(effectiveChat ? { chatName: effectiveChat } : {}),
    ...(query.q ? { q: query.q } : {}),
    limit: query.limit,
    offset: query.offset,
  })
  const avatarRows = store.getAvatars(name)
  const avatars: Record<string, string> = {}
  for (const [label, entry] of avatarRows) {
    avatars[label] = entry.dataUrl
  }
  const peerQqs: Record<string, string> = {}
  for (const [label, qq] of store.getPeerQqs(name)) {
    peerQqs[label] = qq
  }
  return {
    chatName: effectiveChat,
    selfName: meta.selfName || null,
    selfQq: meta.selfQq || null,
    chats,
    avatars,
    peerQqs,
    total: result.total,
    items: result.items,
  }
}

const parseCandidates = (raw: string): string[] => {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim()
  try {
    const parsed = JSON.parse(cleaned) as { candidates?: unknown }
    if (Array.isArray(parsed.candidates)) {
      return parsed.candidates
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter(Boolean)
        .slice(0, 3)
    }
  } catch {
    // 兜底按非空行切分
  }
  return cleaned
    .split("\n")
    .map((line) => line.replace(/^[-*\d.、\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 3)
}

export const suggestLinuxQqAiReply = async (
  name: string,
  body: LinuxQqAiSuggestBody,
  store: LinuxQqStore = getLinuxQqStore()
): Promise<LinuxQqAiSuggestResponse> => {
  await inspectManagedContainer(name)
  const meta = store.getMeta(name)
  const providerId = meta.aiProviderId.trim()
  const modelId = meta.aiModelId.trim()
  if (!providerId || !modelId) {
    throw new PublicOperationError(
      409,
      "尚未配置 AI 模型，请先点击「设置」选择供应商与模型"
    )
  }

  const persona = meta.aiPersonaId.trim()
    ? getAiPersona(meta.aiPersonaId.trim())
    : null
  const basePrompt = persona
    ? buildPersonaSystemPrompt(persona, {
        sceneHeader: "你正在协助用户在官方 Linux QQ 客户端草拟人工发送的回复。",
        supplementPrompt: meta.notes,
      })
    : meta.notes.trim() || "你正在协助用户回复 QQ 消息，语气自然、简洁、真诚。"
  const systemPrompt = `${basePrompt}\n\n请一次给出 3 个不同表达角度、可直接复制发送的候选回复。严格只输出 JSON：{"candidates":["回复1","回复2","回复3"]}，不要输出 Markdown 代码块或多余解释。`

  const userParts: string[] = []
  if (body.ocrContext.trim()) {
    userParts.push(`当前 QQ 屏幕识别文字：\n${body.ocrContext.trim()}`)
  }
  if (body.prompt.trim()) {
    userParts.push(`用户补充要求：\n${body.prompt.trim()}`)
  }
  if (userParts.length === 0) {
    throw new PublicOperationError(
      400,
      "请先执行一次「OCR 识图」或填写回复要求"
    )
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS)
  let replyText = ""
  try {
    const runtime = await createAssistantModelRuntime(controller.signal)
    const model = runtime.getModel(providerId, modelId)
    if (!model) {
      throw new PublicOperationError(
        404,
        `Pi 模型配置中未找到 ${providerId} / ${modelId}`
      )
    }
    const rawThinking = meta.aiThinkingLevel.trim()
    const selected =
      rawThinking === "off" ? { ...model, reasoning: false } : model
    const maxTokens = Math.min(1024, model.maxTokens || 1024)
    const reasoningLevel =
      rawThinking &&
      rawThinking !== "off" &&
      rawThinking !== "__default__" &&
      ["minimal", "low", "medium", "high", "xhigh"].includes(rawThinking)
        ? (rawThinking as "minimal" | "low" | "medium" | "high" | "xhigh")
        : undefined
    const stream = runtime.streamSimple(
      selected,
      {
        systemPrompt,
        messages: [
          {
            role: "user",
            content: userParts.join("\n\n"),
            timestamp: Date.now(),
          },
        ],
      },
      {
        maxTokens,
        ...(reasoningLevel ? { reasoning: reasoningLevel } : {}),
        signal: controller.signal,
      }
    )
    for await (const event of stream) {
      if (event && typeof event === "object") {
        const item = event as {
          type?: string
          delta?: string
          error?: { errorMessage?: string }
        }
        if (item.type === "error") {
          throw new PublicOperationError(
            500,
            `AI 生成失败：${item.error?.errorMessage || "未知错误"}`
          )
        }
        if (item.type === "text_delta" && typeof item.delta === "string") {
          replyText += item.delta
        }
      }
    }
  } catch (error) {
    if (error instanceof PublicOperationError) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(500, `AI 生成失败：${detail}`)
  } finally {
    clearTimeout(timer)
  }

  return {
    candidates: parseCandidates(replyText),
    providerId,
    modelId,
  }
}
