import { randomUUID } from "node:crypto"
import { sendAndroidQqMessage } from "@server/android-qq/service"
import { PublicOperationError } from "@server/common/public-error"
import { fetchHostWithRelay } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import { sendLinuxQqMessage } from "@server/linux-qq/service"
import { sendNapcatChatMessage } from "@server/napcat/service"
import { pushNotification } from "@server/notifications/service"
import type {
  GroupStageLine,
  GroupStageRunLog,
  GroupStageRunState,
  GroupStageScene,
  GroupStageSlot,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"
import type { GroupStageStore } from "./store"

const MAX_LOGS = 80
const TICK_MS = 250

type InternalRun = {
  status: GroupStageRunState["status"]
  dryRun: boolean
  activeLineId: string | null
  nextSendAt: number | null
  startedAt: number | null
  finishedAt: number | null
  error: string | null
  logs: GroupStageRunLog[]
  stopRequested: boolean
  pauseRequested: boolean
  manualReleasedLineId: string | null
  loopPromise: Promise<void> | null
}

const createEmptyRun = (): InternalRun => ({
  status: "idle",
  dryRun: false,
  activeLineId: null,
  nextSendAt: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  logs: [],
  stopRequested: false,
  pauseRequested: false,
  manualReleasedLineId: null,
  loopPromise: null,
})

const toPublicRun = (run: InternalRun): GroupStageRunState => ({
  status: run.status,
  dryRun: run.dryRun,
  activeLineId: run.activeLineId,
  nextSendAt: run.nextSendAt,
  startedAt: run.startedAt,
  finishedAt: run.finishedAt,
  error: run.error,
  logs: [...run.logs],
})

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

class UnknownDeliveryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UnknownDeliveryError"
  }
}

export type GroupStageSender = (input: {
  scene: GroupStageScene
  slot: GroupStageSlot
  line: GroupStageLine
  dryRun: boolean
}) => Promise<void>

export const createDefaultSender =
  (hostStore: HostStore): GroupStageSender =>
  async ({ scene, slot, line, dryRun }) => {
    if (dryRun) {
      await sleep(300)
      return
    }
    if (slot.kind === "android") {
      const targetGroupCode =
        slot.targetIdOverride.trim() || scene.targetGroupId.trim() || undefined
      const targetName = scene.targetGroupName.trim() || undefined
      await sendAndroidQqMessage({
        serial: slot.serial,
        text: line.text,
        targetGroupCode,
        targetName,
        autoSwitch: true,
      })
      return
    }

    if (slot.kind === "linux-qq") {
      const target =
        slot.targetIdOverride.trim() || scene.targetGroupName.trim()
      if (!target) {
        throw new PublicOperationError(
          409,
          `Linux QQ「${line.speakerLabel}」缺少目标群/联系人名称，请在「素材与演员」中填写目标群名称`
        )
      }
      if (slot.hostId === LOCAL_HOST_ID) {
        await sendLinuxQqMessage(slot.instanceName, {
          kind: "text",
          target,
          text: line.text,
          autoOpen: true,
        })
        return
      }
      const host = hostStore.getRemoteHostById(slot.hostId)
      if (!host) {
        throw new PublicOperationError(
          404,
          `目标主机不存在：${slot.hostLabel} (${slot.hostId})`
        )
      }
      const path = ApiPath.linuxQqSend.replace(
        ":name",
        encodeURIComponent(slot.instanceName)
      )
      const targetUrl = buildProxyTargetUrl(host.host, host.port, path)
      let response: Response
      try {
        const result = await fetchHostWithRelay(hostStore, targetUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "text",
            target,
            text: line.text,
            autoOpen: true,
          }),
          timeoutMs: 30_000,
        })
        response = result.response
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        throw new UnknownDeliveryError(
          `发送超时或网络中断，结果未知，请先查看群聊确认是否已发出：${detail}`
        )
      }
      if (!response.ok) {
        let detail = `HTTP ${response.status}`
        try {
          const body = (await response.json()) as { message?: string }
          if (body?.message) detail = `${detail}: ${body.message}`
        } catch {
          // 忽略非 JSON 错误体
        }
        throw new Error(`远端 Linux QQ 发送失败（${detail}）`)
      }
      return
    }

    const targetId = slot.targetIdOverride.trim() || scene.targetGroupId.trim()
    if (!/^\d+$/.test(targetId)) {
      throw new PublicOperationError(
        409,
        `机器人「${line.speakerLabel}」缺少有效目标群号，请在「素材与演员」中填写 NapCat 群号`
      )
    }

    if (slot.hostId === LOCAL_HOST_ID) {
      await sendNapcatChatMessage(
        { type: "group", targetId, message: line.text },
        undefined,
        slot.instanceName
      )
      return
    }

    const host = hostStore.getRemoteHostById(slot.hostId)
    if (!host) {
      throw new PublicOperationError(
        404,
        `目标主机不存在：${slot.hostLabel} (${slot.hostId})`
      )
    }
    const path = `${ApiPath.napcatMessages}?instance=${encodeURIComponent(slot.instanceName)}`
    const targetUrl = buildProxyTargetUrl(host.host, host.port, path)
    let response: Response
    try {
      const result = await fetchHostWithRelay(hostStore, targetUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "group",
          targetId,
          message: line.text,
        }),
        timeoutMs: 20_000,
      })
      response = result.response
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new UnknownDeliveryError(
        `发送超时或网络中断，结果未知，请先查看群聊确认是否已发出：${detail}`
      )
    }
    if (!response.ok) {
      let detail = `HTTP ${response.status}`
      try {
        const body = (await response.json()) as { message?: string }
        if (body?.message) detail = `${detail}: ${body.message}`
      } catch {
        // 忽略非 JSON 错误体
      }
      throw new Error(`远端机器人发送失败（${detail}）`)
    }
  }

export class GroupStageRunner {
  private readonly runs = new Map<string, InternalRun>()

  constructor(
    private readonly store: GroupStageStore,
    private readonly sender: GroupStageSender
  ) {}

  getRunState(sceneId: string): GroupStageRunState {
    return toPublicRun(this.ensureRun(sceneId))
  }

  isRunning(sceneId: string): boolean {
    const status = this.ensureRun(sceneId).status
    return status === "running"
  }

  start(sceneId: string, dryRun: boolean): GroupStageRunState {
    this.store.requireScene(sceneId)
    const run = this.ensureRun(sceneId)
    if (run.status === "running") {
      throw new PublicOperationError(409, "当前场景正在运行中")
    }
    const pending = this.store
      .listLines(sceneId)
      .filter((line) => line.status === "pending" || line.status === "waiting")
    if (pending.length === 0) {
      throw new PublicOperationError(
        409,
        "没有待发送的台词，请先生成剧本或点重置"
      )
    }

    run.status = "running"
    run.dryRun = dryRun
    run.activeLineId = null
    run.nextSendAt = null
    run.startedAt = Date.now()
    run.finishedAt = null
    run.error = null
    run.stopRequested = false
    run.pauseRequested = false
    run.manualReleasedLineId = null
    this.appendLog(
      run,
      "info",
      null,
      null,
      dryRun ? "开始预演剧本（不会真实发送到 QQ 群）" : "开始自动执行剧本"
    )
    run.loopPromise = this.runLoop(sceneId, run).finally(() => {
      run.loopPromise = null
    })
    return toPublicRun(run)
  }

  pause(sceneId: string): GroupStageRunState {
    this.store.requireScene(sceneId)
    const run = this.ensureRun(sceneId)
    if (run.status === "running") {
      run.pauseRequested = true
      run.nextSendAt = null
      run.status = "paused"
      this.appendLog(run, "warn", run.activeLineId, null, "已暂停演练")
    }
    return toPublicRun(run)
  }

  resume(sceneId: string): GroupStageRunState {
    this.store.requireScene(sceneId)
    const run = this.ensureRun(sceneId)
    if (run.status !== "paused") {
      throw new PublicOperationError(409, "当前场景未处于暂停状态")
    }
    run.status = "running"
    run.pauseRequested = false
    run.stopRequested = false
    run.error = null
    if (run.activeLineId) {
      run.manualReleasedLineId = run.activeLineId
    }
    this.appendLog(run, "info", run.activeLineId, null, "继续演练")
    if (!run.loopPromise) {
      run.loopPromise = this.runLoop(sceneId, run).finally(() => {
        run.loopPromise = null
      })
    }
    return toPublicRun(run)
  }

  stop(sceneId: string): GroupStageRunState {
    this.store.requireScene(sceneId)
    const run = this.ensureRun(sceneId)
    if (run.status === "running" || run.status === "paused") {
      run.stopRequested = true
      run.pauseRequested = false
      run.nextSendAt = null
      run.status = "stopped"
      run.finishedAt = Date.now()
      if (run.activeLineId) {
        const line = this.store.requireLine(sceneId, run.activeLineId)
        if (line.status === "waiting") {
          this.store.setLineExecutionState(sceneId, line.id, {
            status: "pending",
            sentAt: null,
            error: null,
          })
        }
      }
      run.activeLineId = null
      this.appendLog(run, "warn", null, null, "已停止演练")
    }
    return toPublicRun(run)
  }

  reset(sceneId: string): GroupStageRunState {
    const run = this.ensureRun(sceneId)
    if (run.status === "running") {
      throw new PublicOperationError(409, "请先暂停或停止当前演练再重置")
    }
    this.store.resetLines(sceneId)
    Object.assign(run, createEmptyRun())
    return toPublicRun(run)
  }

  async runSingleLine(
    sceneId: string,
    lineId: string,
    dryRun: boolean
  ): Promise<GroupStageRunState> {
    const scene = this.store.requireScene(sceneId)
    const line = this.store.requireLine(sceneId, lineId)
    const run = this.ensureRun(sceneId)
    if (run.status === "running") {
      throw new PublicOperationError(409, "自动演练运行中，请先暂停再单句发送")
    }
    run.dryRun = dryRun
    run.activeLineId = line.id
    await this.deliverOne(scene, line, run, dryRun)
    run.activeLineId = null
    return toPublicRun(run)
  }

  private async runLoop(sceneId: string, run: InternalRun): Promise<void> {
    while (!run.stopRequested && !run.pauseRequested) {
      const scene = this.store.getScene(sceneId)
      if (!scene) break
      const lines = this.store.listLines(sceneId)
      const nextLine = lines.find(
        (line) => line.status === "pending" || line.status === "waiting"
      )
      if (!nextLine) {
        run.status = "completed"
        run.activeLineId = null
        run.nextSendAt = null
        run.finishedAt = Date.now()
        this.appendLog(run, "info", null, null, "剧本全部台词已执行完成")
        return
      }

      run.activeLineId = nextLine.id
      this.store.setLineExecutionState(sceneId, nextLine.id, {
        status: "waiting",
        sentAt: null,
        error: null,
      })

      if (
        nextLine.trigger === "manual" &&
        run.manualReleasedLineId !== nextLine.id
      ) {
        run.pauseRequested = true
        run.status = "paused"
        run.nextSendAt = null
        this.appendLog(
          run,
          "warn",
          nextLine.id,
          nextLine.speakerLabel,
          "等待手动放行（点击「继续」发送本句）"
        )
        pushNotification({
          level: "warn",
          source: "group-stage",
          title: `群聊编排等待确认：${scene.name}`,
          message: `轮到「${nextLine.speakerLabel}」发言，请确认后点击「继续」放行。`,
          detail: nextLine.text,
        })
        return
      }
      run.manualReleasedLineId = null

      const waitMs = run.dryRun
        ? Math.min(nextLine.delaySec, 2) * 1000
        : nextLine.delaySec * 1000
      if (waitMs > 0) {
        run.nextSendAt = Date.now() + waitMs
        while (Date.now() < run.nextSendAt) {
          if (run.stopRequested || run.pauseRequested) {
            run.nextSendAt = null
            if (run.stopRequested) {
              this.store.setLineExecutionState(sceneId, nextLine.id, {
                status: "pending",
                sentAt: null,
                error: null,
              })
            }
            return
          }
          await sleep(
            Math.min(TICK_MS, Math.max(20, run.nextSendAt - Date.now()))
          )
        }
        run.nextSendAt = null
      }

      if (run.stopRequested || run.pauseRequested) return

      const ok = await this.deliverOne(scene, nextLine, run, run.dryRun)
      if (!ok) {
        run.status = "failed"
        run.finishedAt = Date.now()
        return
      }
    }
  }

  private async deliverOne(
    scene: GroupStageScene,
    line: GroupStageLine,
    run: InternalRun,
    dryRun: boolean
  ): Promise<boolean> {
    const slot = scene.slots.find((item) => item.id === line.slotId)
    if (!slot) {
      const msg = `找不到发言人对应的参演端（${line.speakerLabel}）`
      this.store.setLineExecutionState(scene.id, line.id, {
        status: "failed",
        error: msg,
      })
      run.error = msg
      this.appendLog(run, "error", line.id, line.speakerLabel, msg)
      pushNotification({
        level: "error",
        source: "group-stage",
        title: `群聊编排已停下：${scene.name}`,
        message: `${line.speakerLabel}：${msg}`,
        detail: line.text,
      })
      return false
    }

    this.store.setLineExecutionState(scene.id, line.id, {
      status: "sending",
      sentAt: null,
      error: null,
    })

    try {
      await this.sender({ scene, slot, line, dryRun })
      this.store.setLineExecutionState(scene.id, line.id, {
        status: "sent",
        sentAt: Date.now(),
        error: null,
      })
      this.appendLog(
        run,
        "info",
        line.id,
        line.speakerLabel,
        dryRun ? `预演：${line.text}` : `已发送：${line.text}`
      )
      return true
    } catch (error) {
      const isUnknown = error instanceof UnknownDeliveryError
      const msg = error instanceof Error ? error.message : String(error)
      this.store.setLineExecutionState(scene.id, line.id, {
        status: isUnknown ? "unknown" : "failed",
        sentAt: null,
        error: msg,
      })
      run.error = msg
      this.appendLog(run, "error", line.id, line.speakerLabel, msg)
      pushNotification({
        level: "error",
        source: "group-stage",
        title: `群聊编排已停下：${scene.name}`,
        message: `${line.speakerLabel}：${msg}`,
        detail: line.text,
      })
      return false
    }
  }

  private ensureRun(sceneId: string): InternalRun {
    let run = this.runs.get(sceneId)
    if (!run) {
      run = createEmptyRun()
      this.runs.set(sceneId, run)
    }
    return run
  }

  private appendLog(
    run: InternalRun,
    level: GroupStageRunLog["level"],
    lineId: string | null,
    speakerLabel: string | null,
    message: string
  ): void {
    run.logs.push({
      id: randomUUID().slice(0, 8),
      ts: Date.now(),
      level,
      lineId,
      speakerLabel,
      message,
    })
    if (run.logs.length > MAX_LOGS) {
      run.logs.splice(0, run.logs.length - MAX_LOGS)
    }
  }
}
