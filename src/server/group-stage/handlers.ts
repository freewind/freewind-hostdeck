import { createDomainApp, respondPublicError } from "@server/common/hono"
import type { HostStore } from "@server/hosts/store"
import type { GroupStageSceneDetail } from "@shared/api-contract"
import { groupStageRoutes } from "@shared/api-contract/routes/group-stage"
import { compileGroupStageLines } from "./compiler"
import {
  createDefaultSender,
  GroupStageRunner,
  type GroupStageSender,
} from "./runner"
import { type GroupStageStore, getGroupStageStore } from "./store"

export const createGroupStageApp = (
  hostStore: HostStore,
  injected?: {
    store?: GroupStageStore
    sender?: GroupStageSender
    runner?: GroupStageRunner
  }
) => {
  const store = injected?.store ?? getGroupStageStore()
  const runner =
    injected?.runner ??
    new GroupStageRunner(
      store,
      injected?.sender ?? createDefaultSender(hostStore)
    )

  const buildDetail = (sceneId: string): GroupStageSceneDetail => ({
    scene: store.requireScene(sceneId),
    lines: store.listLines(sceneId),
    run: runner.getRunState(sceneId),
  })

  return createDomainApp()
    .openapi(groupStageRoutes.listGroupStageScenes, (c) => {
      const scenes = store.listScenes().map((scene) => {
        const stats = store.getLineStats(scene.id)
        return {
          ...scene,
          lineCount: stats.lineCount,
          sentCount: stats.sentCount,
          runStatus: runner.getRunState(scene.id).status,
        }
      })
      return c.json({ scenes }, 200)
    })
    .openapi(groupStageRoutes.createGroupStageScene, (c) => {
      try {
        const scene = store.createScene(c.req.valid("json"))
        return c.json(buildDetail(scene.id), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.getGroupStageScene, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.updateGroupStageScene, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        store.updateScene(sceneId, c.req.valid("json"))
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.deleteGroupStageScene, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        if (runner.isRunning(sceneId)) {
          return c.json({ message: "请先停止正在运行的演练再删除场景" }, 409)
        }
        store.deleteScene(sceneId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.compileGroupStageScript, async (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        const body = c.req.valid("json")
        if (runner.isRunning(sceneId)) {
          return c.json({ message: "演练运行中，请先停止再重新生成剧本" }, 409)
        }
        const scene = store.updateScene(sceneId, {
          ...(body.rawMaterial !== undefined
            ? { rawMaterial: body.rawMaterial }
            : {}),
          ...(body.styleNotes !== undefined
            ? { styleNotes: body.styleNotes }
            : {}),
          ...(body.pacing !== undefined ? { pacing: body.pacing } : {}),
          ...(body.targetTurns !== undefined
            ? { targetTurns: body.targetTurns }
            : {}),
          ...(body.providerId !== undefined
            ? { providerId: body.providerId }
            : {}),
          ...(body.modelId !== undefined ? { modelId: body.modelId } : {}),
          ...(body.thinkingLevel !== undefined
            ? { thinkingLevel: body.thinkingLevel }
            : {}),
          ...(body.slots !== undefined ? { slots: body.slots } : {}),
        })
        const existingLines = store.listLines(sceneId)
        const drafts = await compileGroupStageLines({
          scene,
          existingLines,
          mode: body.mode,
          hostStore,
        })
        store.replaceOrAppendCompiledLines(sceneId, body.mode, drafts)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.addGroupStageLine, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        store.addLine(sceneId, c.req.valid("json"))
        return c.json(buildDetail(sceneId), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.reorderGroupStageLines, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        if (runner.isRunning(sceneId)) {
          return c.json({ message: "演练运行中，请先暂停再调整顺序" }, 409)
        }
        store.reorderLines(sceneId, c.req.valid("json").lineIds)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.updateGroupStageLine, (c) => {
      try {
        const { sceneId, lineId } = c.req.valid("param")
        store.updateLine(sceneId, lineId, c.req.valid("json"))
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.deleteGroupStageLine, (c) => {
      try {
        const { sceneId, lineId } = c.req.valid("param")
        store.deleteLine(sceneId, lineId)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.runGroupStageSingleLine, async (c) => {
      try {
        const { sceneId, lineId } = c.req.valid("param")
        const { dryRun } = c.req.valid("json")
        await runner.runSingleLine(sceneId, lineId, dryRun)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.startGroupStageRun, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        const { dryRun } = c.req.valid("json")
        runner.start(sceneId, dryRun)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.pauseGroupStageRun, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        runner.pause(sceneId)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.resumeGroupStageRun, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        runner.resume(sceneId)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.stopGroupStageRun, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        runner.stop(sceneId)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(groupStageRoutes.resetGroupStageRun, (c) => {
      try {
        const { sceneId } = c.req.valid("param")
        runner.reset(sceneId)
        return c.json(buildDetail(sceneId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}
