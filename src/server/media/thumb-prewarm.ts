import type { FreewindFsIndexClient } from "@server/fs-index/client"
import type { MediaThumbPrewarmStatus } from "@shared/api-contract"
import { listMediaItemsFromIndex } from "./scanner"
import type { MediaStore } from "./store"
import { isAbortError } from "./thumb-queue"
import {
  generateThumbFile,
  hasThumbCacheFile,
  isThumbQueueBusy,
  waitThumbQueueIdle,
} from "./transfer"

const PREWARM_PACE_MS = 15

const sleepAbortable = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("aborted"))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error("aborted"))
    }
    signal.addEventListener("abort", onAbort, { once: true })
  })

let currentController: AbortController | null = null
let currentStatus: MediaThumbPrewarmStatus = {
  running: false,
  thumbSize: 320,
  total: 0,
  done: 0,
  generated: 0,
  skipped: 0,
  failed: 0,
}

export const getThumbPrewarmStatus = (
  store: MediaStore
): MediaThumbPrewarmStatus => ({
  ...currentStatus,
  thumbSize: currentStatus.running
    ? currentStatus.thumbSize
    : store.getThumbSize(),
})

export const stopThumbPrewarm = (
  store: MediaStore
): MediaThumbPrewarmStatus => {
  if (currentController) {
    currentController.abort()
    currentController = null
  }
  currentStatus = {
    ...currentStatus,
    running: false,
    thumbSize: store.getThumbSize(),
  }
  return getThumbPrewarmStatus(store)
}

/**
 * 后台低优先级单并发缩略图预热：
 * - 逐张检查缓存，已存在直接跳过；
 * - 发现实时浏览缩略图队列繁忙时主动礼让，等待实时请求空闲后再继续；
 * - 每新生成一张停顿 15ms，避免在 2 核软路由或本机上抢占 CPU/磁盘 IO。
 */
export const startThumbPrewarm = (
  store: MediaStore,
  fsIndex?: FreewindFsIndexClient
): MediaThumbPrewarmStatus => {
  if (currentController) {
    currentController.abort()
  }
  const controller = new AbortController()
  currentController = controller
  const maxEdge = store.getThumbSize()

  currentStatus = {
    running: true,
    thumbSize: maxEdge,
    total: 0,
    done: 0,
    generated: 0,
    skipped: 0,
    failed: 0,
  }

  void (async () => {
    try {
      const { items } = await listMediaItemsFromIndex(store, { fsIndex })
      if (controller.signal.aborted) return

      const targets = items.filter(
        (item) => item.kind === "photos" || item.kind === "videos"
      )
      currentStatus = {
        ...currentStatus,
        total: targets.length,
      }

      for (const item of targets) {
        if (controller.signal.aborted) break

        if (hasThumbCacheFile(item.kind, item.path, item.mtimeMs, maxEdge)) {
          currentStatus = {
            ...currentStatus,
            done: currentStatus.done + 1,
            skipped: currentStatus.skipped + 1,
          }
          continue
        }

        // 实时浏览请求优先：队列不空闲时礼让等待。
        if (isThumbQueueBusy()) {
          await waitThumbQueueIdle(controller.signal)
        }
        if (controller.signal.aborted) break

        try {
          const created = await generateThumbFile(
            item.kind,
            item.path,
            item.mtimeMs,
            {
              maxEdge,
              signal: controller.signal,
            }
          )
          currentStatus = {
            ...currentStatus,
            done: currentStatus.done + 1,
            generated: currentStatus.generated + (created ? 1 : 0),
            failed: currentStatus.failed + (created ? 0 : 1),
          }
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) break
          currentStatus = {
            ...currentStatus,
            done: currentStatus.done + 1,
            failed: currentStatus.failed + 1,
          }
        }

        if (controller.signal.aborted) break
        await sleepAbortable(PREWARM_PACE_MS, controller.signal)
      }
    } catch {
      // 取消或索引暂不可用时静默结束本轮预热
    } finally {
      if (currentController === controller) {
        currentController = null
        currentStatus = {
          ...currentStatus,
          running: false,
        }
      }
    }
  })()

  return getThumbPrewarmStatus(store)
}
