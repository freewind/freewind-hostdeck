import { logduck } from "@web/lib/logduck"
import { useCallback, useEffect, useSyncExternalStore } from "react"
import {
  MediaThumbLoader,
  mediaThumbLoader,
  useMediaThumbSrc,
} from "./thumbLoader"

const ORIGINAL_PREVIEW_BUDGET_MS = 1000

const fetchOriginalWithTelemetry = async (
  url: string,
  signal: AbortSignal
): Promise<string | null> => {
  const traceId = logduck.newTraceId()
  const startedAt = performance.now()
  const thumbActive = mediaThumbLoader.activeCount
  const thumbPending = mediaThumbLoader.pendingCount
  let headersMs: number | null = null
  let status = 0
  let cacheControl: string | null = null
  let contentLength: number | null = null

  try {
    const init: RequestInit & { priority?: "high" | "low" | "auto" } = {
      signal,
      credentials: "same-origin",
      priority: "high",
      headers: {
        "X-Trace-Id": traceId,
      },
    }
    const response = await fetch(url, init)
    headersMs = Math.round(performance.now() - startedAt)
    status = response.status
    cacheControl = response.headers.get("cache-control")
    const rawLen = response.headers.get("content-length")
    contentLength = rawLen !== null ? Number(rawLen) : null

    if (!response.ok) {
      logduck.warn("原图加载失败", {
        tag: "media-original",
        traceId,
        durationMs: headersMs,
        extra: {
          status,
          headers_ms: headersMs,
          thumb_active: thumbActive,
          thumb_pending: thumbPending,
        },
      })
      return null
    }

    const blob = await response.blob()
    const totalMs = Math.round(performance.now() - startedAt)
    const downloadMs = Math.max(0, totalMs - headersMs)
    const aborted = signal.aborted
    const level =
      !aborted && totalMs > ORIGINAL_PREVIEW_BUDGET_MS ? "warn" : "info"
    logduck[level](aborted ? "原图下载已取消" : "原图加载完成", {
      tag: "media-original",
      traceId,
      durationMs: totalMs,
      extra: {
        status,
        headers_ms: headersMs,
        download_ms: downloadMs,
        bytes: blob.size,
        content_length: contentLength,
        cache_control: cacheControl,
        aborted,
        thumb_active: thumbActive,
        thumb_pending: thumbPending,
        budget_ms: ORIGINAL_PREVIEW_BUDGET_MS,
      },
    })
    if (aborted) return null
    return URL.createObjectURL(blob)
  } catch (error) {
    const totalMs = Math.round(performance.now() - startedAt)
    const aborted = signal.aborted
    logduck[aborted ? "info" : "warn"](
      aborted ? "原图下载已中止" : "原图加载异常",
      {
        tag: "media-original",
        traceId,
        durationMs: totalMs,
        extra: {
          status,
          headers_ms: headersMs,
          aborted,
          thumb_active: thumbActive,
          thumb_pending: thumbPending,
          error: error instanceof Error ? error.message : String(error),
        },
      }
    )
    return null
  }
}

/**
 * 原图预览专用 loader：
 * - 独立于缩略图队列（concurrency=2，Fetch Priority = high），切图/关闭时立即 abort 未下完的原图；
 * - 保留最近 10 张原图的 ObjectURL，只在 LRU 淘汰时 revoke，避免组件重挂载或二次点开同一张图时引用到已回收的死 blob URL。
 */
export const mediaOriginalLoader = new MediaThumbLoader({
  concurrency: 2,
  maxCacheSize: 10,
  priority: "high",
  fetcher: fetchOriginalWithTelemetry,
})

type MediaPhotoPreviewImageProps = {
  thumbUrl: string
  originalUrl: string
  alt: string
  zoomed: boolean
}

/**
 * 大图渐进预览：
 * 1. 点开瞬间先显示缩略图（命中前端内存缓存时零白屏）；
 * 2. 原图下载期间立即中止并暂缓在飞的缩略图请求，把连接和带宽让给当前大图；
 * 3. 快速切换上一张/下一张或关闭弹窗时立刻 abort 上一张未下完的原图，避免占满带宽。
 */
export const MediaPhotoPreviewImage = ({
  thumbUrl,
  originalUrl,
  alt,
  zoomed,
}: MediaPhotoPreviewImageProps) => {
  const subscribeOriginal = useCallback(
    (onStoreChange: () => void) =>
      mediaOriginalLoader.subscribe(originalUrl, onStoreChange),
    [originalUrl]
  )
  const getOriginalSnapshot = useCallback(
    () => mediaOriginalLoader.getCached(originalUrl),
    [originalUrl]
  )
  const originalSrc = useSyncExternalStore(
    subscribeOriginal,
    getOriginalSnapshot,
    () => null
  )

  // 原图下载期间立即暂停并中止在飞的缩略图请求，把浏览器连接与后端资源全部让给当前大图。
  useEffect(() => {
    if (originalSrc) return
    mediaThumbLoader.suspend()
    return () => {
      mediaThumbLoader.resume()
    }
  }, [originalSrc])

  // 在 suspend 之后再发起原图请求，避免与尚未中止的缩略图抢占 HTTP/1.1 连接槽位。
  useEffect(() => {
    if (originalSrc) return
    const task = mediaOriginalLoader.load(originalUrl)
    return () => {
      task.cancel()
    }
  }, [originalSrc, originalUrl])

  // 缩略图已命中内存缓存时会同步返回零白屏垫底；未命中且原图仍在加载时不额外抢占连接。
  const thumbSrc = useMediaThumbSrc(thumbUrl, { paused: !originalSrc })

  const displaySrc = originalSrc ?? thumbSrc
  const loadingOriginal = !originalSrc
  const imgClassName = zoomed
    ? "h-auto w-full max-h-none max-w-none cursor-zoom-out"
    : "max-h-[68vh] max-w-full cursor-zoom-in object-contain"

  return (
    <div className="relative flex items-center justify-center">
      {displaySrc ? (
        <img
          src={displaySrc}
          alt={alt}
          decoding="async"
          className={
            originalSrc
              ? imgClassName
              : `${imgClassName} min-h-48 min-w-48 object-contain`
          }
        />
      ) : (
        <div aria-hidden="true" className="h-64 w-64 rounded bg-white/5" />
      )}
      {loadingOriginal ? (
        <span className="pointer-events-none absolute right-2 bottom-2 rounded bg-black/65 px-2 py-0.5 text-[11px] text-white/85">
          正在加载原图…
        </span>
      ) : null}
    </div>
  )
}
