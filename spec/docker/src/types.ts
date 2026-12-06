/**
 * Docker 页面纯函数状态机类型定义：State / Overlay / Event（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - 不存储可派生布尔值（如 colimaState、dockerBusy、colimaBusy、availabilityText），
 *   统一由 deriveDockerView(state) 推导。
 */

import type {
  CreateFormState,
  DockerColimaStatus,
  DockerContainer,
  DockerContainerAction,
  DockerContainerLogsResponse,
  DockerDangerAction,
  DockerImage,
  DockerNetwork,
  DockerOverview,
  DockerSkippedContainer,
  DockerTab,
  DockerVolume,
} from "./protocol"

export type LoadStatus = "idle" | "loading" | "ready" | "error"

export type DockerTaskStatus =
  | { readonly kind: "idle" }
  | {
      readonly kind: "submitting"
      readonly requestId: string
      readonly domain: "container" | "image" | "volume" | "network" | "colima"
      readonly target: string
      readonly actionLabel: string
    }
  | {
      readonly kind: "running_task"
      readonly requestId: string
      readonly taskId: string
      readonly domain: "container" | "image" | "volume" | "network" | "colima"
      readonly target: string
      readonly actionLabel: string
    }
  | {
      readonly kind: "unknown"
      readonly requestId: string
      readonly domain: "container" | "image" | "volume" | "network" | "colima"
      readonly target: string
      readonly message: string
    }

export type DockerOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "containerLogs"
      readonly containerId: string
      readonly containerName: string
      readonly tail: number
      readonly status: LoadStatus
      readonly data: DockerContainerLogsResponse | null
      readonly error: string | null
    }
  | {
      readonly kind: "createContainer"
      readonly form: CreateFormState
      readonly fieldErrors: Readonly<Record<string, string>>
      readonly failure: string | null
      readonly submitting: boolean
    }
  | {
      readonly kind: "pullImage"
      readonly image: string
      readonly touched: boolean
      readonly failure: string | null
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmContainerDanger"
      readonly container: DockerContainer
      readonly action: DockerDangerAction
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmImageRemove"
      readonly image: DockerImage
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmVolumeRemove"
      readonly volume: DockerVolume
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmNetworkRemove"
      readonly network: DockerNetwork
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmColimaAction"
      readonly action: "stop" | "restart"
      readonly submitting: boolean
    }

export type DockerState = {
  readonly tab: DockerTab
  readonly overviewStatus: LoadStatus
  readonly overviewRefreshing: boolean
  readonly overview: DockerOverview | null
  readonly overviewError: string | null
  readonly colimaStatus: LoadStatus
  readonly colima: DockerColimaStatus | null
  readonly colimaError: string | null
  readonly colimaFailure: string | null
  readonly containersStatus: LoadStatus
  readonly containersRefreshing: boolean
  readonly containers: readonly DockerContainer[]
  readonly containersSkipped: readonly DockerSkippedContainer[]
  readonly containersError: string | null
  readonly imagesStatus: LoadStatus
  readonly imagesRefreshing: boolean
  readonly images: readonly DockerImage[]
  readonly imagesError: string | null
  readonly imagesFailure: string | null
  readonly volumesStatus: LoadStatus
  readonly volumes: readonly DockerVolume[]
  readonly volumesError: string | null
  readonly volumesFailure: string | null
  readonly networksStatus: LoadStatus
  readonly networks: readonly DockerNetwork[]
  readonly networksError: string | null
  readonly networksFailure: string | null
  readonly dockerAction: DockerTaskStatus
  readonly colimaAction: DockerTaskStatus
  readonly lastSuccessMessage: string | null
  readonly overlay: DockerOverlay
}

export type DockerEvent =
  | { readonly type: "SELECT_TAB"; readonly tab: DockerTab }
  | { readonly type: "FETCH_OVERVIEW_START" }
  | { readonly type: "FETCH_OVERVIEW_OK"; readonly overview: DockerOverview }
  | { readonly type: "FETCH_OVERVIEW_ERR"; readonly message: string }
  | { readonly type: "FETCH_COLIMA_START" }
  | { readonly type: "FETCH_COLIMA_OK"; readonly colima: DockerColimaStatus }
  | { readonly type: "FETCH_COLIMA_ERR"; readonly message: string }
  | { readonly type: "FETCH_CONTAINERS_START" }
  | {
      readonly type: "FETCH_CONTAINERS_OK"
      readonly containers: readonly DockerContainer[]
      readonly skipped: readonly DockerSkippedContainer[]
    }
  | { readonly type: "FETCH_CONTAINERS_ERR"; readonly message: string }
  | { readonly type: "FETCH_IMAGES_START" }
  | {
      readonly type: "FETCH_IMAGES_OK"
      readonly images: readonly DockerImage[]
    }
  | { readonly type: "FETCH_IMAGES_ERR"; readonly message: string }
  | { readonly type: "FETCH_VOLUMES_START" }
  | {
      readonly type: "FETCH_VOLUMES_OK"
      readonly volumes: readonly DockerVolume[]
    }
  | { readonly type: "FETCH_VOLUMES_ERR"; readonly message: string }
  | { readonly type: "FETCH_NETWORKS_START" }
  | {
      readonly type: "FETCH_NETWORKS_OK"
      readonly networks: readonly DockerNetwork[]
    }
  | { readonly type: "FETCH_NETWORKS_ERR"; readonly message: string }
  | {
      readonly type: "RUN_CONTAINER_ACTION"
      readonly containerId: string
      readonly action: Exclude<DockerContainerAction, "kill">
      readonly force?: boolean
      readonly requestId: string
    }
  | {
      readonly type: "OPEN_CONTAINER_DANGER"
      readonly containerId: string
      readonly action: DockerDangerAction
    }
  | {
      readonly type: "CONFIRM_CONTAINER_DANGER"
      readonly requestId: string
      readonly force?: boolean
    }
  | {
      readonly type: "OPEN_CONTAINER_LOGS"
      readonly containerId: string
      readonly tail?: number
    }
  | { readonly type: "REFRESH_CONTAINER_LOGS" }
  | {
      readonly type: "CONTAINER_LOGS_OK"
      readonly response: DockerContainerLogsResponse
    }
  | { readonly type: "CONTAINER_LOGS_ERR"; readonly message: string }
  | { readonly type: "OPEN_CREATE_CONTAINER" }
  | {
      readonly type: "PATCH_CREATE_FORM"
      readonly patch: Partial<CreateFormState>
    }
  | { readonly type: "SUBMIT_CREATE_CONTAINER"; readonly requestId: string }
  | { readonly type: "OPEN_PULL_IMAGE" }
  | { readonly type: "SET_PULL_IMAGE_INPUT"; readonly image: string }
  | { readonly type: "SUBMIT_PULL_IMAGE"; readonly requestId: string }
  | { readonly type: "OPEN_IMAGE_REMOVE"; readonly imageId: string }
  | {
      readonly type: "CONFIRM_IMAGE_REMOVE"
      readonly requestId: string
      readonly force?: boolean
    }
  | { readonly type: "OPEN_VOLUME_REMOVE"; readonly name: string }
  | { readonly type: "CONFIRM_VOLUME_REMOVE"; readonly requestId: string }
  | { readonly type: "OPEN_NETWORK_REMOVE"; readonly networkId: string }
  | { readonly type: "CONFIRM_NETWORK_REMOVE"; readonly requestId: string }
  | { readonly type: "START_COLIMA"; readonly requestId: string }
  | {
      readonly type: "OPEN_COLIMA_CONFIRM"
      readonly action: "stop" | "restart"
    }
  | { readonly type: "CONFIRM_COLIMA_ACTION"; readonly requestId: string }
  | { readonly type: "CLOSE_OVERLAY" }
  | {
      readonly type: "DOCKER_ACTION_OK"
      readonly message: string
    }
  | { readonly type: "DOCKER_ACTION_ACCEPTED"; readonly taskId: string }
  | { readonly type: "DOCKER_ACTION_ERR"; readonly message: string }
  | { readonly type: "DOCKER_ACTION_UNKNOWN"; readonly message: string }
  | { readonly type: "RECONCILE_DOCKER_TASK_OK"; readonly message: string }
  | { readonly type: "RECONCILE_DOCKER_TASK_ERR"; readonly message: string }
  | { readonly type: "COLIMA_ACTION_OK"; readonly message: string }
  | { readonly type: "COLIMA_ACTION_ACCEPTED"; readonly taskId: string }
  | { readonly type: "COLIMA_ACTION_ERR"; readonly message: string }
  | { readonly type: "COLIMA_ACTION_UNKNOWN"; readonly message: string }
  | { readonly type: "RECONCILE_COLIMA_TASK_OK"; readonly message: string }
  | { readonly type: "RECONCILE_COLIMA_TASK_ERR"; readonly message: string }
  | {
      readonly type: "CLEAR_FAILURE"
      readonly scope: "images" | "volumes" | "networks" | "colima"
    }
