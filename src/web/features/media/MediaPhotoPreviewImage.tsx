import { useCallback, useEffect, useSyncExternalStore } from "react"
import {
  MediaThumbLoader,
  mediaThumbLoader,
  useMediaThumbSrc,
} from "./thumbLoader"

/**
 * 原图预览专用 loader：
 * - 独立于缩略图队列（concurrency=2，Fetch Priority = high），切图/关闭时立即 abort 未下完的原图；
 * - 保留最近 10 张原图的 ObjectURL，只在 LRU 淘汰时 revoke，避免组件重挂载或二次点开同一张图时引用到已回收的死 blob URL。
 */
export const mediaOriginalLoader = new MediaThumbLoader({
  concurrency: 2,
  maxCacheSize: 10,
  priority: "high",
})

const useMediaOriginalSrc = (url: string): string | null => {
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      mediaOriginalLoader.subscribe(url, onStoreChange),
    [url]
  )
  const getSnapshot = useCallback(
    () => mediaOriginalLoader.getCached(url),
    [url]
  )
  const src = useSyncExternalStore(subscribe, getSnapshot, () => null)

  useEffect(() => {
    if (src) return
    const task = mediaOriginalLoader.load(url)
    return () => {
      task.cancel()
    }
  }, [src, url])

  return src
}

type MediaPhotoPreviewImageProps = {
  thumbUrl: string
  originalUrl: string
  alt: string
  zoomed: boolean
}

/**
 * 大图渐进预览：
 * 1. 点开瞬间先显示缩略图（命中前端内存缓存时零白屏）；
 * 2. 后台静默下载原图并无缝切换；
 * 3. 快速切换上一张/下一张或关闭弹窗时立刻 abort 上一张未下完的原图，避免占满带宽。
 */
export const MediaPhotoPreviewImage = ({
  thumbUrl,
  originalUrl,
  alt,
  zoomed,
}: MediaPhotoPreviewImageProps) => {
  const thumbSrc = useMediaThumbSrc(thumbUrl, { paused: false })
  const originalSrc = useMediaOriginalSrc(originalUrl)

  // 原图下载期间暂停后台网格缩略图拉取，把浏览器连接与带宽全部让给当前大图。
  useEffect(() => {
    if (originalSrc) return
    mediaThumbLoader.suspend()
    return () => {
      mediaThumbLoader.resume()
    }
  }, [originalSrc])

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
