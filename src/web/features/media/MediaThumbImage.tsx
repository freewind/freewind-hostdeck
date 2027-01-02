import { Spinner } from "@freewind-ui/primitives/spinner"
import { useMediaThumbPaused, useMediaThumbState } from "./thumbLoader"

type MediaThumbImageProps = {
  url: string
  alt: string
  className?: string
  ignoreScrollPause?: boolean
}

export const MediaThumbImage = ({
  url,
  alt,
  className,
  ignoreScrollPause = false,
}: MediaThumbImageProps) => {
  const scrollPaused = useMediaThumbPaused()
  const { src, loading } = useMediaThumbState(url, {
    paused: ignoreScrollPause ? false : scrollPaused,
  })

  if (!src) {
    return (
      <div
        aria-hidden="true"
        className="flex size-full items-center justify-center bg-subtle/40"
      >
        {loading ? (
          <Spinner className="size-4 text-muted-foreground/60" />
        ) : null}
      </div>
    )
  }

  return <img src={src} alt={alt} decoding="async" className={className} />
}
