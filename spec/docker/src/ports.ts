/**
 * Docker 模块外部能力抽象 Ports 与可观测性契约（SSOT）。
 */

import type {
  ActionResponse,
  DockerActionPayload,
  DockerColimaAction,
  DockerColimaStatus,
  DockerContainer,
  DockerContainerCreateBody,
  DockerContainerCreated,
  DockerContainerLogsQuery,
  DockerContainerLogsResponse,
  DockerContainersResponse,
  DockerImagesResponse,
  DockerNetworksResponse,
  DockerOverview,
  DockerTab,
  DockerVolumesResponse,
  TaskAccepted,
} from "./protocol"
import type { UnixMillis } from "./storage"

/**
 * Docker & Colima 只读/写 CLI 端口：
 * - 所有子进程调用通过 `execFile` 数组传参，禁止 shell 拼接。
 * - `inspectContainer` / `imageExists` / `volumeExists` / `networkExists` / `getColimaStatus`
 *   在写操作后绕过缓存直接核实真实状态。
 */
export type DockerCliPort = {
  readonly getOverview: () => Promise<DockerOverview>
  readonly listContainers: () => Promise<DockerContainersResponse>
  readonly listImages: () => Promise<DockerImagesResponse>
  readonly listVolumes: () => Promise<DockerVolumesResponse>
  readonly listNetworks: () => Promise<DockerNetworksResponse>
  readonly getContainerLogs: (
    query: DockerContainerLogsQuery
  ) => Promise<DockerContainerLogsResponse>
  readonly getColimaStatus: () => Promise<DockerColimaStatus>
  readonly inspectContainer: (
    containerId: string
  ) => Promise<DockerContainer | null>
  readonly imageExists: (image: string) => Promise<boolean>
  readonly startContainer: (containerId: string) => Promise<void>
  readonly stopContainer: (
    containerId: string,
    options?: { readonly force?: boolean }
  ) => Promise<void>
  readonly restartContainer: (
    containerId: string,
    options?: { readonly force?: boolean }
  ) => Promise<void>
  readonly killContainer: (containerId: string) => Promise<void>
  readonly removeContainer: (
    containerId: string,
    options?: { readonly force?: boolean }
  ) => Promise<void>
  readonly createContainer: (body: DockerContainerCreateBody) => Promise<string>
  readonly pullImage: (
    image: string,
    options?: { readonly onLine?: (line: string) => void }
  ) => Promise<void>
  readonly removeImage: (
    imageId: string,
    options?: { readonly force?: boolean }
  ) => Promise<void>
  readonly removeVolume: (name: string) => Promise<void>
  readonly volumeExists: (name: string) => Promise<boolean>
  readonly removeNetwork: (networkId: string) => Promise<void>
  readonly networkExists: (networkId: string) => Promise<boolean>
  readonly startColima: () => Promise<string>
  readonly stopColima: () => Promise<string>
}

export type DockerSubmitOutcome<TBody> =
  | {
      readonly kind: "completed"
      readonly status: 200 | 201
      readonly body: TBody
    }
  | { readonly kind: "accepted"; readonly task: TaskAccepted }
  | {
      readonly kind: "conflict"
      readonly message: string
      readonly executionStatus: "not_started" | "failed" | "unknown"
    }

/**
 * 统一任务运行器端口：
 * - `submitDockerAction`：kind = "docker_action"，按 `dockerActionTargetOf(payload)` 加锁
 * - `submitColimaAction`：kind = "docker_colima_action"，target = "docker:colima"
 */
export type DockerTaskRuntimePort = {
  readonly submitDockerAction: <
    TBody extends ActionResponse | DockerContainerCreated,
  >(options: {
    readonly requestId: string
    readonly payload: DockerActionPayload
  }) => Promise<DockerSubmitOutcome<TBody>>
  readonly submitColimaAction: (options: {
    readonly requestId: string
    readonly action: DockerColimaAction
  }) => Promise<DockerSubmitOutcome<ActionResponse>>
}

/** URL 分区读写端口：回落默认值 `containers` 时删除 `tab` 查询参数。 */
export type DockerUrlTabPort = {
  readonly readTab: () => DockerTab
  readonly writeTab: (tab: DockerTab) => void
}

export type DockerAuditEvent =
  | {
      readonly kind: "docker.tab.selected"
      readonly tab: DockerTab
      readonly at: UnixMillis
    }
  | {
      readonly kind: "docker.action.submitted"
      readonly requestId: string
      readonly taskKind: "docker_action" | "docker_colima_action"
      readonly target: string
      readonly at: UnixMillis
    }
  | {
      readonly kind: "docker.action.completed"
      readonly taskKind: "docker_action" | "docker_colima_action"
      readonly target: string
      readonly message: string
      readonly at: UnixMillis
    }
  | {
      readonly kind: "docker.action.unknown"
      readonly requestId: string
      readonly target: string
      readonly reason: string
      readonly at: UnixMillis
    }

export type DockerObservabilityPort = {
  readonly emit: (event: DockerAuditEvent) => void
}
