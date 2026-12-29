import { createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import type { HostStore } from "@server/hosts/store"
import { fileSyncRoutes } from "@shared/api-contract/routes/file-sync"
import { archiveLocalExtras, previewFileSyncSpace } from "./engine"
import type { FileSyncRuntime } from "./scheduler"

export const createFileSyncApp = (
  runtime: FileSyncRuntime,
  hostStore: HostStore
) =>
  createDomainApp()
    .openapi(fileSyncRoutes.listSpaces, (c) => {
      try {
        const spaces = runtime.store.listSpaces().map((space) => ({
          space,
          activeRun: runtime.getActiveRun(space.id),
          latestRun: runtime.store.getLatestRun(space.id),
        }))
        return c.json({ spaces, checkedAt: Date.now() }, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(fileSyncRoutes.createSpace, (c) => {
      try {
        const body = c.req.valid("json")
        const created = runtime.store.createSpace(body)
        return c.json(created, 201)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 400) return c.json(mapped.body, 400)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(fileSyncRoutes.updateSpace, (c) => {
      try {
        const { spaceId } = c.req.valid("param")
        if (runtime.isRunning(spaceId)) {
          return c.json({ message: "同步正在进行中，请等待完成或先停止" }, 409)
        }
        const body = c.req.valid("json")
        const updated = runtime.store.updateSpace(spaceId, body)
        return c.json(updated, 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 400) return c.json(mapped.body, 400)
        if (mapped.status === 404) return c.json(mapped.body, 404)
        if (mapped.status === 409) return c.json(mapped.body, 409)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(fileSyncRoutes.deleteSpace, (c) => {
      try {
        const { spaceId } = c.req.valid("param")
        if (runtime.isRunning(spaceId)) {
          return c.json(
            { message: "同步正在进行中，请先停止后再删除空间" },
            409
          )
        }
        const deleted = runtime.store.deleteSpace(spaceId)
        if (!deleted) {
          return c.json({ message: "未找到对应的同步空间" }, 404)
        }
        return c.json({ message: "已删除同步空间（硬盘文件未删除）" }, 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 404) return c.json(mapped.body, 404)
        if (mapped.status === 409) return c.json(mapped.body, 409)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(fileSyncRoutes.previewSpace, async (c) => {
      try {
        const { spaceId } = c.req.valid("param")
        const space = runtime.store.getSpace(spaceId)
        if (!space) {
          return c.json({ message: "未找到对应的同步空间" }, 404)
        }
        let targetId: string | undefined
        try {
          const body = c.req.valid("json")
          targetId = body?.targetId
        } catch {
          targetId = undefined
        }
        const preview = await previewFileSyncSpace({
          hostStore,
          space,
          targetId,
          signal: c.req.raw.signal,
        })
        return c.json(preview, 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 404) return c.json(mapped.body, 404)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(fileSyncRoutes.runSpace, (c) => {
      try {
        const { spaceId } = c.req.valid("param")
        const space = runtime.store.getSpace(spaceId)
        if (!space) {
          return c.json({ message: "未找到对应的同步空间" }, 404)
        }
        let targetId: string | undefined
        try {
          const body = c.req.valid("json")
          targetId = body?.targetId
        } catch {
          targetId = undefined
        }
        const run = runtime.triggerRun({
          space,
          trigger: "manual",
          targetId,
        })
        return c.json(run, 202)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 404) return c.json(mapped.body, 404)
        if (mapped.status === 409) return c.json(mapped.body, 409)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(fileSyncRoutes.cancelSpaceRun, (c) => {
      try {
        const { spaceId } = c.req.valid("param")
        const stopped = runtime.cancelRun(spaceId)
        if (!stopped) {
          return c.json({ message: "当前没有运行中的同步任务" }, 404)
        }
        return c.json({ message: "已发送停止信号" }, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(fileSyncRoutes.listRuns, (c) => {
      try {
        const { spaceId } = c.req.valid("param")
        const space = runtime.store.getSpace(spaceId)
        if (!space) {
          return c.json({ message: "未找到对应的同步空间" }, 404)
        }
        return c.json({ runs: runtime.store.listRuns(spaceId) }, 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 404) return c.json(mapped.body, 404)
        return c.json(mapped.body, 500)
      }
    })
    .openapi(fileSyncRoutes.archiveExtras, async (c) => {
      try {
        const body = c.req.valid("json")
        const result = await archiveLocalExtras(body)
        return c.json(result, 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        if (mapped.status === 400) return c.json(mapped.body, 400)
        return c.json(mapped.body, 500)
      }
    })
