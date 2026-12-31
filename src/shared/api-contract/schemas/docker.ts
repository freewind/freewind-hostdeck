import { z } from "zod"

/** 容器自启/重启策略，对齐 Docker HostConfig.RestartPolicy.Name。 */
export const DOCKER_RESTART_POLICIES = [
  "no",
  "always",
  "unless-stopped",
  "on-failure",
] as const

export const DockerRestartPolicySchema = z.enum(DOCKER_RESTART_POLICIES)

/** 能对单个容器执行的动作；页面按钮与后端校验共用这份清单。 */
export const DOCKER_CONTAINER_ACTIONS = [
  "start",
  "stop",
  "restart",
  "kill",
] as const

export const DockerContainerActionSchema = z.enum(DOCKER_CONTAINER_ACTIONS)

/** 能对 Colima 虚拟机执行的动作；与容器动作语义不同，单独定义。 */
export const DOCKER_COLIMA_ACTIONS = ["start", "stop", "restart"] as const

export const DockerColimaActionSchema = z.enum(DOCKER_COLIMA_ACTIONS)

/** 容器运行态，取值对齐 `docker ps` 的 State 字段。 */
export const DOCKER_CONTAINER_STATES = [
  "created",
  "running",
  "paused",
  "restarting",
  "removing",
  "exited",
  "dead",
] as const

export const DockerContainerStateSchema = z.enum(DOCKER_CONTAINER_STATES)

/** 容器标识：短 id 或完整 id 都接受。 */
const ContainerIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._-]+$/, "容器标识包含非法字符")

/** 一条端口映射；未发布宿主端口时 hostPort 为 null。 */
export const DockerPortMappingSchema = z.object({
  hostIp: z.string(),
  hostPort: z.number().int().nullable(),
  containerPort: z.number().int(),
  protocol: z.enum(["tcp", "udp"]),
})

/** 一条挂载；只读挂载用 readOnly 表示。 */
export const DockerMountSchema = z.object({
  type: z.enum(["bind", "volume", "tmpfs"]),
  source: z.string(),
  destination: z.string(),
  readOnly: z.boolean(),
})

export const LINUX_QQ_CONTAINER_LABEL_KEY = "hostdeck.kind" as const
export const LINUX_QQ_CONTAINER_LABEL_VALUE = "linux-qq" as const

export const isNapcatContainer = (container: { name: string }): boolean =>
  /^napcat/i.test(container.name)

export const isLinuxQqContainer = (container: {
  labels: Record<string, string>
}): boolean =>
  container.labels[LINUX_QQ_CONTAINER_LABEL_KEY] ===
  LINUX_QQ_CONTAINER_LABEL_VALUE

export const DockerContainerSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** HostDeck 本地维护的可选显示名（支持中文与空格）；未设置时为 null。 */
  displayName: z.string().nullable(),
  image: z.string(),
  command: z.string(),
  state: DockerContainerStateSchema,
  /** `docker ps` 的状态描述，例如 "Up 3 hours"。 */
  status: z.string(),
  createdAt: z.number(),
  startedAt: z.number().nullable(),
  ports: z.array(DockerPortMappingSchema),
  mounts: z.array(DockerMountSchema),
  /** 容器重启策略：设为 always / unless-stopped 时随 Docker daemon 开机自启。 */
  restartPolicy: DockerRestartPolicySchema,
  /** 实时 CPU 使用率（仅运行中容器，来自 docker stats）。 */
  cpuPercent: z.string().nullable(),
  /** 实时内存占用（仅运行中容器，来自 docker stats，如 "186MiB / 1.92GiB"）。 */
  memoryUsage: z.string().nullable(),
  /** 容器可写层磁盘占用（来自 docker ps -s，如 "155MB"）。 */
  diskSize: z.string().nullable(),
  /** 容器标签（来自 docker inspect Config.Labels），供上层域统一识别容器归属。 */
  labels: z.record(z.string(), z.string()),
})

/** Docker 环境不可用时的结构化原因；只读概览与列表接口返回 200 并携带该字段。 */
export const DOCKER_UNAVAILABLE_REASONS = [
  "not_installed",
  "daemon_unavailable",
  "permission_denied",
] as const

export const DockerUnavailableReasonSchema = z.enum(DOCKER_UNAVAILABLE_REASONS)

const DockerAvailabilityFields = {
  /** Docker 环境当前是否可用；不可用时数据为空，原因见以下两字段。 */
  available: z.boolean(),
  unavailableReason: DockerUnavailableReasonSchema.nullable(),
  unavailableMessage: z.string().nullable(),
}

export const DockerContainersResponseSchema = z.object({
  ...DockerAvailabilityFields,
  containers: z.array(DockerContainerSchema),
  /** 读取时被跳过的容器及原因。 */
  skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
})

/** 新建容器的完成结果：返回新资源标识与核实结论。 */
export const DockerContainerCreatedSchema = z.object({
  containerId: z.string(),
  name: z.string(),
  /** 核实结论：容器可能创建后立刻退出，这里如实说明实际状态。 */
  message: z.string(),
})

/** Colima 虚拟机状态；docker daemon 由它提供。 */
export const DockerColimaStatusSchema = z.object({
  /** 本机是否装了 colima 命令 */
  installed: z.boolean(),
  running: z.boolean(),
  /** colima status 的原文摘要，未安装或未运行时给出原因 */
  status: z.string(),
  runtime: z.string().nullable(),
  arch: z.string().nullable(),
  cpus: z.number().int().nullable(),
  memoryBytes: z.number().int().nullable(),
  diskBytes: z.number().int().nullable(),
  /**
   * 宿主机开机自启状态（macOS 对应 sh.brew.colima LaunchAgent 是否启用 RunAtLoad）：
   * - true / false：可判定
   * - null：Linux（由 systemd 管理）或状态未知
   */
  autoStart: z.boolean().nullable(),
  checkedAt: z.number(),
})

export const DockerOverviewSchema = z.object({
  ...DockerAvailabilityFields,
  version: z.string().nullable(),
  colima: DockerColimaStatusSchema,
  containers: z.object({
    total: z.number().int(),
    running: z.number().int(),
    paused: z.number().int(),
    stopped: z.number().int(),
  }),
  images: z.object({ total: z.number().int(), sizeBytes: z.number().int() }),
  volumes: z.object({ total: z.number().int() }),
  networks: z.object({ total: z.number().int() }),
  checkedAt: z.number(),
})

/** 引用某镜像的容器摘要（按真实镜像 ID 匹配，含运行中与已停止容器）。 */
export const DockerImageContainerRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: DockerContainerStateSchema,
})

export const DockerImageSchema = z.object({
  id: z.string(),
  repository: z.string(),
  tag: z.string(),
  sizeBytes: z.number().int(),
  createdAt: z.number(),
  /** 引用该镜像的容器数；大于 0 时普通删除会被拒绝。 */
  containers: z.number().int(),
  /** 引用该镜像的容器列表（按真实镜像 ID 匹配）。 */
  usedByContainers: z.array(DockerImageContainerRefSchema),
  /** 直接父镜像 ID：按 RootFS.Layers 严格前缀匹配得到的最近本地祖先；无匹配时为 null。 */
  parentId: z.string().nullable(),
})

export const DockerImagesResponseSchema = z.object({
  ...DockerAvailabilityFields,
  images: z.array(DockerImageSchema),
})

export const DockerVolumeSchema = z.object({
  name: z.string(),
  driver: z.string(),
  mountpoint: z.string(),
  createdAt: z.number().nullable(),
  sizeBytes: z.number().int().nullable(),
  /** 被容器引用时为 true，删除会被拒绝。 */
  inUse: z.boolean(),
})

export const DockerVolumesResponseSchema = z.object({
  ...DockerAvailabilityFields,
  volumes: z.array(DockerVolumeSchema),
})

export const DockerNetworkSchema = z.object({
  id: z.string(),
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  internal: z.boolean(),
  /** 接入该网络的容器数。 */
  containers: z.number().int(),
  /** Docker 内置网络（bridge/host/none）：不允许删除，前端据此禁用按钮。 */
  builtin: z.boolean(),
})

export const DockerNetworksResponseSchema = z.object({
  ...DockerAvailabilityFields,
  networks: z.array(DockerNetworkSchema),
})

/** Colima profile 或 Lima 实例名：只允许字母数字开头及 - _。 */
export const DockerProfileNameSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "虚拟机名称包含非法字符")

/** 可选 profile 查询参数；省略时使用宿主机默认 Docker 环境。 */
export const DockerProfileQuerySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
})

/** 虚拟机类型：colima 可完整管理，lima 与独立 qemu 进程提供查看与日志。 */
export const DOCKER_VM_KINDS = ["colima", "lima", "qemu"] as const
export const DockerVmKindSchema = z.enum(DOCKER_VM_KINDS)

/** 可读取尾部的虚拟机日志文件白名单。 */
export const DOCKER_VM_LOG_FILES = [
  "serial.log",
  "serialv.log",
  "ha.stderr.log",
  "ha.stdout.log",
] as const
export const DockerVmLogFileSchema = z.enum(DOCKER_VM_LOG_FILES)

export const DockerVmProcessSchema = z.object({
  pid: z.number().int().positive(),
  cpuPercent: z.number().nonnegative(),
  rssBytes: z.number().int().nonnegative(),
  elapsed: z.string(),
  command: z.string(),
})

export const DockerVmMountSchema = z.object({
  location: z.string(),
  writable: z.boolean(),
})

export const DockerVmPortForwardSchema = z.object({
  guestIp: z.string().nullable(),
  guestPort: z.string(),
  hostIp: z.string().nullable(),
  hostPort: z.string(),
  proto: z.string(),
})

export const DockerVmInstanceSchema = z.object({
  id: z.string(),
  kind: DockerVmKindSchema,
  name: z.string(),
  /** Colima profile 名称（仅 kind === "colima" 时非空）。 */
  profile: z.string().nullable(),
  instanceDir: z.string().nullable(),
  status: z.enum(["running", "stopped", "other"]),
  rawStatus: z.string(),
  vmType: z.string().nullable(),
  runtime: z.string().nullable(),
  arch: z.string().nullable(),
  cpus: z.number().int().nullable(),
  memoryBytes: z.number().int().nullable(),
  diskBytes: z.number().int().nullable(),
  /** 宿主机实际占用空间（含数据盘目录）。 */
  diskUsedBytes: z.number().int().nullable(),
  socketPath: z.string().nullable(),
  sshPort: z.number().int().nullable(),
  /** 仅 Colima default profile 读取 LaunchAgent 开机自启状态。 */
  autoStart: z.boolean().nullable(),
  process: DockerVmProcessSchema.nullable(),
  mounts: z.array(DockerVmMountSchema),
  portForwards: z.array(DockerVmPortForwardSchema),
  availableLogs: z.array(DockerVmLogFileSchema),
  /** 是否支持通过本页执行启停/重启操作。 */
  manageable: z.boolean(),
  /** 该 VM 是否提供可用的 Docker socket（用于切换下方 Docker 视图）。 */
  dockerAvailable: z.boolean(),
})

export const DockerVmsResponseSchema = z.object({
  platform: z.string(),
  colimaInstalled: z.boolean(),
  limaInstalled: z.boolean(),
  vms: z.array(DockerVmInstanceSchema),
  checkedAt: z.number(),
})

export const DockerVmLogsQuerySchema = z.object({
  kind: z.enum(["colima", "lima"]),
  name: DockerProfileNameSchema,
  file: DockerVmLogFileSchema,
  maxBytes: z.coerce.number().int().min(1024).max(262_144).optional(),
})

export const DockerVmLogsResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  file: DockerVmLogFileSchema,
  lines: z.array(z.string()),
  truncated: z.boolean(),
  sizeBytes: z.number().int().nonnegative(),
  fetchedAt: z.number(),
})

/** 日志查询：只读，参数走 query。 */
export const DockerContainerLogsQuerySchema = z.object({
  containerId: ContainerIdSchema,
  tail: z.coerce.number().int().min(1).max(2000).optional(),
  /** 只取该时间点之后的日志，毫秒时间戳。 */
  since: z.coerce.number().int().nonnegative().optional(),
  profile: DockerProfileNameSchema.optional(),
})

export const DockerContainerLogsResponseSchema = z.object({
  containerId: z.string(),
  lines: z.array(z.string()),
  /** 日志超过 tail 上限、只返回末段时为 true。 */
  truncated: z.boolean(),
  fetchedAt: z.number(),
})

/** 新建容器：只接受可校验的配置，路径与运行态由服务端解析。 */
export const DockerContainerCreateBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  // 首字符必须是字母数字：挡住 --rm 这类被当成 docker 选项的取值
  image: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/, "镜像引用包含非法字符"),
  name: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, "容器名包含非法字符")
    .optional(),
  /** HostDeck 本地维护的可选显示名（支持中文与空格），创建成功后写入设置库。 */
  displayName: z.string().max(64).optional(),
  /** 覆盖镜像的启动命令。 */
  command: z.array(z.string().min(1).max(1024)).max(64).optional(),
  ports: z
    .array(
      z.object({
        hostPort: z.number().int().min(1).max(65535),
        containerPort: z.number().int().min(1).max(65535),
        protocol: z.enum(["tcp", "udp"]),
      })
    )
    .max(32)
    .optional(),
  env: z
    .array(z.object({ name: z.string().min(1).max(255), value: z.string() }))
    .max(64)
    .optional(),
  volumes: z
    .array(
      z.object({
        source: z.string().min(1).max(1024),
        destination: z.string().min(1).max(1024),
      })
    )
    .max(32)
    .optional(),
  restartPolicy: DockerRestartPolicySchema.optional(),
})

/** 修改已有容器的重启策略（开机自启 / 常驻服务）。 */
export const DockerContainerRestartPolicyBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  containerId: ContainerIdSchema,
  restartPolicy: DockerRestartPolicySchema,
})

/** 容器动作入参；force 只对 stop 与 restart 生效。 */
export const DockerContainerActionBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  containerId: ContainerIdSchema,
  action: DockerContainerActionSchema,
  force: z.boolean().optional(),
})

/** 删除容器：运行中容器需要 force 才允许删除。 */
export const DockerContainerDeleteBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  containerId: ContainerIdSchema,
  force: z.boolean().optional(),
})

/** 镜像引用：首字符必须是字母数字，挡住 --rm 这类被当成 docker 选项的取值。 */
const ImageReferenceSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/, "镜像引用包含非法字符")

/** 将容器提交为本地镜像（docker commit）；pause 默认 false，避免冻结在线容器。 */
export const DockerContainerCommitBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  containerId: ContainerIdSchema,
  image: ImageReferenceSchema,
  comment: z.string().max(500).optional(),
  pause: z.boolean().optional(),
})

export const DockerImagePullBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  image: ImageReferenceSchema,
})

/** 给本地镜像重命名或新增标签（docker tag）；removeSource 为 true 时在核实新标签存在后移除旧标签。 */
export const DockerImageTagBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  source: ImageReferenceSchema,
  target: ImageReferenceSchema,
  removeSource: z.boolean().optional(),
})

/** 删除镜像：被容器引用时需要 force 才允许删除。 */
export const DockerImageDeleteBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  imageId: ImageReferenceSchema,
  force: z.boolean().optional(),
})

/** 卷名/网络标识：首字符必须是字母数字，挡住被当成 docker 选项的取值。 */
const ResourceIdentifierSchema = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "标识包含非法字符")

export const DockerVolumeDeleteBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  name: ResourceIdentifierSchema(255),
})

export const DockerNetworkDeleteBodySchema = z.object({
  profile: DockerProfileNameSchema.optional(),
  networkId: ResourceIdentifierSchema(128),
})

export const DockerColimaActionBodySchema = z.object({
  action: DockerColimaActionSchema,
  profile: DockerProfileNameSchema.optional(),
})

/** 切换 macOS Colima（sh.brew.colima LaunchAgent）的开机自启。 */
export const DockerColimaAutoStartBodySchema = z.object({
  enabled: z.boolean(),
})

/** 更新容器在 HostDeck 内展示的可选别名（按容器名持久化，空字符串表示清除）。 */
export const DockerContainerDisplayNameBodySchema = z.object({
  containerName: ResourceIdentifierSchema(128),
  displayName: z.string().max(64),
})

export const DockerContainerDisplayNameResponseSchema = z.object({
  containerName: z.string(),
  displayName: z.string().nullable(),
})
