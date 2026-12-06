import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createDockerStore } from "../src/dockerMachine"
import type {
  DockerContainer,
  DockerImage,
  DockerNetwork,
  DockerOverview,
  DockerVolume,
} from "../src/protocol"
import type { DockerEvent } from "../src/types"
import { deriveDockerView } from "../src/view"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/docker-sample.json"
)
const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
  overview: DockerOverview
  containers: DockerContainer[]
  images: DockerImage[]
  volumes: DockerVolume[]
  networks: DockerNetwork[]
}

const checkInvariants = (store: ReturnType<typeof createDockerStore>) => {
  const state = store.getState()
  const view = deriveDockerView(state)

  // 1. 互斥浮层不变量：同时最多打开 1 个弹窗或抽屉
  const openOverlayCount = [
    view.ColimaActionConfirmDialog.open,
    view.CreateContainerModal.open,
    view.ContainerLogsDrawer.open,
    view.ContainerDangerConfirmDialog.open,
    view.PullImageModal.open,
    view.ImageRemoveConfirmDialog.open,
    view.VolumeRemoveConfirmDialog.open,
    view.NetworkRemoveConfirmDialog.open,
  ].filter(Boolean).length
  expect(openOverlayCount).toBeLessThanOrEqual(1)

  // 2. 内置网络与在用卷绝不能打开删除确认框
  if (state.overlay.kind === "confirmVolumeRemove") {
    expect(state.overlay.volume.inUse).toBe(false)
  }
  if (state.overlay.kind === "confirmNetworkRemove") {
    expect(state.overlay.network.builtin).toBe(false)
  }

  // 3. 非运行容器绝不打开 kill 确认框
  if (
    state.overlay.kind === "confirmContainerDanger" &&
    state.overlay.action === "kill"
  ) {
    expect(state.overlay.container.state).toBe("running")
  }

  // 4. 提交中弹窗不可直接关闭
  if (
    view.CreateContainerModal.busy &&
    state.overlay.kind === "createContainer"
  ) {
    expect(view.CreateContainerModal.canDismiss).toBe(false)
  }
  if (view.ContainerDangerConfirmDialog.busy) {
    expect(view.ContainerDangerConfirmDialog.canDismiss).toBe(false)
  }

  // 5. 默认 tab 为 containers 时不保留冗余 URL 参数
  if (view.tab === "containers") {
    expect(view.urlTabParamValue).toBeNull()
  } else {
    expect(view.urlTabParamValue).toBe(view.tab)
  }
}

describe("Docker state machine invariants", () => {
  it("无意义事件保持状态引用不变且不触发订阅", () => {
    const store = createDockerStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    expect(store.dispatch({ type: "CLOSE_OVERLAY" })).toBe(before)
    expect(store.dispatch({ type: "SELECT_TAB", tab: "containers" })).toBe(
      before
    )
    expect(
      store.dispatch({ type: "OPEN_CONTAINER_LOGS", containerId: "missing" })
    ).toBe(before)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持不变量且可收敛回空闲态", () => {
    const store = createDockerStore({
      overviewStatus: "ready",
      overview: sample.overview,
      colimaStatus: "ready",
      colima: sample.overview.colima,
      containersStatus: "ready",
      containers: sample.containers,
      imagesStatus: "ready",
      images: sample.images,
      volumesStatus: "ready",
      volumes: sample.volumes,
      networksStatus: "ready",
      networks: sample.networks,
    })

    const runningId = sample.containers[0]?.id ?? "abc1234567890001"
    const stoppedId = sample.containers[1]?.id ?? "def1234567890002"

    const pool: readonly DockerEvent[] = [
      { type: "SELECT_TAB", tab: "overview" },
      { type: "SELECT_TAB", tab: "containers" },
      { type: "SELECT_TAB", tab: "images" },
      { type: "SELECT_TAB", tab: "volumes" },
      { type: "SELECT_TAB", tab: "networks" },
      {
        type: "RUN_CONTAINER_ACTION",
        containerId: stoppedId,
        action: "start",
        requestId: "req_inv_start_0001",
      },
      {
        type: "OPEN_CONTAINER_DANGER",
        containerId: runningId,
        action: "kill",
      },
      {
        type: "OPEN_CONTAINER_DANGER",
        containerId: stoppedId,
        action: "kill",
      },
      {
        type: "OPEN_CONTAINER_DANGER",
        containerId: runningId,
        action: "remove",
      },
      {
        type: "CONFIRM_CONTAINER_DANGER",
        requestId: "req_inv_danger_001",
        force: true,
      },
      { type: "OPEN_CONTAINER_LOGS", containerId: runningId },
      { type: "OPEN_CREATE_CONTAINER" },
      {
        type: "PATCH_CREATE_FORM",
        patch: { image: "alpine:3.20", name: "inv-c" },
      },
      { type: "SUBMIT_CREATE_CONTAINER", requestId: "req_inv_create_001" },
      { type: "OPEN_PULL_IMAGE" },
      { type: "SET_PULL_IMAGE_INPUT", image: "alpine:3.20" },
      { type: "SUBMIT_PULL_IMAGE", requestId: "req_inv_pull_00001" },
      { type: "OPEN_IMAGE_REMOVE", imageId: "sha256:111122223333" },
      { type: "CONFIRM_IMAGE_REMOVE", requestId: "req_inv_img_rm_001" },
      { type: "OPEN_VOLUME_REMOVE", name: "app-data" },
      { type: "OPEN_VOLUME_REMOVE", name: "unused-vol" },
      { type: "CONFIRM_VOLUME_REMOVE", requestId: "req_inv_vol_rm_001" },
      { type: "OPEN_NETWORK_REMOVE", networkId: "net-bridge-01" },
      { type: "OPEN_NETWORK_REMOVE", networkId: "net-custom-02" },
      { type: "CONFIRM_NETWORK_REMOVE", requestId: "req_inv_net_rm_001" },
      { type: "OPEN_COLIMA_CONFIRM", action: "restart" },
      { type: "CONFIRM_COLIMA_ACTION", requestId: "req_inv_colima_001" },
      { type: "DOCKER_ACTION_ACCEPTED", taskId: "task-d-1" },
      { type: "DOCKER_ACTION_ERR", message: "409 conflict" },
      { type: "DOCKER_ACTION_UNKNOWN", message: "lost" },
      { type: "RECONCILE_DOCKER_TASK_OK", message: "ok" },
      { type: "COLIMA_ACTION_ERR", message: "colima busy" },
      { type: "RECONCILE_COLIMA_TASK_OK", message: "colima ok" },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(2026)
    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    store.dispatch({ type: "DOCKER_ACTION_ERR", message: "abort" })
    store.dispatch({ type: "RECONCILE_DOCKER_TASK_OK", message: "reset" })
    store.dispatch({ type: "COLIMA_ACTION_ERR", message: "abort" })
    store.dispatch({ type: "RECONCILE_COLIMA_TASK_OK", message: "reset" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(store.getState().overlay.kind).toBe("none")
    expect(store.getState().dockerAction.kind).toBe("idle")
    expect(store.getState().colimaAction.kind).toBe("idle")
    checkInvariants(store)
  })
})
