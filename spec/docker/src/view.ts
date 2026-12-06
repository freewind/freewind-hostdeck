/**
 * Docker 页面无副作用视图派生（SSOT）。
 *
 * 从权威 DockerState 实时投影各分区可见性、Colima 三态控制、容器/镜像/卷/网络操作禁用态、
 * 日志抽屉、新建容器校验状态以及各危险确认弹窗的真实文案。
 */

import { isTaskBusy } from "./dockerMachine"
import {
  colimaStateOf,
  type DockerDangerAction,
  type DockerTab,
  imageLabelOf,
  isValidImageReference,
} from "./protocol"
import type { DockerState } from "./types"

export type DockerView = {
  readonly tab: DockerTab
  readonly dockerBusy: boolean
  readonly colimaBusy: boolean
  readonly urlTabParamValue: string | null
  readonly availabilityText: string
  readonly RefreshOverviewButton: {
    readonly disabled: boolean
  }
  readonly OverviewErrorAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly DockerUnavailableAlert: {
    readonly visible: boolean
  }
  readonly ColimaCard: {
    readonly state: "running" | "stopped" | "missing" | "unknown"
    readonly startDisabled: boolean
    readonly stopDisabled: boolean
    readonly restartDisabled: boolean
    readonly failure: string | null
  }
  readonly ColimaActionConfirmDialog: {
    readonly open: boolean
    readonly action: "stop" | "restart" | null
    readonly runningContainers: number
    readonly title: string
    readonly confirmLabel: string
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly ContainersSection: {
    readonly active: boolean
    readonly loading: boolean
    readonly empty: boolean
    readonly count: number
    readonly createDisabled: boolean
  }
  readonly CreateContainerModal: {
    readonly open: boolean
    readonly fieldErrors: Readonly<Record<string, string>>
    readonly failure: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly ContainerLogsDrawer: {
    readonly open: boolean
    readonly containerId: string | null
    readonly containerName: string | null
    readonly loading: boolean
    readonly refreshing: boolean
    readonly truncated: boolean
    readonly lineCount: number
    readonly error: string | null
  }
  readonly ContainerDangerConfirmDialog: {
    readonly open: boolean
    readonly action: DockerDangerAction | null
    readonly containerName: string | null
    readonly requireForceDelete: boolean
    readonly title: string
    readonly confirmLabel: string
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly ImagesSection: {
    readonly active: boolean
    readonly loading: boolean
    readonly empty: boolean
    readonly count: number
    readonly pullDisabled: boolean
    readonly failure: string | null
  }
  readonly PullImageModal: {
    readonly open: boolean
    readonly invalid: boolean
    readonly failure: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly ImageRemoveConfirmDialog: {
    readonly open: boolean
    readonly imageLabel: string | null
    readonly showForceOption: boolean
    readonly failure: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly VolumesSection: {
    readonly active: boolean
    readonly loading: boolean
    readonly empty: boolean
    readonly count: number
    readonly failure: string | null
  }
  readonly VolumeRemoveConfirmDialog: {
    readonly open: boolean
    readonly volumeName: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly NetworksSection: {
    readonly active: boolean
    readonly loading: boolean
    readonly empty: boolean
    readonly count: number
    readonly failure: string | null
  }
  readonly NetworkRemoveConfirmDialog: {
    readonly open: boolean
    readonly networkName: string | null
    readonly attachedContainers: number
    readonly busy: boolean
    readonly canDismiss: boolean
  }
}

export const deriveDockerView = (state: DockerState): DockerView => {
  const dockerBusy = isTaskBusy(state.dockerAction)
  const colimaBusy = isTaskBusy(state.colimaAction)
  const colima = state.colima ?? state.overview?.colima ?? null
  const colimaState = colima ? colimaStateOf(colima) : "unknown"
  const runningContainers = state.overview?.containers.running ?? 0

  const availabilityText =
    state.overviewStatus === "loading"
      ? "正在读取 Docker 概览"
      : state.overview === null
        ? "没有读到 Docker 概览数据"
        : `${state.overview.available ? "Docker 可用" : "Docker 不可用"} · Colima ${state.overview.colima.running ? "运行中" : "未运行"}`

  const logsOverlay =
    state.overlay.kind === "containerLogs" ? state.overlay : null
  const createOverlay =
    state.overlay.kind === "createContainer" ? state.overlay : null
  const pullOverlay = state.overlay.kind === "pullImage" ? state.overlay : null
  const containerDangerOverlay =
    state.overlay.kind === "confirmContainerDanger" ? state.overlay : null
  const imageRemoveOverlay =
    state.overlay.kind === "confirmImageRemove" ? state.overlay : null
  const volumeRemoveOverlay =
    state.overlay.kind === "confirmVolumeRemove" ? state.overlay : null
  const networkRemoveOverlay =
    state.overlay.kind === "confirmNetworkRemove" ? state.overlay : null
  const colimaConfirmOverlay =
    state.overlay.kind === "confirmColimaAction" ? state.overlay : null

  const requireForceDelete =
    containerDangerOverlay !== null &&
    containerDangerOverlay.action === "remove" &&
    containerDangerOverlay.container.state === "running"

  const dangerTitle = containerDangerOverlay
    ? containerDangerOverlay.action === "kill"
      ? `立即终止容器 ${containerDangerOverlay.container.name}？`
      : `删除容器 ${containerDangerOverlay.container.name}？`
    : ""
  const dangerConfirmLabel = containerDangerOverlay
    ? containerDangerOverlay.action === "kill"
      ? `立即终止容器 ${containerDangerOverlay.container.name}`
      : requireForceDelete
        ? `强制删除容器 ${containerDangerOverlay.container.name}`
        : `删除容器 ${containerDangerOverlay.container.name}`
    : ""

  const colimaTitle = colimaConfirmOverlay
    ? colimaConfirmOverlay.action === "stop"
      ? `停止 Colima 并停止 ${runningContainers} 个容器？`
      : `重启 Colima（会中断 ${runningContainers} 个容器）？`
    : ""
  const colimaConfirmLabel = colimaConfirmOverlay
    ? colimaConfirmOverlay.action === "stop"
      ? `停止 Colima 并停止 ${runningContainers} 个容器`
      : `重启 Colima（会中断 ${runningContainers} 个容器）`
    : ""

  const pullTrimmed = pullOverlay ? pullOverlay.image.trim() : ""
  const pullInvalid =
    pullOverlay !== null &&
    (pullTrimmed.length === 0 || !isValidImageReference(pullTrimmed))

  return {
    tab: state.tab,
    dockerBusy,
    colimaBusy,
    urlTabParamValue: state.tab === "containers" ? null : state.tab,
    availabilityText,
    RefreshOverviewButton: {
      disabled: state.overviewRefreshing,
    },
    OverviewErrorAlert: {
      visible: state.overviewError !== null,
      message: state.overviewError,
    },
    DockerUnavailableAlert: {
      visible:
        state.tab === "overview" &&
        state.overview !== null &&
        !state.overview.available,
    },
    ColimaCard: {
      state: colimaState,
      startDisabled: colimaBusy || colimaState !== "stopped",
      stopDisabled: colimaBusy || colimaState !== "running",
      restartDisabled: colimaBusy || colimaState !== "running",
      failure: state.colimaFailure,
    },
    ColimaActionConfirmDialog: {
      open: colimaConfirmOverlay !== null,
      action: colimaConfirmOverlay?.action ?? null,
      runningContainers,
      title: colimaTitle,
      confirmLabel: colimaConfirmLabel,
      busy: colimaConfirmOverlay?.submitting ?? false,
      canDismiss: !(colimaConfirmOverlay?.submitting ?? false),
    },
    ContainersSection: {
      active: state.tab === "containers",
      loading: state.containersStatus === "loading",
      empty:
        state.containersStatus !== "loading" && state.containers.length === 0,
      count: state.containers.length,
      createDisabled: dockerBusy,
    },
    CreateContainerModal: {
      open: createOverlay !== null,
      fieldErrors: createOverlay?.fieldErrors ?? {},
      failure: createOverlay?.failure ?? null,
      busy: createOverlay?.submitting ?? false,
      canDismiss: !(createOverlay?.submitting ?? false),
    },
    ContainerLogsDrawer: {
      open: logsOverlay !== null,
      containerId: logsOverlay?.containerId ?? null,
      containerName: logsOverlay?.containerName ?? null,
      loading: logsOverlay?.status === "loading" && logsOverlay.data === null,
      refreshing:
        logsOverlay?.status === "loading" && logsOverlay.data !== null,
      truncated: logsOverlay?.data?.truncated ?? false,
      lineCount: logsOverlay?.data?.lines.length ?? 0,
      error: logsOverlay?.error ?? null,
    },
    ContainerDangerConfirmDialog: {
      open: containerDangerOverlay !== null,
      action: containerDangerOverlay?.action ?? null,
      containerName: containerDangerOverlay?.container.name ?? null,
      requireForceDelete,
      title: dangerTitle,
      confirmLabel: dangerConfirmLabel,
      busy: containerDangerOverlay?.submitting ?? false,
      canDismiss: !(containerDangerOverlay?.submitting ?? false),
    },
    ImagesSection: {
      active: state.tab === "images",
      loading: state.imagesStatus === "loading",
      empty: state.imagesStatus !== "loading" && state.images.length === 0,
      count: state.images.length,
      pullDisabled: dockerBusy,
      failure: state.imagesFailure,
    },
    PullImageModal: {
      open: pullOverlay !== null,
      invalid: pullInvalid,
      failure: pullOverlay?.failure ?? null,
      busy: pullOverlay?.submitting ?? false,
      canDismiss: !(pullOverlay?.submitting ?? false),
    },
    ImageRemoveConfirmDialog: {
      open: imageRemoveOverlay !== null,
      imageLabel: imageRemoveOverlay
        ? imageLabelOf(imageRemoveOverlay.image)
        : null,
      showForceOption:
        imageRemoveOverlay !== null && imageRemoveOverlay.image.containers > 0,
      failure: state.imagesFailure,
      busy: imageRemoveOverlay?.submitting ?? false,
      canDismiss: !(imageRemoveOverlay?.submitting ?? false),
    },
    VolumesSection: {
      active: state.tab === "volumes",
      loading: state.volumesStatus === "loading",
      empty: state.volumesStatus !== "loading" && state.volumes.length === 0,
      count: state.volumes.length,
      failure: state.volumesFailure,
    },
    VolumeRemoveConfirmDialog: {
      open: volumeRemoveOverlay !== null,
      volumeName: volumeRemoveOverlay?.volume.name ?? null,
      busy: volumeRemoveOverlay?.submitting ?? false,
      canDismiss: !(volumeRemoveOverlay?.submitting ?? false),
    },
    NetworksSection: {
      active: state.tab === "networks",
      loading: state.networksStatus === "loading",
      empty: state.networksStatus !== "loading" && state.networks.length === 0,
      count: state.networks.length,
      failure: state.networksFailure,
    },
    NetworkRemoveConfirmDialog: {
      open: networkRemoveOverlay !== null,
      networkName: networkRemoveOverlay?.network.name ?? null,
      attachedContainers: networkRemoveOverlay?.network.containers ?? 0,
      busy: networkRemoveOverlay?.submitting ?? false,
      canDismiss: !(networkRemoveOverlay?.submitting ?? false),
    },
  }
}
