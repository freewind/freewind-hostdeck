/**
 * Docker 页面纯函数状态机（SSOT）。
 *
 * 核心规则：
 * - 互斥浮层：`overlay.kind` 同一时刻最多激活 1 个（日志抽屉 / 新建弹窗 / 拉取弹窗 / 各类危险确认弹窗）。
 * - `docker_action` 与 `docker_colima_action` 独立追踪各自的任务锁与 202/未知结果状态。
 * - 删除运行中容器必须显式传 `force: true`（由确认框触发）；在用卷（`inUse`）与内置网络（`builtin`）禁止打开删除确认。
 * - Colima `missing`（未安装）禁止触发启停；`running` 时不重复触发 `start`；`stopped` 时不触发 `stop`/`restart`。
 * - 提交中（`submitting: true`）不可直接关闭当前浮层；200/201/202 成功后关闭弹窗，409/失败保留上下文与持续错误文案。
 * - 无意义或非法转移原样返回上一状态引用（`nextState === prevState`）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  buildCreateBody,
  colimaStateOf,
  DEFAULT_DOCKER_TAB,
  dockerActionTargetOf,
  dockerColimaTarget,
  emptyCreateForm,
  imageLabelOf,
  isValidImageReference,
} from "./protocol"
import {
  DOCKER_QUERY_POLICY,
  dockerContainerTaskTarget,
  dockerImageTaskTarget,
  dockerNetworkTaskTarget,
  dockerVolumeTaskTarget,
} from "./storage"
import type {
  DockerEvent,
  DockerOverlay,
  DockerState,
  DockerTaskStatus,
} from "./types"

export const createInitialDockerState = (
  initial?: Partial<DockerState>
): DockerState => ({
  tab: DEFAULT_DOCKER_TAB,
  overviewStatus: "idle",
  overviewRefreshing: false,
  overview: null,
  overviewError: null,
  colimaStatus: "idle",
  colima: null,
  colimaError: null,
  colimaFailure: null,
  containersStatus: "idle",
  containersRefreshing: false,
  containers: [],
  containersSkipped: [],
  containersError: null,
  imagesStatus: "idle",
  imagesRefreshing: false,
  images: [],
  imagesError: null,
  imagesFailure: null,
  volumesStatus: "idle",
  volumes: [],
  volumesError: null,
  volumesFailure: null,
  networksStatus: "idle",
  networks: [],
  networksError: null,
  networksFailure: null,
  dockerAction: { kind: "idle" },
  colimaAction: { kind: "idle" },
  lastSuccessMessage: null,
  overlay: { kind: "none" },
  ...initial,
})

export const isTaskBusy = (task: DockerTaskStatus): boolean =>
  task.kind === "submitting" || task.kind === "running_task"

const isOverlaySubmitting = (
  overlay: DockerOverlay
): overlay is Extract<DockerOverlay, { readonly submitting: boolean }> =>
  "submitting" in overlay && overlay.submitting

const closeIfSubmittingOverlay = (overlay: DockerOverlay): DockerOverlay =>
  isOverlaySubmitting(overlay) ? { kind: "none" } : overlay

const effectiveColimaStatus = (state: DockerState) =>
  state.colima ?? state.overview?.colima ?? null

const applyDockerFailure = (
  state: DockerState,
  message: string
): Partial<DockerState> => {
  const domain =
    state.dockerAction.kind !== "idle" ? state.dockerAction.domain : null
  if (domain === "image") return { imagesFailure: message }
  if (domain === "volume") return { volumesFailure: message }
  if (domain === "network") return { networksFailure: message }
  return {}
}

const handleActionEvents = {
  DOCKER_ACTION_OK: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "DOCKER_ACTION_OK" }>
  ): DockerState => {
    if (
      state.dockerAction.kind !== "submitting" &&
      state.dockerAction.kind !== "running_task" &&
      state.dockerAction.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      dockerAction: { kind: "idle" },
      lastSuccessMessage: event.message,
      overlay: closeIfSubmittingOverlay(state.overlay),
    }
  },
  DOCKER_ACTION_ACCEPTED: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "DOCKER_ACTION_ACCEPTED" }>
  ): DockerState => {
    if (state.dockerAction.kind !== "submitting") return state
    return {
      ...state,
      dockerAction: {
        kind: "running_task",
        requestId: state.dockerAction.requestId,
        taskId: event.taskId,
        domain: state.dockerAction.domain,
        target: state.dockerAction.target,
        actionLabel: state.dockerAction.actionLabel,
      },
      overlay: closeIfSubmittingOverlay(state.overlay),
    }
  },
  DOCKER_ACTION_ERR: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "DOCKER_ACTION_ERR" }>
  ): DockerState => {
    if (
      state.dockerAction.kind !== "submitting" &&
      state.dockerAction.kind !== "running_task"
    ) {
      return state
    }
    const domainFailure = applyDockerFailure(state, event.message)
    let nextOverlay: DockerOverlay = state.overlay
    if (state.overlay.kind === "createContainer") {
      nextOverlay = {
        ...state.overlay,
        failure: event.message,
        submitting: false,
      }
    } else if (state.overlay.kind === "pullImage") {
      nextOverlay = {
        ...state.overlay,
        failure: event.message,
        submitting: false,
      }
    } else if (isOverlaySubmitting(state.overlay)) {
      nextOverlay = { ...state.overlay, submitting: false }
    }
    return {
      ...state,
      ...domainFailure,
      dockerAction: { kind: "idle" },
      overlay: nextOverlay,
    }
  },
  DOCKER_ACTION_UNKNOWN: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "DOCKER_ACTION_UNKNOWN" }>
  ): DockerState => {
    if (
      state.dockerAction.kind !== "submitting" &&
      state.dockerAction.kind !== "running_task"
    ) {
      return state
    }
    const domainFailure = applyDockerFailure(state, event.message)
    let nextOverlay: DockerOverlay = state.overlay
    if (state.overlay.kind === "createContainer") {
      nextOverlay = {
        ...state.overlay,
        failure: event.message,
        submitting: false,
      }
    } else if (state.overlay.kind === "pullImage") {
      nextOverlay = {
        ...state.overlay,
        failure: event.message,
        submitting: false,
      }
    } else if (isOverlaySubmitting(state.overlay)) {
      nextOverlay = { ...state.overlay, submitting: false }
    }
    return {
      ...state,
      ...domainFailure,
      dockerAction: {
        kind: "unknown",
        requestId: state.dockerAction.requestId,
        domain: state.dockerAction.domain,
        target: state.dockerAction.target,
        message: event.message,
      },
      overlay: nextOverlay,
    }
  },
  RECONCILE_DOCKER_TASK_OK: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "RECONCILE_DOCKER_TASK_OK" }>
  ): DockerState => {
    if (
      state.dockerAction.kind !== "running_task" &&
      state.dockerAction.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      dockerAction: { kind: "idle" },
      lastSuccessMessage: event.message,
    }
  },
  RECONCILE_DOCKER_TASK_ERR: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "RECONCILE_DOCKER_TASK_ERR" }>
  ): DockerState => {
    if (
      state.dockerAction.kind !== "running_task" &&
      state.dockerAction.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      ...applyDockerFailure(state, event.message),
      dockerAction: { kind: "idle" },
    }
  },
  COLIMA_ACTION_OK: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "COLIMA_ACTION_OK" }>
  ): DockerState => {
    if (
      state.colimaAction.kind !== "submitting" &&
      state.colimaAction.kind !== "running_task" &&
      state.colimaAction.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      colimaAction: { kind: "idle" },
      colimaFailure: null,
      lastSuccessMessage: event.message,
      overlay:
        state.overlay.kind === "confirmColimaAction"
          ? { kind: "none" }
          : state.overlay,
    }
  },
  COLIMA_ACTION_ACCEPTED: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "COLIMA_ACTION_ACCEPTED" }>
  ): DockerState => {
    if (state.colimaAction.kind !== "submitting") return state
    return {
      ...state,
      colimaAction: {
        kind: "running_task",
        requestId: state.colimaAction.requestId,
        taskId: event.taskId,
        domain: "colima",
        target: state.colimaAction.target,
        actionLabel: state.colimaAction.actionLabel,
      },
      colimaFailure: null,
      overlay:
        state.overlay.kind === "confirmColimaAction"
          ? { kind: "none" }
          : state.overlay,
    }
  },
  COLIMA_ACTION_ERR: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "COLIMA_ACTION_ERR" }>
  ): DockerState => {
    if (
      state.colimaAction.kind !== "submitting" &&
      state.colimaAction.kind !== "running_task"
    ) {
      return state
    }
    return {
      ...state,
      colimaAction: { kind: "idle" },
      colimaFailure: event.message,
      overlay:
        state.overlay.kind === "confirmColimaAction"
          ? { ...state.overlay, submitting: false }
          : state.overlay,
    }
  },
  COLIMA_ACTION_UNKNOWN: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "COLIMA_ACTION_UNKNOWN" }>
  ): DockerState => {
    if (
      state.colimaAction.kind !== "submitting" &&
      state.colimaAction.kind !== "running_task"
    ) {
      return state
    }
    return {
      ...state,
      colimaAction: {
        kind: "unknown",
        requestId: state.colimaAction.requestId,
        domain: "colima",
        target: state.colimaAction.target,
        message: event.message,
      },
      colimaFailure: event.message,
      overlay:
        state.overlay.kind === "confirmColimaAction"
          ? { ...state.overlay, submitting: false }
          : state.overlay,
    }
  },
  RECONCILE_COLIMA_TASK_OK: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "RECONCILE_COLIMA_TASK_OK" }>
  ): DockerState => {
    if (
      state.colimaAction.kind !== "running_task" &&
      state.colimaAction.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      colimaAction: { kind: "idle" },
      colimaFailure: null,
      lastSuccessMessage: event.message,
    }
  },
  RECONCILE_COLIMA_TASK_ERR: (
    state: DockerState,
    event: Extract<DockerEvent, { readonly type: "RECONCILE_COLIMA_TASK_ERR" }>
  ): DockerState => {
    if (
      state.colimaAction.kind !== "running_task" &&
      state.colimaAction.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      colimaAction: { kind: "idle" },
      colimaFailure: event.message,
    }
  },
} as const

export const transitionDocker = createStateTable<
  DockerState,
  DockerEvent,
  DockerOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      RUN_CONTAINER_ACTION: (state, event) => {
        if (isTaskBusy(state.dockerAction)) return state
        const target = state.containers.find(
          (item) => item.id === event.containerId
        )
        if (!target) return state
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "container",
            target: dockerContainerTaskTarget(target.id),
            actionLabel: event.action,
          },
        }
      },
      OPEN_CONTAINER_DANGER: (state, event) => {
        if (isTaskBusy(state.dockerAction)) return state
        const target = state.containers.find(
          (item) => item.id === event.containerId
        )
        if (!target) return state
        if (event.action === "kill" && target.state !== "running") return state
        return {
          ...state,
          overlay: {
            kind: "confirmContainerDanger",
            container: target,
            action: event.action,
            submitting: false,
          },
        }
      },
      OPEN_CONTAINER_LOGS: (state, event) => {
        const target = state.containers.find(
          (item) => item.id === event.containerId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "containerLogs",
            containerId: target.id,
            containerName: target.name,
            tail: event.tail ?? DOCKER_QUERY_POLICY.logTailDefault,
            status: "loading",
            data: null,
            error: null,
          },
        }
      },
      OPEN_CREATE_CONTAINER: (state) => {
        if (isTaskBusy(state.dockerAction)) return state
        return {
          ...state,
          overlay: {
            kind: "createContainer",
            form: emptyCreateForm(),
            fieldErrors: {},
            failure: null,
            submitting: false,
          },
        }
      },
      OPEN_PULL_IMAGE: (state) => {
        if (isTaskBusy(state.dockerAction)) return state
        return {
          ...state,
          imagesFailure: null,
          overlay: {
            kind: "pullImage",
            image: "",
            touched: false,
            failure: null,
            submitting: false,
          },
        }
      },
      OPEN_IMAGE_REMOVE: (state, event) => {
        if (isTaskBusy(state.dockerAction)) return state
        const image = state.images.find((item) => item.id === event.imageId)
        if (!image) return state
        return {
          ...state,
          imagesFailure: null,
          overlay: {
            kind: "confirmImageRemove",
            image,
            submitting: false,
          },
        }
      },
      OPEN_VOLUME_REMOVE: (state, event) => {
        if (isTaskBusy(state.dockerAction)) return state
        const volume = state.volumes.find((item) => item.name === event.name)
        if (!volume || volume.inUse) return state
        return {
          ...state,
          volumesFailure: null,
          overlay: {
            kind: "confirmVolumeRemove",
            volume,
            submitting: false,
          },
        }
      },
      OPEN_NETWORK_REMOVE: (state, event) => {
        if (isTaskBusy(state.dockerAction)) return state
        const network = state.networks.find(
          (item) => item.id === event.networkId
        )
        if (!network || network.builtin) return state
        return {
          ...state,
          networksFailure: null,
          overlay: {
            kind: "confirmNetworkRemove",
            network,
            submitting: false,
          },
        }
      },
      START_COLIMA: (state, event) => {
        if (isTaskBusy(state.colimaAction)) return state
        const colima = effectiveColimaStatus(state)
        if (!colima || colimaStateOf(colima) !== "stopped") return state
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          colimaFailure: null,
          colimaAction: {
            kind: "submitting",
            requestId,
            domain: "colima",
            target: dockerColimaTarget(),
            actionLabel: "start",
          },
        }
      },
      OPEN_COLIMA_CONFIRM: (state, event) => {
        if (isTaskBusy(state.colimaAction)) return state
        const colima = effectiveColimaStatus(state)
        if (!colima || colimaStateOf(colima) !== "running") return state
        return {
          ...state,
          colimaFailure: null,
          overlay: {
            kind: "confirmColimaAction",
            action: event.action,
            submitting: false,
          },
        }
      },
    },
    containerLogs: {
      REFRESH_CONTAINER_LOGS: (state) => {
        if (
          state.overlay.kind !== "containerLogs" ||
          state.overlay.status === "loading"
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, status: "loading", error: null },
        }
      },
      CONTAINER_LOGS_OK: (state, event) => {
        if (
          state.overlay.kind !== "containerLogs" ||
          state.overlay.containerId !== event.response.containerId
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            status: "ready",
            data: event.response,
            error: null,
          },
        }
      },
      CONTAINER_LOGS_ERR: (state, event) => {
        if (state.overlay.kind !== "containerLogs") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            status: "error",
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => ({ ...state, overlay: { kind: "none" } }),
    },
    createContainer: {
      PATCH_CREATE_FORM: (state, event) => {
        if (
          state.overlay.kind !== "createContainer" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            form: { ...state.overlay.form, ...event.patch },
          },
        }
      },
      SUBMIT_CREATE_CONTAINER: (state, event) => {
        if (
          state.overlay.kind !== "createContainer" ||
          state.overlay.submitting ||
          isTaskBusy(state.dockerAction)
        ) {
          return state
        }
        const result = buildCreateBody(state.overlay.form)
        if (!result.ok) {
          return {
            ...state,
            overlay: { ...state.overlay, fieldErrors: result.errors },
          }
        }
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            fieldErrors: {},
            failure: null,
            submitting: true,
          },
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "container",
            target: dockerActionTargetOf({
              action: "containerCreate",
              container: result.body,
            }),
            actionLabel: "create",
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (
          state.overlay.kind === "createContainer" &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, overlay: { kind: "none" } }
      },
    },
    pullImage: {
      SET_PULL_IMAGE_INPUT: (state, event) => {
        if (state.overlay.kind !== "pullImage" || state.overlay.submitting) {
          return state
        }
        if (state.overlay.image === event.image) return state
        return {
          ...state,
          overlay: { ...state.overlay, image: event.image },
        }
      },
      SUBMIT_PULL_IMAGE: (state, event) => {
        if (
          state.overlay.kind !== "pullImage" ||
          state.overlay.submitting ||
          isTaskBusy(state.dockerAction)
        ) {
          return state
        }
        const trimmed = state.overlay.image.trim()
        if (!isValidImageReference(trimmed)) {
          if (state.overlay.touched) return state
          return {
            ...state,
            overlay: { ...state.overlay, touched: true },
          }
        }
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          imagesFailure: null,
          overlay: {
            ...state.overlay,
            image: trimmed,
            touched: true,
            failure: null,
            submitting: true,
          },
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "image",
            target: dockerImageTaskTarget(trimmed),
            actionLabel: "pull",
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (state.overlay.kind === "pullImage" && state.overlay.submitting) {
          return state
        }
        return { ...state, imagesFailure: null, overlay: { kind: "none" } }
      },
    },
    confirmContainerDanger: {
      CONFIRM_CONTAINER_DANGER: (state, event) => {
        if (
          state.overlay.kind !== "confirmContainerDanger" ||
          state.overlay.submitting ||
          isTaskBusy(state.dockerAction)
        ) {
          return state
        }
        const { container, action } = state.overlay
        // 运行中容器删除必须显式带 force: true；停止态或 kill 不使用 force。
        if (
          action === "remove" &&
          container.state === "running" &&
          event.force !== true
        ) {
          return state
        }
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "container",
            target: dockerContainerTaskTarget(container.id),
            actionLabel: action,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (
          state.overlay.kind === "confirmContainerDanger" &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, overlay: { kind: "none" } }
      },
    },
    confirmImageRemove: {
      CONFIRM_IMAGE_REMOVE: (state, event) => {
        if (
          state.overlay.kind !== "confirmImageRemove" ||
          state.overlay.submitting ||
          isTaskBusy(state.dockerAction)
        ) {
          return state
        }
        const requestId = event.requestId.trim()
        if (!requestId) return state
        const ref = imageLabelOf(state.overlay.image)
        return {
          ...state,
          imagesFailure: null,
          overlay: { ...state.overlay, submitting: true },
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "image",
            target: dockerImageTaskTarget(ref),
            actionLabel: event.force ? "forceRemove" : "remove",
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (
          state.overlay.kind === "confirmImageRemove" &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, imagesFailure: null, overlay: { kind: "none" } }
      },
    },
    confirmVolumeRemove: {
      CONFIRM_VOLUME_REMOVE: (state, event) => {
        if (
          state.overlay.kind !== "confirmVolumeRemove" ||
          state.overlay.submitting ||
          isTaskBusy(state.dockerAction)
        ) {
          return state
        }
        if (state.overlay.volume.inUse) return state
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          volumesFailure: null,
          overlay: { ...state.overlay, submitting: true },
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "volume",
            target: dockerVolumeTaskTarget(state.overlay.volume.name),
            actionLabel: "remove",
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (
          state.overlay.kind === "confirmVolumeRemove" &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, volumesFailure: null, overlay: { kind: "none" } }
      },
    },
    confirmNetworkRemove: {
      CONFIRM_NETWORK_REMOVE: (state, event) => {
        if (
          state.overlay.kind !== "confirmNetworkRemove" ||
          state.overlay.submitting ||
          isTaskBusy(state.dockerAction)
        ) {
          return state
        }
        if (state.overlay.network.builtin) return state
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          networksFailure: null,
          overlay: { ...state.overlay, submitting: true },
          dockerAction: {
            kind: "submitting",
            requestId,
            domain: "network",
            target: dockerNetworkTaskTarget(state.overlay.network.id),
            actionLabel: "remove",
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (
          state.overlay.kind === "confirmNetworkRemove" &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, networksFailure: null, overlay: { kind: "none" } }
      },
    },
    confirmColimaAction: {
      CONFIRM_COLIMA_ACTION: (state, event) => {
        if (
          state.overlay.kind !== "confirmColimaAction" ||
          state.overlay.submitting ||
          isTaskBusy(state.colimaAction)
        ) {
          return state
        }
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          colimaFailure: null,
          overlay: { ...state.overlay, submitting: true },
          colimaAction: {
            kind: "submitting",
            requestId,
            domain: "colima",
            target: dockerColimaTarget(),
            actionLabel: state.overlay.action,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (
          state.overlay.kind === "confirmColimaAction" &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, colimaFailure: null, overlay: { kind: "none" } }
      },
    },
  },
  onAny: {
    SELECT_TAB: (state, event) => {
      if (state.tab === event.tab) return state
      if (isOverlaySubmitting(state.overlay)) return state
      return {
        ...state,
        tab: event.tab,
        overlay: { kind: "none" },
      }
    },
    FETCH_OVERVIEW_START: (state) => {
      if (state.overviewRefreshing) return state
      return {
        ...state,
        overviewStatus:
          state.overviewStatus === "idle" ? "loading" : state.overviewStatus,
        overviewRefreshing: true,
        overviewError: null,
      }
    },
    FETCH_OVERVIEW_OK: (state, event) => ({
      ...state,
      overviewStatus: "ready",
      overviewRefreshing: false,
      overview: event.overview,
      overviewError: null,
    }),
    FETCH_OVERVIEW_ERR: (state, event) => ({
      ...state,
      overviewStatus: state.overview !== null ? "ready" : "error",
      overviewRefreshing: false,
      overviewError: event.message,
    }),
    FETCH_COLIMA_START: (state) => ({
      ...state,
      colimaStatus:
        state.colimaStatus === "idle" ? "loading" : state.colimaStatus,
      colimaError: null,
    }),
    FETCH_COLIMA_OK: (state, event) => ({
      ...state,
      colimaStatus: "ready",
      colima: event.colima,
      colimaError: null,
    }),
    FETCH_COLIMA_ERR: (state, event) => ({
      ...state,
      colimaStatus: state.colima !== null ? "ready" : "error",
      colimaError: event.message,
    }),
    FETCH_CONTAINERS_START: (state) => ({
      ...state,
      containersStatus:
        state.containersStatus === "idle" ? "loading" : state.containersStatus,
      containersRefreshing: true,
      containersError: null,
    }),
    FETCH_CONTAINERS_OK: (state, event) => ({
      ...state,
      containersStatus: "ready",
      containersRefreshing: false,
      containers: event.containers,
      containersSkipped: event.skipped,
      containersError: null,
    }),
    FETCH_CONTAINERS_ERR: (state, event) => ({
      ...state,
      containersStatus: state.containers.length > 0 ? "ready" : "error",
      containersRefreshing: false,
      containersError: event.message,
    }),
    FETCH_IMAGES_START: (state) => ({
      ...state,
      imagesStatus:
        state.imagesStatus === "idle" ? "loading" : state.imagesStatus,
      imagesRefreshing: true,
      imagesError: null,
    }),
    FETCH_IMAGES_OK: (state, event) => ({
      ...state,
      imagesStatus: "ready",
      imagesRefreshing: false,
      images: event.images,
      imagesError: null,
    }),
    FETCH_IMAGES_ERR: (state, event) => ({
      ...state,
      imagesStatus: state.images.length > 0 ? "ready" : "error",
      imagesRefreshing: false,
      imagesError: event.message,
    }),
    FETCH_VOLUMES_START: (state) => ({
      ...state,
      volumesStatus:
        state.volumesStatus === "idle" ? "loading" : state.volumesStatus,
      volumesError: null,
    }),
    FETCH_VOLUMES_OK: (state, event) => ({
      ...state,
      volumesStatus: "ready",
      volumes: event.volumes,
      volumesError: null,
    }),
    FETCH_VOLUMES_ERR: (state, event) => ({
      ...state,
      volumesStatus: state.volumes.length > 0 ? "ready" : "error",
      volumesError: event.message,
    }),
    FETCH_NETWORKS_START: (state) => ({
      ...state,
      networksStatus:
        state.networksStatus === "idle" ? "loading" : state.networksStatus,
      networksError: null,
    }),
    FETCH_NETWORKS_OK: (state, event) => ({
      ...state,
      networksStatus: "ready",
      networks: event.networks,
      networksError: null,
    }),
    FETCH_NETWORKS_ERR: (state, event) => ({
      ...state,
      networksStatus: state.networks.length > 0 ? "ready" : "error",
      networksError: event.message,
    }),
    CLEAR_FAILURE: (state, event) => {
      if (event.scope === "images" && state.imagesFailure !== null) {
        return { ...state, imagesFailure: null }
      }
      if (event.scope === "volumes" && state.volumesFailure !== null) {
        return { ...state, volumesFailure: null }
      }
      if (event.scope === "networks" && state.networksFailure !== null) {
        return { ...state, networksFailure: null }
      }
      if (event.scope === "colima" && state.colimaFailure !== null) {
        return { ...state, colimaFailure: null }
      }
      return state
    },
    ...handleActionEvents,
  },
})

export const createDockerStore = (
  initial?: Partial<DockerState>
): StateStore<DockerState, DockerEvent> =>
  createStore(createInitialDockerState(initial), transitionDocker)
