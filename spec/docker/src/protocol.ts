/**
 * Docker 模块前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 零外部依赖：严格对齐
 * - `src/shared/api-contract/schemas/docker.ts` & `routes/docker.ts`
 * - `src/server/docker/cli.ts` & `task.ts` & `handlers.ts`
 * - `src/web/features/docker/create-form.ts` & `labels.ts` & `useDocker.ts` & `useDockerTab.ts`
 */

import {
  DOCKER_LIMITS,
  DOCKER_STORAGE_BOUNDARY,
  dockerColimaTaskTarget,
  dockerContainerTaskTarget,
  dockerImageTaskTarget,
  dockerNetworkTaskTarget,
  dockerVolumeTaskTarget,
  type UnixMillis,
} from "./storage"

export const DOCKER_TABS = [
  "overview",
  "containers",
  "images",
  "volumes",
  "networks",
] as const

export type DockerTab = (typeof DOCKER_TABS)[number]

export const DEFAULT_DOCKER_TAB: DockerTab = "containers"

export const DOCKER_CONTAINER_ACTIONS = [
  "start",
  "stop",
  "restart",
  "kill",
] as const

export type DockerContainerAction = (typeof DOCKER_CONTAINER_ACTIONS)[number]

export type DockerUiContainerAction = DockerContainerAction | "remove"

export type DockerDangerAction = "remove" | "kill"

export const DOCKER_COLIMA_ACTIONS = ["start", "stop", "restart"] as const

export type DockerColimaAction = (typeof DOCKER_COLIMA_ACTIONS)[number]

export const DOCKER_CONTAINER_STATES = [
  "created",
  "running",
  "paused",
  "restarting",
  "removing",
  "exited",
  "dead",
] as const

export type DockerContainerState = (typeof DOCKER_CONTAINER_STATES)[number]

export type DockerPortMapping = {
  readonly hostIp: string
  readonly hostPort: number | null
  readonly containerPort: number
  readonly protocol: "tcp" | "udp"
}

export type DockerMount = {
  readonly type: "bind" | "volume" | "tmpfs"
  readonly source: string
  readonly destination: string
  readonly readOnly: boolean
}

export type DockerContainer = {
  readonly id: string
  readonly name: string
  readonly image: string
  readonly command: string
  readonly state: DockerContainerState
  readonly status: string
  readonly createdAt: UnixMillis
  readonly startedAt: UnixMillis | null
  readonly ports: readonly DockerPortMapping[]
  readonly mounts: readonly DockerMount[]
}

export type DockerSkippedContainer = {
  readonly id: string
  readonly reason: string
}

export type DockerContainersResponse = {
  readonly containers: readonly DockerContainer[]
  readonly skipped: readonly DockerSkippedContainer[]
}

export type DockerContainerCreated = {
  readonly containerId: string
  readonly name: string
  readonly message: string
}

export type DockerColimaStatus = {
  readonly installed: boolean
  readonly running: boolean
  readonly status: string
  readonly runtime: string | null
  readonly arch: string | null
  readonly cpus: number | null
  readonly memoryBytes: number | null
  readonly diskBytes: number | null
  readonly checkedAt: UnixMillis
}

export type DockerOverview = {
  readonly available: boolean
  readonly version: string | null
  readonly colima: DockerColimaStatus
  readonly containers: {
    readonly total: number
    readonly running: number
    readonly paused: number
    readonly stopped: number
  }
  readonly images: {
    readonly total: number
    readonly sizeBytes: number
  }
  readonly volumes: {
    readonly total: number
  }
  readonly networks: {
    readonly total: number
  }
  readonly checkedAt: UnixMillis
}

export type DockerImage = {
  readonly id: string
  readonly repository: string
  readonly tag: string
  readonly sizeBytes: number
  readonly createdAt: UnixMillis
  readonly containers: number
}

export type DockerImagesResponse = {
  readonly images: readonly DockerImage[]
}

export type DockerVolume = {
  readonly name: string
  readonly driver: string
  readonly mountpoint: string
  readonly createdAt: UnixMillis | null
  readonly sizeBytes: number | null
  readonly inUse: boolean
}

export type DockerVolumesResponse = {
  readonly volumes: readonly DockerVolume[]
}

export type DockerNetwork = {
  readonly id: string
  readonly name: string
  readonly driver: string
  readonly scope: string
  readonly internal: boolean
  readonly containers: number
  readonly builtin: boolean
}

export type DockerNetworksResponse = {
  readonly networks: readonly DockerNetwork[]
}

export type DockerContainerLogsQuery = {
  readonly containerId: string
  readonly tail?: number
  readonly since?: UnixMillis
}

export type DockerContainerLogsResponse = {
  readonly containerId: string
  readonly lines: readonly string[]
  readonly truncated: boolean
  readonly fetchedAt: UnixMillis
}

export type DockerRestartPolicy =
  | "no"
  | "always"
  | "unless-stopped"
  | "on-failure"

export type DockerContainerCreateBody = {
  readonly image: string
  readonly name?: string
  readonly command?: readonly string[]
  readonly ports?: readonly {
    readonly hostPort: number
    readonly containerPort: number
    readonly protocol: "tcp" | "udp"
  }[]
  readonly env?: readonly { readonly name: string; readonly value: string }[]
  readonly volumes?: readonly {
    readonly source: string
    readonly destination: string
  }[]
  readonly restartPolicy?: DockerRestartPolicy
}

export type DockerContainerActionBody = {
  readonly containerId: string
  readonly action: DockerContainerAction
  readonly force?: boolean
}

export type DockerContainerDeleteBody = {
  readonly containerId: string
  readonly force?: boolean
}

export type DockerImagePullBody = {
  readonly image: string
}

export type DockerImageDeleteBody = {
  readonly imageId: string
  readonly force?: boolean
}

export type DockerVolumeDeleteBody = {
  readonly name: string
}

export type DockerNetworkDeleteBody = {
  readonly networkId: string
}

export type DockerColimaActionBody = {
  readonly action: DockerColimaAction
}

export type ActionResponse = {
  readonly message: string
}

export type TaskAccepted = {
  readonly taskId: string
  readonly kind: string
  readonly status: "running"
  readonly startedAt: number
}

export type ExecutionStatus = "not_started" | "failed" | "unknown"

export type ApiError = {
  readonly message: string
  readonly executionStatus?: ExecutionStatus
}

export type DockerApiStatus =
  | 200
  | 201
  | 202
  | 400
  | 401
  | 403
  | 404
  | 409
  | 500

export const DOCKER_API_ENDPOINTS = {
  getDockerOverview: { method: "GET", path: "/api/docker/overview" },
  listDockerContainers: { method: "GET", path: "/api/docker/containers" },
  getDockerContainerLogs: {
    method: "GET",
    path: "/api/docker/containers/logs",
  },
  listDockerImages: { method: "GET", path: "/api/docker/images" },
  listDockerVolumes: { method: "GET", path: "/api/docker/volumes" },
  listDockerNetworks: { method: "GET", path: "/api/docker/networks" },
  getDockerColimaStatus: { method: "GET", path: "/api/docker/colima" },
  createDockerContainer: { method: "POST", path: "/api/docker/containers" },
  actOnDockerContainer: {
    method: "POST",
    path: "/api/docker/containers/action",
  },
  removeDockerContainer: { method: "DELETE", path: "/api/docker/container" },
  pullDockerImage: { method: "POST", path: "/api/docker/images/pull" },
  removeDockerImage: { method: "DELETE", path: "/api/docker/image" },
  removeDockerVolume: { method: "DELETE", path: "/api/docker/volume" },
  removeDockerNetwork: { method: "DELETE", path: "/api/docker/network" },
  actOnDockerColima: { method: "POST", path: "/api/docker/colima/action" },
} as const

export type DockerActionPayload =
  | { readonly action: "containerStart"; readonly containerId: string }
  | {
      readonly action: "containerStop"
      readonly containerId: string
      readonly force?: boolean
    }
  | {
      readonly action: "containerRestart"
      readonly containerId: string
      readonly force?: boolean
    }
  | { readonly action: "containerKill"; readonly containerId: string }
  | {
      readonly action: "containerRemove"
      readonly containerId: string
      readonly force?: boolean
    }
  | {
      readonly action: "containerCreate"
      readonly container: DockerContainerCreateBody
    }
  | { readonly action: "imagePull"; readonly image: string }
  | {
      readonly action: "imageRemove"
      readonly imageId: string
      readonly force?: boolean
    }
  | { readonly action: "volumeRemove"; readonly name: string }
  | { readonly action: "networkRemove"; readonly networkId: string }

export type PortRow = {
  readonly hostPort: string
  readonly containerPort: string
}

export type VolumeRow = {
  readonly source: string
  readonly destination: string
}

export type EnvRow = {
  readonly name: string
  readonly value: string
}

export type CreateFormState = {
  readonly image: string
  readonly name: string
  readonly ports: readonly PortRow[]
  readonly volumes: readonly VolumeRow[]
  readonly env: readonly EnvRow[]
  readonly restartPolicy: DockerRestartPolicy
  readonly command: string
}

export type CreateFormResult =
  | { readonly ok: true; readonly body: DockerContainerCreateBody }
  | { readonly ok: false; readonly errors: Readonly<Record<string, string>> }

export type PullProgress = {
  readonly layers: number
  readonly completed: number
  readonly bytesDone: number | null
  readonly bytesTotal: number | null
}

const IMAGE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/
const CONTAINER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/
const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const RESOURCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export const isValidImageReference = (ref: string): boolean =>
  ref.length >= 1 &&
  ref.length <= DOCKER_LIMITS.imageRefMax &&
  IMAGE_REFERENCE_PATTERN.test(ref)

export const isValidResourceIdentifier = (
  value: string,
  max: number
): boolean =>
  value.length >= 1 && value.length <= max && RESOURCE_ID_PATTERN.test(value)

export const isValidTaskRequestId = (value: string): boolean =>
  value.length >= DOCKER_LIMITS.requestIdMinLength &&
  value.length <= DOCKER_LIMITS.requestIdMaxLength &&
  /^[A-Za-z0-9_-]+$/.test(value)

export const normalizeDockerTab = (raw: unknown): DockerTab =>
  typeof raw === "string" && (DOCKER_TABS as readonly string[]).includes(raw)
    ? (raw as DockerTab)
    : DEFAULT_DOCKER_TAB

export const isBuiltinNetwork = (name: string): boolean =>
  DOCKER_STORAGE_BOUNDARY.builtinNetworks.includes(name.trim().toLowerCase())

export const colimaStateOf = (
  colima: DockerColimaStatus
): "running" | "stopped" | "missing" => {
  if (!colima.installed) return "missing"
  return colima.running ? "running" : "stopped"
}

export const quickActionsFor = (
  container: Pick<DockerContainer, "state">
): readonly DockerContainerAction[] =>
  container.state === "running" ? ["stop", "restart"] : ["start"]

export const imageLabelOf = (
  image: Pick<DockerImage, "repository" | "tag">
): string => `${image.repository}:${image.tag}`

export const formatContainerPorts = (
  ports: readonly DockerPortMapping[]
): string => {
  if (ports.length === 0) return "无端口映射"
  return ports
    .map((port) =>
      port.hostPort === null
        ? `${port.containerPort}/${port.protocol}（未发布）`
        : `${port.hostIp || "0.0.0.0"}:${port.hostPort}→${port.containerPort}/${port.protocol}`
    )
    .join("、")
}

export const emptyCreateForm = (): CreateFormState => ({
  image: "",
  name: "",
  ports: [{ hostPort: "", containerPort: "" }],
  volumes: [{ source: "", destination: "" }],
  env: [{ name: "", value: "" }],
  restartPolicy: "no",
  command: "",
})

export const commandArgvOf = (text: string): readonly string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

const parsePort = (text: string): number | null => {
  const value = Number(text)
  if (!Number.isInteger(value) || value < 1 || value > 65535) return null
  return value
}

/** 新建容器表单同构校验与载荷构造（与 src/web/features/docker/create-form.ts 一致）。 */
export const buildCreateBody = (form: CreateFormState): CreateFormResult => {
  const errors: Record<string, string> = {}
  const image = form.image.trim()
  const name = form.name.trim()

  if (image.length === 0) errors.image = "请填写镜像地址"
  else if (!IMAGE_REFERENCE_PATTERN.test(image)) {
    errors.image = "镜像地址格式不合法"
  }

  if (name.length > 0 && !CONTAINER_NAME_PATTERN.test(name)) {
    errors.name =
      "容器名只能包含字母、数字、点、下划线与连字符，且不能以连字符开头"
  }

  const ports: {
    readonly hostPort: number
    readonly containerPort: number
    readonly protocol: "tcp" | "udp"
  }[] = []
  for (const row of form.ports) {
    const host = row.hostPort.trim()
    const container = row.containerPort.trim()
    if (host.length === 0 && container.length === 0) continue
    const hostPort = parsePort(host)
    const containerPort = parsePort(container)
    if (hostPort === null || containerPort === null) {
      errors.ports = "端口必须是 1–65535 的整数，且成对填写"
      break
    }
    ports.push({ hostPort, containerPort, protocol: "tcp" })
  }

  const volumes: { readonly source: string; readonly destination: string }[] =
    []
  for (const row of form.volumes) {
    const source = row.source.trim()
    const destination = row.destination.trim()
    if (source.length === 0 && destination.length === 0) continue
    if (source.length === 0) {
      errors.volumes = "请填写宿主路径或卷名"
      break
    }
    if (!destination.startsWith("/")) {
      errors.volumes = "容器内路径必须是绝对路径（以 / 开头）"
      break
    }
    volumes.push({ source, destination })
  }

  const env: { readonly name: string; readonly value: string }[] = []
  for (const row of form.env) {
    const key = row.name.trim()
    if (key.length === 0 && row.value.length === 0) continue
    if (!ENV_NAME_PATTERN.test(key)) {
      errors.env = "变量名只能包含字母、数字与下划线，且不能以数字开头"
      break
    }
    env.push({ name: key, value: row.value })
  }

  const command = commandArgvOf(form.command)
  if (Object.keys(errors).length > 0) return { ok: false, errors }

  return {
    ok: true,
    body: {
      image,
      ...(name.length > 0 ? { name } : {}),
      ...(ports.length > 0 ? { ports } : {}),
      ...(volumes.length > 0 ? { volumes } : {}),
      ...(env.length > 0 ? { env } : {}),
      restartPolicy: form.restartPolicy,
      ...(command.length > 0 ? { command } : {}),
    },
  }
}

/** 构造安全的 `docker run --detach` 参数数组，绝不透传任意 CLI flag。 */
export const containerCreateArgs = (
  config: DockerContainerCreateBody
): readonly string[] => {
  const args: string[] = ["run", "--detach"]
  if (config.name !== undefined) {
    if (!CONTAINER_NAME_PATTERN.test(config.name)) {
      throw new Error("容器名包含非法字符")
    }
    args.push("--name", config.name)
  }
  for (const item of config.env ?? []) {
    if (!ENV_NAME_PATTERN.test(item.name)) {
      throw new Error("环境变量名包含非法字符")
    }
    args.push("--env", `${item.name}=${item.value}`)
  }
  for (const port of config.ports ?? []) {
    args.push(
      "--publish",
      `${port.hostPort}:${port.containerPort}/${port.protocol}`
    )
  }
  for (const mount of config.volumes ?? []) {
    if (!mount.destination.startsWith("/")) {
      throw new Error("容器内挂载点必须是绝对路径")
    }
    args.push("--volume", `${mount.source}:${mount.destination}`)
  }
  if (config.restartPolicy !== undefined) {
    args.push("--restart", config.restartPolicy)
  }
  if (!isValidImageReference(config.image)) {
    throw new Error("镜像引用包含非法字符")
  }
  args.push(config.image)
  for (const part of config.command ?? []) {
    args.push(part)
  }
  return args
}

/** 推导 Docker 任务互斥锁键（与 src/server/docker/task.ts 一致）。 */
export const dockerActionTargetOf = (payload: DockerActionPayload): string => {
  switch (payload.action) {
    case "containerStart":
    case "containerStop":
    case "containerRestart":
    case "containerKill":
    case "containerRemove":
      return dockerContainerTaskTarget(payload.containerId)
    case "containerCreate":
      return dockerContainerTaskTarget(
        payload.container.name ?? payload.container.image
      )
    case "imagePull":
      return dockerImageTaskTarget(payload.image)
    case "imageRemove":
      return dockerImageTaskTarget(payload.imageId)
    case "volumeRemove":
      return dockerVolumeTaskTarget(payload.name)
    case "networkRemove":
      return dockerNetworkTaskTarget(payload.networkId)
  }
}

export const dockerColimaTarget = (): string => dockerColimaTaskTarget()

const SIZE_UNITS: Readonly<Record<string, number>> = {
  B: 1,
  KB: 1000,
  MB: 1000 ** 2,
  GB: 1000 ** 3,
  TB: 1000 ** 4,
  KIB: 1024,
  MIB: 1024 ** 2,
  GIB: 1024 ** 3,
  TIB: 1024 ** 4,
}

export const parseDockerSize = (text: string): number | null => {
  const match = /^([\d.]+)\s*([A-Za-z]+)$/.exec(text.trim())
  if (!match) return null
  const unit = SIZE_UNITS[(match[2] ?? "").toUpperCase()]
  const value = Number(match[1])
  if (!unit || !Number.isFinite(value)) return null
  return Math.round(value * unit)
}

const ZERO_TIME = /^0001-01-01T00:00:00(\.\d+)?Z$/i

export const parseRfc3339Time = (text: string): number | null => {
  const trimmed = text.trim()
  if (trimmed.length === 0 || ZERO_TIME.test(trimmed)) return null
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export const parseColimaStatus = (
  text: string
): {
  readonly running: boolean
  readonly runtime: string | null
  readonly arch: string | null
} => {
  const running = /colima is running/i.test(text)
  const field = (name: string): string | null =>
    new RegExp(`${name}:\\s*([^"\\s\\\\]+)`).exec(text)?.[1] ?? null
  return {
    running,
    runtime: field("runtime"),
    arch: field("arch"),
  }
}

const PULL_LAYER_LINE = /^([0-9a-f]{7,64})[:：]\s*(.+)$/i
const PULL_COMPLETED = /^(pull complete|download complete|already exists)/i
const PULL_BYTES = /([\d.]+\s*[A-Za-z]+)\s*\/\s*([\d.]+\s*[A-Za-z]+)/

type LayerProgress = {
  completed: boolean
  bytesDone: number | null
  bytesTotal: number | null
}

/** 按层去重统计 docker pull 进度，done 单调递增且字节不可解析时保持 null。 */
export const createPullProgressTracker = () => {
  const layers = new Map<string, LayerProgress>()
  const snapshot = (): PullProgress => {
    let bytesDone: number | null = null
    let bytesTotal: number | null = null
    let completed = 0
    for (const layer of layers.values()) {
      if (layer.completed) completed += 1
      if (layer.bytesDone !== null) {
        bytesDone = (bytesDone ?? 0) + layer.bytesDone
      }
      if (layer.bytesTotal !== null) {
        bytesTotal = (bytesTotal ?? 0) + layer.bytesTotal
      }
    }
    return { layers: layers.size, completed, bytesDone, bytesTotal }
  }
  return {
    push: (line: string): PullProgress | null => {
      const match = PULL_LAYER_LINE.exec(line)
      if (!match) return null
      const id = (match[1] ?? "").toLowerCase()
      const rest = (match[2] ?? "").trim()
      const previous = layers.get(id)
      const layer: LayerProgress = previous ?? {
        completed: false,
        bytesDone: null,
        bytesTotal: null,
      }
      let changed = previous === undefined
      if (PULL_COMPLETED.test(rest)) {
        if (!layer.completed) {
          layer.completed = true
          changed = true
        }
      } else {
        const bytes = PULL_BYTES.exec(rest)
        if (bytes) {
          const done = parseDockerSize(bytes[1] ?? "")
          const total = parseDockerSize(bytes[2] ?? "")
          if (done !== null && done !== layer.bytesDone) {
            layer.bytesDone = done
            changed = true
          }
          if (total !== null && total !== layer.bytesTotal) {
            layer.bytesTotal = total
            changed = true
          }
        }
      }
      layers.set(id, layer)
      return changed ? snapshot() : null
    },
    snapshot,
  }
}
