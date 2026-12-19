import {
  type MediaItem,
  type MediaItemDetails,
  type MediaVideoSamplesBody,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  generateMediaVideoSamples,
  mediaStreamUrl,
  mediaThumbUrl,
  queryMediaItemsBatch,
} from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import {
  clampGridColumns,
  formatDurationSec,
  MEDIA_GRID_LIMITS,
  MEDIA_KIND_LABELS,
  type MediaKind,
  type MediaPlayMode,
  nextPlayIndex,
} from "@shared/media"
import { mediaVideoSamplesTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Button } from "@web/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@web/components/ui/dialog"
import { Progress } from "@web/components/ui/progress"
import { Spinner } from "@web/components/ui/spinner"
import { fsIndexKeys } from "@web/features/fs-index/queries"
import {
  MediaDeleteDialog,
  MediaDeleteDirectoryDialog,
} from "@web/features/media/MediaDeleteDialog"
import {
  isMediaItemInDir,
  normalizeMediaDirPath,
} from "@web/features/media/MediaDirectoryTreePicker"
import { MediaFolderManagerDialog } from "@web/features/media/MediaFolderManagerDialog"
import { MediaGridCard } from "@web/features/media/MediaGridCard"
import { MediaListRow } from "@web/features/media/MediaListRow"
import { MediaPhotoPreviewImage } from "@web/features/media/MediaPhotoPreviewImage"
import { MediaSampleGroupsView } from "@web/features/media/MediaSampleGroupsView"
import { MediaThumbImage } from "@web/features/media/MediaThumbImage"
import {
  type MediaSortBy,
  MediaToolbar,
  type MediaViewMode,
} from "@web/features/media/MediaToolbar"
import { MediaVideoSamplesDialog } from "@web/features/media/MediaVideoSamplesDialog"
import {
  formatMediaRelativeDir,
  groupMediaByDirectory,
  sortMediaItems,
} from "@web/features/media/mediaHelpers"
import {
  mediaKeys,
  useDeleteMediaDirectory,
  useDeleteMediaItems,
  useMediaLibraryQuery,
  useMediaSamplesMapQuery,
  useMediaTrashQuery,
  useMediaUpload,
  useScanMediaLibrary,
  useSetMediaFavorites,
  useSetMediaTrashed,
  useStartMediaThumbsPrewarm,
} from "@web/features/media/queries"
import { useMediaSelection } from "@web/features/media/useMediaSelection"
import {
  type MediaDirectoryGroup,
  VirtualMediaDirectoryGrid,
  VirtualMediaDirectoryList,
  VirtualMediaGrid,
  VirtualMediaList,
} from "@web/features/media/VirtualMediaView"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  Heart,
  Images,
  ListOrdered,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

const STORAGE_KEY = "media.grid.columns"
const SORT_STORAGE_KEY = "media.sortBy"
const VIEW_MODE_STORAGE_KEY = "media.viewMode"
const GROUP_BY_DIRECTORY_STORAGE_KEY = "media.groupByDirectory"
const VIDEO_DIALOG_SIZE_STORAGE_KEY = "media.videoDialog.customSize"

type CustomDialogSize = { width: number; height?: number }

const readStoredVideoDialogSize = (): CustomDialogSize | null => {
  try {
    const raw = window.localStorage.getItem(VIDEO_DIALOG_SIZE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown }
    if (typeof parsed.width !== "number" || !Number.isFinite(parsed.width)) {
      return null
    }
    const width = Math.max(360, Math.round(parsed.width))
    const height =
      typeof parsed.height === "number" && Number.isFinite(parsed.height)
        ? Math.max(320, Math.round(parsed.height))
        : undefined
    return height !== undefined ? { width, height } : { width }
  } catch {
    return null
  }
}

const writeStoredVideoDialogSize = (next: CustomDialogSize | null) => {
  try {
    if (next) {
      window.localStorage.setItem(
        VIDEO_DIALOG_SIZE_STORAGE_KEY,
        JSON.stringify(next)
      )
    } else {
      window.localStorage.removeItem(VIDEO_DIALOG_SIZE_STORAGE_KEY)
    }
  } catch {
    // 忽略存储限制
  }
}

const VALID_SORT_BY = new Set<MediaSortBy>([
  "mtime-desc",
  "mtime-asc",
  "name-asc",
  "name-desc",
  "size-desc",
  "size-asc",
  "duration-desc",
])

const readStoredSortBy = (): MediaSortBy => {
  try {
    const raw = window.localStorage.getItem(SORT_STORAGE_KEY)
    if (raw && VALID_SORT_BY.has(raw as MediaSortBy)) {
      return raw as MediaSortBy
    }
  } catch {
    // 忽略存储限制
  }
  return "mtime-desc"
}

const readStoredViewMode = (): MediaViewMode | null => {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)
    if (raw === "grid" || raw === "list" || raw === "samples") {
      return raw
    }
    if (raw === "folders") {
      return "grid"
    }
  } catch {
    // 忽略存储限制
  }
  return null
}

const readStoredGroupByDirectory = (): boolean => {
  try {
    const raw = window.localStorage.getItem(GROUP_BY_DIRECTORY_STORAGE_KEY)
    if (raw === "1") return true
    if (raw === "0") return false
    // 兼容历史 viewMode="folders" 配置
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "folders"
  } catch {
    return false
  }
}

const readStoredColumns = (): number => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return MEDIA_GRID_LIMITS.defaultCols
    return clampGridColumns(Number(raw))
  } catch {
    return MEDIA_GRID_LIMITS.defaultCols
  }
}

const PLAY_MODE_ORDER: MediaPlayMode[] = ["sequence", "loop-one", "shuffle"]

const PLAY_MODE_LABEL: Record<MediaPlayMode, string> = {
  sequence: "顺序循环",
  "loop-one": "单曲循环",
  shuffle: "随机播放",
}

type MediaLibraryPanelProps = {
  visibleKinds: readonly MediaKind[]
  showFileName?: boolean
  mode?: "library" | "favorites" | "trash"
}

export const MediaLibraryPanel = ({
  visibleKinds,
  showFileName = false,
  mode = "library",
}: MediaLibraryPanelProps) => {
  const isTrash = mode === "trash"
  const isFavorites = mode === "favorites"
  const [selectedDirPath, setSelectedDirPath] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [columns, setColumns] = useState(readStoredColumns)
  const [sortBy, setSortBy] = useState<MediaSortBy>(readStoredSortBy)
  const [storedViewMode, setStoredViewMode] = useState<MediaViewMode | null>(
    readStoredViewMode
  )
  const [groupByDirectory, setGroupByDirectory] = useState<boolean>(
    readStoredGroupByDirectory
  )
  const [foldersOpen, setFoldersOpen] = useState(false)
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean
    permanent: boolean
    singleItemId?: string | null
  }>({ open: false, permanent: false, singleItemId: null })
  const [pendingDeleteDir, setPendingDeleteDir] = useState<{
    group: MediaDirectoryGroup<MediaItem>
    permanent: boolean
  } | null>(null)
  const [pendingVideoSamplesDir, setPendingVideoSamplesDir] = useState<{
    title: string
    dirPath: string
  } | null>(null)
  const [activeSamplesDirPath, setActiveSamplesDirPath] = useState<
    string | null
  >(null)

  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null)
  const [videoPlaying, setVideoPlaying] = useState(true)
  const [videoTime, setVideoTime] = useState(0)
  const [videoDuration, setVideoDuration] = useState(0)
  const [videoMuted, setVideoMuted] = useState(false)
  const [videoVolume, setVideoVolume] = useState(0.85)
  const [dragVideoTime, setDragVideoTime] = useState<number | null>(null)
  const [videoDialogSize, setVideoDialogSize] = useState<
    "compact" | "default" | "expanded"
  >("default")
  const [videoDialogMaximized, setVideoDialogMaximized] = useState(false)
  const [customVideoSize, setCustomVideoSize] =
    useState<CustomDialogSize | null>(readStoredVideoDialogSize)
  const videoDialogRef = useRef<HTMLDivElement | null>(null)
  const [hoverProgress, setHoverProgress] = useState<{
    ratio: number
    timeSec: number
  } | null>(null)
  const [debouncedHoverSec, setDebouncedHoverSec] = useState<number | null>(
    null
  )
  const isDraggingVideoRef = useRef(false)
  const hoverTimerRef = useRef<number | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const videoBoxRef = useRef<HTMLDivElement | null>(null)

  const [currentMusicId, setCurrentMusicId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [playMode, setPlayMode] = useState<MediaPlayMode>("sequence")
  const [currentTime, setCurrentTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [volume, setVolume] = useState(0.85)
  const [muted, setMuted] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const queryClient = useQueryClient()
  const libraryQuery = useMediaLibraryQuery(!isTrash)
  const trashQuery = useMediaTrashQuery(isTrash)
  const isSamplesView = storedViewMode === "samples"
  const samplesMapQuery = useMediaSamplesMapQuery(isSamplesView)
  const sampleMap = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<typeof samplesMapQuery.data>["items"][number]
    >()
    for (const entry of samplesMapQuery.data?.items ?? []) {
      map.set(entry.videoPath, entry)
    }
    return map
  }, [samplesMapQuery.data])
  const query = isTrash ? trashQuery : libraryQuery
  const scanMutation = useScanMediaLibrary()
  const favoriteMutation = useSetMediaFavorites()
  const trashMutation = useSetMediaTrashed()
  const prewarmThumbsMutation = useStartMediaThumbsPrewarm()
  const deleteMutation = useDeleteMediaItems()
  const deleteDirMutation = useDeleteMediaDirectory()
  const { uploading, uploadFiles } = useMediaUpload()

  useEffect(
    () =>
      registerTaskCompletion(TASK_KINDS.mediaVideoSamples, () => {
        setActiveSamplesDirPath(null)
        void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
        void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
      }),
    [queryClient]
  )

  const videoSamplesAction = useTaskAction<
    Awaited<ReturnType<typeof generateMediaVideoSamples>> extends infer E
      ? E extends { kind: "completed"; body: infer B }
        ? B
        : never
      : never,
    MediaVideoSamplesBody
  >({
    kind: TASK_KINDS.mediaVideoSamples,
    target: (payload) =>
      mediaVideoSamplesTaskTarget(payload.dirPath ?? "__all__"),
    run: (requestId, payload) => generateMediaVideoSamples(requestId, payload),
    onCompleted: (result) => {
      setActiveSamplesDirPath(null)
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
      if (result.failVideos > 0) {
        toast.warning(result.message)
      } else {
        toast.success(result.message)
      }
    },
    onAccepted: () => {
      toast("已交给后台生成视频样图，可在任务中心查看进度")
    },
  })

  const generatingSamplesDirPath = videoSamplesAction.busy
    ? activeSamplesDirPath
    : null

  const folders = useMemo(
    () => (isTrash ? [] : (libraryQuery.data?.folders ?? [])),
    [isTrash, libraryQuery.data?.folders]
  )
  const allItems = isTrash
    ? (trashQuery.data?.items ?? [])
    : (libraryQuery.data?.items ?? [])
  const effectiveSelectedDirPath = isTrash ? "" : selectedDirPath
  const effectiveGroupByDirectory = isTrash ? false : groupByDirectory

  const folderMap = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder])),
    [folders]
  )
  const configuredRootPaths = useMemo(
    () =>
      new Set(
        folders.map(
          (folder) => folder.path.replace(/\\/g, "/").replace(/\/+$/, "") || "/"
        )
      ),
    [folders]
  )
  const canDeleteDirectoryPath = useCallback(
    (dirPath: string) => {
      const normalized = normalizeMediaDirPath(dirPath)
      return normalized.length > 0 && !configuredRootPaths.has(normalized)
    },
    [configuredRootPaths]
  )
  const canDeleteDirectory = useCallback(
    (group: MediaDirectoryGroup<MediaItem>) =>
      canDeleteDirectoryPath(group.dirPath),
    [canDeleteDirectoryPath]
  )

  const currentSelectedDirTitle = useMemo(() => {
    if (!selectedDirPath) return ""
    const normalized = normalizeMediaDirPath(selectedDirPath)
    for (const folder of folders) {
      const rootPath = normalizeMediaDirPath(folder.path)
      if (normalized === rootPath) return folder.label
      if (normalized.startsWith(`${rootPath}/`)) {
        const rel = normalized.slice(rootPath.length + 1)
        return `${folder.label}/${rel}`
      }
    }
    return normalized.split("/").filter(Boolean).pop() ?? normalized
  }, [folders, selectedDirPath])

  const currentSelectedDirGroup =
    useMemo<MediaDirectoryGroup<MediaItem> | null>(
      () =>
        selectedDirPath
          ? {
              dirPath: selectedDirPath,
              title: currentSelectedDirTitle,
              subtitle: selectedDirPath,
              items: allItems.filter((item) =>
                isMediaItemInDir(item.path, selectedDirPath)
              ),
            }
          : null,
      [allItems, currentSelectedDirTitle, selectedDirPath]
    )

  const itemCountsByFolder = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const item of allItems) {
      counts[item.folderId] = (counts[item.folderId] ?? 0) + 1
    }
    return counts
  }, [allItems])

  const visibleKindSet = useMemo(() => new Set(visibleKinds), [visibleKinds])

  const visibleKindItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (!visibleKindSet.has(item.kind)) return false
        if (isTrash) return true
        if (item.trashed) return false
        if (isFavorites) return item.favorite
        return !item.favorite
      }),
    [allItems, isFavorites, isTrash, visibleKindSet]
  )

  const items = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase()
    const filtered = visibleKindItems.filter((item) => {
      if (
        effectiveSelectedDirPath &&
        !isMediaItemInDir(item.path, effectiveSelectedDirPath)
      ) {
        return false
      }
      if (
        keyword &&
        !item.name.toLowerCase().includes(keyword) &&
        !item.path.toLowerCase().includes(keyword)
      ) {
        return false
      }
      return true
    })
    return sortMediaItems(filtered, sortBy)
  }, [effectiveSelectedDirPath, searchQuery, sortBy, visibleKindItems])

  const isMusicOnly = visibleKinds.length === 1 && visibleKinds[0] === "music"
  const viewMode: MediaViewMode =
    storedViewMode ?? (isMusicOnly ? "list" : "grid")

  const directoryGroups = useMemo(
    () => groupMediaByDirectory(items, folders),
    [folders, items]
  )

  const countsByKind = useMemo(() => {
    const counts: Record<MediaKind, number> = {
      photos: 0,
      videos: 0,
      music: 0,
    }
    for (const item of items) {
      counts[item.kind] += 1
    }
    return counts
  }, [items])

  const photoItems = useMemo(
    () => items.filter((item) => item.kind === "photos"),
    [items]
  )
  const videoItems = useMemo(
    () => items.filter((item) => item.kind === "videos"),
    [items]
  )
  const musicItems = useMemo(
    () => items.filter((item) => item.kind === "music"),
    [items]
  )
  const allMusicItems = useMemo(
    () => allItems.filter((item) => item.kind === "music"),
    [allItems]
  )

  const orderedIds = useMemo(
    () =>
      effectiveGroupByDirectory
        ? directoryGroups.flatMap((group) => group.items.map((item) => item.id))
        : items.map((item) => item.id),
    [directoryGroups, effectiveGroupByDirectory, items]
  )
  const selection = useMediaSelection(orderedIds)
  const selectedItems = useMemo(
    () => items.filter((item) => selection.selectedSet.has(item.id)),
    [items, selection.selectedSet]
  )

  const [viewportDetails, setViewportDetails] = useState<
    Record<string, MediaItemDetails>
  >({})
  const batchAbortRef = useRef<AbortController | null>(null)
  const lastBatchKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (isTrash) {
      batchAbortRef.current?.abort()
      batchAbortRef.current = null
      lastBatchKeyRef.current = null
    }
    return () => {
      batchAbortRef.current?.abort()
      batchAbortRef.current = null
    }
  }, [isTrash])

  const handleViewportWindowItems = useCallback(
    (windowItems: readonly MediaItem[]) => {
      if (isTrash || windowItems.length === 0) {
        batchAbortRef.current?.abort()
        batchAbortRef.current = null
        lastBatchKeyRef.current = null
        setViewportDetails({})
        return
      }
      const key = windowItems
        .map((item) => `${item.id}:${item.size}:${item.mtimeMs}`)
        .join("|")
      if (key === lastBatchKeyRef.current) return
      lastBatchKeyRef.current = key

      batchAbortRef.current?.abort()
      const controller = new AbortController()
      batchAbortRef.current = controller

      void queryMediaItemsBatch(
        {
          items: windowItems.map((item) => ({
            id: item.id,
            size: item.size,
            mtimeMs: item.mtimeMs,
          })),
        },
        { signal: controller.signal }
      )
        .then((res) => {
          if (controller.signal.aborted) return
          const next: Record<string, MediaItemDetails> = {}
          for (const detail of res.items) {
            next[detail.id] = detail
          }
          setViewportDetails(next)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          if (lastBatchKeyRef.current === key) {
            lastBatchKeyRef.current = null
          }
        })
    },
    [isTrash]
  )

  const resolveItemWithDetails = useCallback(
    (item: MediaItem): MediaItem => {
      if (isTrash) return item
      const detail = viewportDetails[item.id]
      if (!detail) return item
      return {
        ...item,
        width: item.width ?? detail.width,
        height: item.height ?? detail.height,
        durationSec: item.durationSec ?? detail.durationSec,
      }
    },
    [isTrash, viewportDetails]
  )

  const previewList = photoItems
  const previewPhotoIndex = useMemo(
    () =>
      previewPhotoId
        ? previewList.findIndex((item) => item.id === previewPhotoId)
        : -1,
    [previewList, previewPhotoId]
  )
  const previewPhoto: MediaItem | null =
    previewPhotoIndex >= 0 && previewList[previewPhotoIndex]
      ? resolveItemWithDetails(previewList[previewPhotoIndex])
      : null

  const activeVideoIndex = useMemo(
    () =>
      activeVideoId
        ? videoItems.findIndex((item) => item.id === activeVideoId)
        : -1,
    [videoItems, activeVideoId]
  )
  const activeVideo: MediaItem | null =
    activeVideoIndex >= 0 && videoItems[activeVideoIndex]
      ? resolveItemWithDetails(videoItems[activeVideoIndex])
      : null

  const musicPlaylist = musicItems.length > 0 ? musicItems : allMusicItems
  const currentMusicIndex = useMemo(() => {
    if (!currentMusicId) return -1
    return musicPlaylist.findIndex((item) => item.id === currentMusicId)
  }, [currentMusicId, musicPlaylist])
  const currentTrack: MediaItem | null =
    currentMusicIndex >= 0 && musicPlaylist[currentMusicIndex]
      ? resolveItemWithDetails(musicPlaylist[currentMusicIndex])
      : null

  const handleColumnsChange = (next: number) => {
    const clamped = clampGridColumns(next)
    setColumns(clamped)
    try {
      window.localStorage.setItem(STORAGE_KEY, String(clamped))
    } catch {
      // 忽略存储限制
    }
  }

  const startVideoDialogResize = (
    mode: "width" | "height" | "both",
    event: React.PointerEvent<HTMLElement>
  ) => {
    const dialogEl = videoDialogRef.current
    if (!dialogEl) return
    event.preventDefault()
    event.stopPropagation()
    const rect = dialogEl.getBoundingClientRect()
    const startX = event.clientX
    const startY = event.clientY
    const startWidth = rect.width || 640
    const startHeight = rect.height || 480
    const aspectRatio = startWidth / Math.max(1, startHeight)
    let latestSize: CustomDialogSize | null = null

    const onPointerMove = (moveEvent: PointerEvent) => {
      const maxWidth = Math.max(360, window.innerWidth - 16)
      const maxHeight = Math.max(320, window.innerHeight - 16)
      const dx = (moveEvent.clientX - startX) * 2
      const dy = (moveEvent.clientY - startY) * 2

      let nextWidth = startWidth
      let nextHeight: number | undefined = customVideoSize?.height

      if (mode === "height") {
        const h = Math.min(
          maxHeight,
          Math.max(320, Math.round(startHeight + dy))
        )
        const w = Math.min(maxWidth, Math.max(360, Math.round(h * aspectRatio)))
        nextWidth = w
        nextHeight = Math.min(
          maxHeight,
          Math.max(320, Math.round(w / aspectRatio))
        )
      } else {
        const w = Math.min(maxWidth, Math.max(360, Math.round(startWidth + dx)))
        const h = Math.min(
          maxHeight,
          Math.max(320, Math.round(w / aspectRatio))
        )
        nextHeight = h
        nextWidth = Math.min(
          maxWidth,
          Math.max(360, Math.round(h * aspectRatio))
        )
      }

      latestSize =
        nextHeight !== undefined
          ? { width: nextWidth, height: nextHeight }
          : { width: nextWidth }
      setCustomVideoSize(latestSize)
    }

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerUp)
      if (latestSize) {
        writeStoredVideoDialogSize(latestSize)
      }
    }

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerUp)
  }
  const handleSortByChange = (next: MediaSortBy) => {
    setSortBy(next)
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, next)
    } catch {
      // 忽略存储限制
    }
  }

  const handleViewModeChange = (next: MediaViewMode) => {
    setStoredViewMode(next)
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next)
    } catch {
      // 忽略存储限制
    }
  }

  const handleGroupByDirectoryChange = (next: boolean) => {
    setGroupByDirectory(next)
    try {
      window.localStorage.setItem(
        GROUP_BY_DIRECTORY_STORAGE_KEY,
        next ? "1" : "0"
      )
    } catch {
      // 忽略存储限制
    }
  }

  const stepPhotoPreview = useCallback(
    (delta: number) => {
      if (previewPhotoIndex < 0 || previewList.length === 0) return
      const nextIndex =
        (previewPhotoIndex + delta + previewList.length) % previewList.length
      const next = previewList[nextIndex]
      if (next) {
        setZoomed(false)
        setPreviewPhotoId(next.id)
      }
    },
    [previewList, previewPhotoIndex]
  )

  useEffect(() => {
    if (!previewPhoto) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        stepPhotoPreview(-1)
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        stepPhotoPreview(1)
      }
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [previewPhoto, stepPhotoPreview])

  const stepVideo = (delta: number) => {
    if (activeVideoIndex < 0 || videoItems.length === 0) return
    const nextIndex =
      (activeVideoIndex + delta + videoItems.length) % videoItems.length
    const next = videoItems[nextIndex]
    if (next) setActiveVideoId(next.id)
  }

  const playTrack = (item: MediaItem) => {
    if (currentMusicId === item.id && audioRef.current) {
      if (playing) {
        audioRef.current.pause()
        setPlaying(false)
      } else {
        void audioRef.current.play()
        setPlaying(true)
      }
      return
    }
    setCurrentMusicId(item.id)
    setCurrentTime(0)
    setAudioDuration(item.durationSec ?? 0)
    setPlaying(true)
  }

  const handleTogglePlayPause = () => {
    if (!currentTrack) {
      const first = musicPlaylist[0]
      if (first) playTrack(first)
      return
    }
    if (!audioRef.current) return
    if (playing) {
      audioRef.current.pause()
      setPlaying(false)
    } else {
      void audioRef.current.play()
      setPlaying(true)
    }
  }

  const handleStepTrack = (direction: "prev" | "next") => {
    if (musicPlaylist.length === 0) return
    const idx = nextPlayIndex({
      total: musicPlaylist.length,
      currentIndex: Math.max(0, currentMusicIndex),
      mode: playMode,
      direction,
    })
    if (idx < 0) return
    const next = musicPlaylist[idx]
    if (next) {
      setCurrentMusicId(next.id)
      setCurrentTime(0)
      setAudioDuration(next.durationSec ?? 0)
      setPlaying(true)
      if (
        playMode === "loop-one" &&
        currentMusicId === next.id &&
        audioRef.current
      ) {
        audioRef.current.currentTime = 0
        void audioRef.current.play()
      }
    }
  }

  const cyclePlayMode = () => {
    const idx = PLAY_MODE_ORDER.indexOf(playMode)
    const next = PLAY_MODE_ORDER[(idx + 1) % PLAY_MODE_ORDER.length]
    if (next) setPlayMode(next)
  }

  const effectiveDuration =
    audioDuration > 0 ? audioDuration : (currentTrack?.durationSec ?? 0)
  const showMusicPlayer = currentTrack !== null || musicItems.length > 0
  const scrollKey = `${mode}\0${visibleKinds.join(",")}\0${effectiveSelectedDirPath}\0${searchQuery}`

  const loadProgress = isTrash ? null : libraryQuery.loadProgress
  const loadPercent =
    loadProgress && loadProgress.total !== null && loadProgress.total > 0
      ? Math.min(
          100,
          Math.round((loadProgress.received / loadProgress.total) * 100)
        )
      : null

  const loadProgressInlineText = useMemo(() => {
    if (isTrash || !query.isFetching || !loadProgress) return null
    const parts: string[] = []
    if (loadProgress.total !== null && loadProgress.total > 0) {
      parts.push(
        `${loadProgress.received.toLocaleString()} / ${loadProgress.total.toLocaleString()} 项（${loadPercent ?? 0}%）`
      )
    } else if (loadProgress.received > 0) {
      parts.push(`已获取 ${loadProgress.received.toLocaleString()} 项`)
    }
    if (loadProgress.bytesReceived > 0) {
      parts.push(formatBytes(loadProgress.bytesReceived))
    }
    if (loadProgress.bytesPerSec > 0) {
      parts.push(`${formatBytes(loadProgress.bytesPerSec)}/s`)
    }
    return parts.length > 0 ? parts.join(" · ") : null
  }, [isTrash, loadPercent, loadProgress, query.isFetching])

  const summaryText = useMemo(() => {
    if (query.isLoading) {
      if (isTrash) return "正在加载回收站…"
      return loadProgressInlineText
        ? `正在加载媒体库… ${loadProgressInlineText}`
        : "正在加载媒体库…"
    }
    if (query.isError && !query.data) {
      return isTrash ? "加载媒体回收站失败" : "加载媒体库失败"
    }
    const parts = visibleKinds.map(
      (kind) => `${MEDIA_KIND_LABELS[kind]} ${countsByKind[kind]}`
    )
    if (isTrash) {
      return `回收站 · 共 ${items.length} 项（${parts.join(" · ")}）`
    }
    return `共 ${items.length} 项（${parts.join(" · ")}）`
  }, [
    countsByKind,
    isTrash,
    items.length,
    loadProgressInlineText,
    query.data,
    query.isError,
    query.isLoading,
    visibleKinds,
  ])

  const scanProgressText = useMemo(() => {
    if (!scanMutation.isPending) return null
    const p = scanMutation.progress
    if (!p) return "正在扫描…"
    if (p.stage === "indexing") {
      const leaf = p.currentPath
        ? p.currentPath.split("/").filter(Boolean).pop()
        : null
      return leaf ? `正在更新目录索引（${leaf}）…` : "正在更新目录索引…"
    }
    if (p.stage === "probing") {
      return `正在读取媒体元信息 ${p.probedCount}/${p.probeTotal}…`
    }
    return p.scannedCount > 0
      ? `正在扫描…（已发现 ${p.scannedCount} 项）`
      : "正在扫描…"
  }, [scanMutation.isPending, scanMutation.progress])

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 sm:p-4">
        <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{summaryText}</span>
          {!query.isLoading && loadProgressInlineText ? (
            <span className="tabular-nums">
              · 正在刷新… {loadProgressInlineText}
            </span>
          ) : null}
          {scanProgressText ? <span>· {scanProgressText}</span> : null}
          {query.isFetching || scanMutation.isPending ? (
            <Spinner
              aria-label={
                scanMutation.isPending ? "媒体库 扫描中" : "媒体库 加载中"
              }
            />
          ) : null}
        </div>

        <div className="shrink-0">
          <MediaToolbar
            trashMode={isTrash}
            folders={folders}
            allItems={visibleKindItems}
            selectedDirPath={selectedDirPath}
            onSelectedDirPathChange={setSelectedDirPath}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            sortBy={sortBy}
            onSortByChange={handleSortByChange}
            viewMode={viewMode}
            onViewModeChange={handleViewModeChange}
            groupByDirectory={groupByDirectory}
            onGroupByDirectoryChange={handleGroupByDirectoryChange}
            columns={viewMode === "list" ? undefined : columns}
            onColumnsChange={
              viewMode === "list" ? undefined : handleColumnsChange
            }
            refreshing={query.isFetching}
            onRefresh={() => void query.refetch()}
            scanning={scanMutation.isPending}
            onUpdateData={() =>
              scanMutation.mutate({
                dirPath: selectedDirPath || undefined,
                forceProbe: true,
              })
            }
            generatingSamples={Boolean(
              generatingSamplesDirPath &&
                (selectedDirPath
                  ? normalizeMediaDirPath(generatingSamplesDirPath) ===
                    normalizeMediaDirPath(selectedDirPath)
                  : generatingSamplesDirPath === "__all__")
            )}
            onGenerateCurrentDirVideoSamples={() => {
              if (currentSelectedDirGroup) {
                setPendingVideoSamplesDir({
                  title: currentSelectedDirGroup.title,
                  dirPath: currentSelectedDirGroup.dirPath,
                })
              } else {
                setPendingVideoSamplesDir({
                  title: "全部目录",
                  dirPath: "",
                })
              }
            }}
            prewarmingThumbs={prewarmThumbsMutation.isPending}
            onPrewarmThumbs={() => prewarmThumbsMutation.mutate()}
            onRecycleCurrentDir={() => {
              if (!currentSelectedDirGroup) return
              const deletedPath = currentSelectedDirGroup.dirPath
              void deleteDirMutation
                .mutateAsync({
                  dirPath: deletedPath,
                  permanent: false,
                })
                .then(() => {
                  if (
                    selectedDirPath &&
                    isMediaItemInDir(selectedDirPath, deletedPath)
                  ) {
                    setSelectedDirPath("")
                  }
                  selection.clearSelection()
                })
            }}
            onPermanentDeleteCurrentDir={() => {
              if (!currentSelectedDirGroup) return
              setPendingDeleteDir({
                group: currentSelectedDirGroup,
                permanent: true,
              })
            }}
            canDeleteCurrentDir={
              selectedDirPath ? canDeleteDirectoryPath(selectedDirPath) : false
            }
            onOpenFolders={() => setFoldersOpen(true)}
            uploading={uploading}
            onUploadFiles={(targetId, files) =>
              void uploadFiles(targetId, files)
            }
            selectedItems={selectedItems}
            totalCount={items.length}
            selectionMode={selection.selectionMode}
            onToggleSelectionMode={selection.toggleSelectionMode}
            onSelectAll={selection.selectAll}
            onClearSelection={selection.clearSelection}
            onRequestRecycle={() => {
              if (selectedItems.length === 0) return
              void deleteMutation
                .mutateAsync({
                  ids: selectedItems.map((i) => i.id),
                  permanent: false,
                })
                .then(() => {
                  selection.clearSelection()
                })
            }}
            onRequestPermanentDelete={() =>
              setDeleteDialog({ open: true, permanent: true })
            }
          />
        </div>

        {query.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
            <span>
              {isTrash ? "加载媒体回收站失败" : "加载媒体库失败"}：
              {query.error.message}
            </span>
            <RefreshButton
              label="重试"
              onRefresh={() => void query.refetch()}
              refreshing={query.isFetching}
              disabled={query.isFetching}
            />
          </div>
        ) : query.isLoading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-lg border border-dashed p-6 text-center">
            {isTrash ? (
              <>
                <Spinner className="size-8 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">正在加载回收站…</p>
              </>
            ) : (
              <div className="w-full max-w-md space-y-3 text-left">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    <Spinner className="size-4 text-muted-foreground" />
                    正在流式加载媒体库…
                  </span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {loadPercent !== null ? `${loadPercent}%` : "读取索引中…"}
                  </span>
                </div>
                <Progress value={loadPercent ?? 0} className="h-2 w-full" />
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-md border bg-muted/30 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">总条目</dt>
                    <dd className="font-mono tabular-nums">
                      {loadProgress && loadProgress.total !== null
                        ? `${loadProgress.total.toLocaleString()} 项`
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">已获取</dt>
                    <dd className="font-mono tabular-nums">
                      {(loadProgress?.received ?? 0).toLocaleString()} 项
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">已传输</dt>
                    <dd className="font-mono tabular-nums">
                      {formatBytes(loadProgress?.bytesReceived ?? 0)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">下载速度</dt>
                    <dd className="font-mono tabular-nums">
                      {loadProgress && loadProgress.bytesPerSec > 0
                        ? `${formatBytes(loadProgress.bytesPerSec)}/s`
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">已耗时</dt>
                    <dd className="font-mono tabular-nums">
                      {loadProgress && loadProgress.elapsedMs > 0
                        ? `${(loadProgress.elapsedMs / 1000).toFixed(1)} s`
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">分类</dt>
                    <dd className="font-mono tabular-nums">
                      图 {(loadProgress?.counts.photos ?? 0).toLocaleString()} ·
                      视 {(loadProgress?.counts.videos ?? 0).toLocaleString()} ·
                      音 {(loadProgress?.counts.music ?? 0).toLocaleString()}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        ) : !isTrash && folders.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-8 text-center">
            <Images className="size-10 text-muted-foreground" />
            <div className="space-y-1">
              <p className="text-sm font-medium">尚未配置媒体库目录</p>
              <p className="text-xs text-muted-foreground">
                统一添加一个或多个本机目录，扫描时会自动识别其中的图片、视频和音乐。
              </p>
            </div>
            <Button type="button" onClick={() => setFoldersOpen(true)}>
              <FolderPlus className="size-4" />
              添加媒体目录
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-8 text-center">
            {!isTrash && scanMutation.isPending ? (
              <>
                <Spinner className="size-8 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  {scanMutation.progress &&
                  scanMutation.progress.scannedCount > 0
                    ? `正在扫描媒体目录…（已发现 ${scanMutation.progress.scannedCount} 项）`
                    : "正在扫描媒体目录…"}
                </p>
              </>
            ) : isTrash ? (
              <>
                <Trash2 className="size-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  {searchQuery.trim()
                    ? "回收站中没有匹配搜索关键词的媒体文件"
                    : allItems.length > 0
                      ? "回收站中当前筛选类型下没有媒体文件"
                      : "回收站中没有标记为回收的媒体文件"}
                </p>
              </>
            ) : (
              <>
                <Images className="size-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  {searchQuery.trim()
                    ? "没有匹配搜索关键词的媒体文件"
                    : allItems.length > 0
                      ? "当前筛选类型下没有媒体文件"
                      : "当前目录还没有扫描到媒体索引"}
                </p>
                {!searchQuery.trim() && allItems.length === 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={scanMutation.isPending}
                    onClick={() => scanMutation.mutate()}
                  >
                    <RefreshCw className="size-4" />
                    立即扫描
                  </Button>
                ) : null}
              </>
            )}
          </div>
        ) : viewMode === "samples" ? (
          <MediaSampleGroupsView
            items={items}
            directoryGroups={directoryGroups}
            groupByDirectory={effectiveGroupByDirectory}
            sampleMap={sampleMap}
            selectedSet={selection.selectedSet}
            columns={columns}
            showFileName={showFileName}
            currentMusicId={currentMusicId}
            playing={playing}
            isTrash={isTrash}
            resolveItem={resolveItemWithDetails}
            onRefreshDirectory={() => void query.refetch()}
            onUpdateDirectoryData={(group) =>
              scanMutation.mutate({
                dirPath: group.dirPath,
                forceProbe: true,
              })
            }
            updatingDirPath={
              scanMutation.isPending
                ? (scanMutation.variables?.dirPath ?? null)
                : null
            }
            onGenerateDirectoryVideoSamples={(group) =>
              setPendingVideoSamplesDir({
                title: group.title,
                dirPath: group.dirPath,
              })
            }
            generatingSamplesDirPath={generatingSamplesDirPath}
            onDeleteDirectory={(group, permanent) =>
              setPendingDeleteDir({ group, permanent })
            }
            canDeleteDirectory={canDeleteDirectory}
            onOpenItem={(rawItem, event) => {
              const item = resolveItemWithDetails(rawItem)
              if (
                selection.selectionMode ||
                event.shiftKey ||
                event.metaKey ||
                event.ctrlKey
              ) {
                selection.toggleItem(item.id, {
                  shiftKey: event.shiftKey,
                  metaOrCtrlKey: event.metaKey || event.ctrlKey,
                })
                return
              }
              if (item.kind === "photos") {
                setZoomed(false)
                setPreviewPhotoId(item.id)
              } else if (item.kind === "videos") {
                setActiveVideoId(item.id)
              } else {
                playTrack(item)
              }
            }}
            onToggleSelect={(item, event) => {
              selection.toggleItem(item.id, {
                shiftKey: event.shiftKey,
                metaOrCtrlKey: event.metaKey || event.ctrlKey,
                forceMulti: true,
              })
            }}
            onToggleFavorite={
              isTrash
                ? undefined
                : (item) =>
                    favoriteMutation.mutate({
                      ids: [item.id],
                      favorite: !item.favorite,
                    })
            }
            onTrashItem={
              isTrash
                ? undefined
                : (item) =>
                    trashMutation.mutate({ ids: [item.id], trashed: true })
            }
            onRestoreItem={
              isTrash
                ? (item) =>
                    trashMutation.mutate({ ids: [item.id], trashed: false })
                : undefined
            }
            onPermanentDeleteItem={
              isTrash
                ? (item) =>
                    setDeleteDialog({
                      open: true,
                      permanent: true,
                      singleItemId: item.id,
                    })
                : undefined
            }
          />
        ) : viewMode === "list" && effectiveGroupByDirectory ? (
          <VirtualMediaDirectoryList
            groups={directoryGroups}
            estimateItemHeight={56}
            getItemKey={(item) => item.id}
            onViewportWindowItems={
              isTrash ? undefined : handleViewportWindowItems
            }
            scrollKey={scrollKey}
            onRefreshDirectory={() => void query.refetch()}
            onUpdateDirectoryData={(group) =>
              scanMutation.mutate({
                dirPath: group.dirPath,
                forceProbe: true,
              })
            }
            updatingDirPath={
              scanMutation.isPending
                ? (scanMutation.variables?.dirPath ?? null)
                : null
            }
            onGenerateDirectoryVideoSamples={(group) =>
              setPendingVideoSamplesDir({
                title: group.title,
                dirPath: group.dirPath,
              })
            }
            generatingSamplesDirPath={generatingSamplesDirPath}
            onDeleteDirectory={(group, permanent) =>
              setPendingDeleteDir({ group, permanent })
            }
            canDeleteDirectory={canDeleteDirectory}
            renderItem={(rawItem, idx) => {
              const item = resolveItemWithDetails(rawItem)
              const selected = selection.selectedSet.has(item.id)
              const isCurrentMusic =
                item.kind === "music" && currentMusicId === item.id
              return (
                <MediaListRow
                  item={item}
                  index={idx}
                  selected={selected}
                  isCurrentMusic={isCurrentMusic}
                  playing={playing}
                  showKindBadge={visibleKinds.length > 1}
                  hidePath
                  onOpen={(event) => {
                    if (
                      selection.selectionMode ||
                      event.shiftKey ||
                      event.metaKey ||
                      event.ctrlKey
                    ) {
                      selection.toggleItem(item.id, {
                        shiftKey: event.shiftKey,
                        metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      })
                      return
                    }
                    if (item.kind === "photos") {
                      setZoomed(false)
                      setPreviewPhotoId(item.id)
                    } else if (item.kind === "videos") {
                      setActiveVideoId(item.id)
                    } else {
                      playTrack(item)
                    }
                  }}
                  onPlayTrack={() => playTrack(item)}
                  onToggleFavorite={
                    isTrash
                      ? undefined
                      : () =>
                          favoriteMutation.mutate({
                            ids: [item.id],
                            favorite: !item.favorite,
                          })
                  }
                  onToggleSelect={(event) => {
                    selection.toggleItem(item.id, {
                      shiftKey: event.shiftKey,
                      metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      forceMulti: true,
                    })
                  }}
                />
              )
            }}
          />
        ) : viewMode === "list" ? (
          <VirtualMediaList
            items={items}
            estimateItemHeight={56}
            getItemKey={(item) => item.id}
            onViewportWindowItems={
              isTrash ? undefined : handleViewportWindowItems
            }
            scrollKey={scrollKey}
            renderItem={(rawItem, idx) => {
              const item = resolveItemWithDetails(rawItem)
              const selected = selection.selectedSet.has(item.id)
              const isCurrentMusic =
                item.kind === "music" && currentMusicId === item.id
              return (
                <MediaListRow
                  item={item}
                  index={idx}
                  selected={selected}
                  isCurrentMusic={isCurrentMusic}
                  playing={playing}
                  showKindBadge={visibleKinds.length > 1}
                  displayPath={formatMediaRelativeDir(item, folderMap)}
                  onOpen={(event) => {
                    if (
                      selection.selectionMode ||
                      event.shiftKey ||
                      event.metaKey ||
                      event.ctrlKey
                    ) {
                      selection.toggleItem(item.id, {
                        shiftKey: event.shiftKey,
                        metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      })
                      return
                    }
                    if (item.kind === "photos") {
                      setZoomed(false)
                      setPreviewPhotoId(item.id)
                    } else if (item.kind === "videos") {
                      setActiveVideoId(item.id)
                    } else {
                      playTrack(item)
                    }
                  }}
                  onPlayTrack={() => playTrack(item)}
                  onToggleFavorite={
                    isTrash
                      ? undefined
                      : () =>
                          favoriteMutation.mutate({
                            ids: [item.id],
                            favorite: !item.favorite,
                          })
                  }
                  onToggleSelect={(event) => {
                    selection.toggleItem(item.id, {
                      shiftKey: event.shiftKey,
                      metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      forceMulti: true,
                    })
                  }}
                />
              )
            }}
          />
        ) : effectiveGroupByDirectory ? (
          <VirtualMediaDirectoryGrid
            groups={directoryGroups}
            columns={columns}
            gap={8}
            estimateRowHeight={(columnWidth) =>
              columnWidth + (showFileName ? 30 : 0)
            }
            getItemKey={(item) => item.id}
            onViewportWindowItems={
              isTrash ? undefined : handleViewportWindowItems
            }
            scrollKey={scrollKey}
            layoutKey={String(showFileName)}
            onRefreshDirectory={() => void query.refetch()}
            onUpdateDirectoryData={(group) =>
              scanMutation.mutate({
                dirPath: group.dirPath,
                forceProbe: true,
              })
            }
            updatingDirPath={
              scanMutation.isPending
                ? (scanMutation.variables?.dirPath ?? null)
                : null
            }
            onGenerateDirectoryVideoSamples={(group) =>
              setPendingVideoSamplesDir({
                title: group.title,
                dirPath: group.dirPath,
              })
            }
            generatingSamplesDirPath={generatingSamplesDirPath}
            onDeleteDirectory={(group, permanent) =>
              setPendingDeleteDir({ group, permanent })
            }
            canDeleteDirectory={canDeleteDirectory}
            renderItem={(rawItem) => {
              const item = resolveItemWithDetails(rawItem)
              const selected = selection.selectedSet.has(item.id)
              const isCurrentMusic =
                item.kind === "music" && currentMusicId === item.id
              return (
                <MediaGridCard
                  item={item}
                  selected={selected}
                  isCurrentMusic={isCurrentMusic}
                  playing={playing}
                  showFileName={showFileName}
                  onToggleFavorite={
                    isTrash
                      ? undefined
                      : () =>
                          favoriteMutation.mutate({
                            ids: [item.id],
                            favorite: !item.favorite,
                          })
                  }
                  onOpen={(event) => {
                    if (
                      selection.selectionMode ||
                      event.shiftKey ||
                      event.metaKey ||
                      event.ctrlKey
                    ) {
                      selection.toggleItem(item.id, {
                        shiftKey: event.shiftKey,
                        metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      })
                      return
                    }
                    if (item.kind === "photos") {
                      setZoomed(false)
                      setPreviewPhotoId(item.id)
                    } else if (item.kind === "videos") {
                      setActiveVideoId(item.id)
                    } else {
                      playTrack(item)
                    }
                  }}
                  onToggleSelect={(event) => {
                    selection.toggleItem(item.id, {
                      shiftKey: event.shiftKey,
                      metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      forceMulti: true,
                    })
                  }}
                />
              )
            }}
          />
        ) : (
          <VirtualMediaGrid
            items={items}
            columns={columns}
            gap={8}
            estimateRowHeight={(columnWidth) =>
              columnWidth + (showFileName ? 30 : 0)
            }
            getItemKey={(item) => item.id}
            onViewportWindowItems={
              isTrash ? undefined : handleViewportWindowItems
            }
            scrollKey={scrollKey}
            layoutKey={String(showFileName)}
            renderItem={(rawItem) => {
              const item = resolveItemWithDetails(rawItem)
              const selected = selection.selectedSet.has(item.id)
              const isCurrentMusic =
                item.kind === "music" && currentMusicId === item.id
              return (
                <MediaGridCard
                  item={item}
                  selected={selected}
                  isCurrentMusic={isCurrentMusic}
                  playing={playing}
                  showFileName={showFileName}
                  onToggleFavorite={
                    isTrash
                      ? undefined
                      : () =>
                          favoriteMutation.mutate({
                            ids: [item.id],
                            favorite: !item.favorite,
                          })
                  }
                  onOpen={(event) => {
                    if (
                      selection.selectionMode ||
                      event.shiftKey ||
                      event.metaKey ||
                      event.ctrlKey
                    ) {
                      selection.toggleItem(item.id, {
                        shiftKey: event.shiftKey,
                        metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      })
                      return
                    }
                    if (item.kind === "photos") {
                      setZoomed(false)
                      setPreviewPhotoId(item.id)
                    } else if (item.kind === "videos") {
                      setActiveVideoId(item.id)
                    } else {
                      playTrack(item)
                    }
                  }}
                  onToggleSelect={(event) => {
                    selection.toggleItem(item.id, {
                      shiftKey: event.shiftKey,
                      metaOrCtrlKey: event.metaKey || event.ctrlKey,
                      forceMulti: true,
                    })
                  }}
                />
              )
            }}
          />
        )}
      </div>

      {/* 底部音乐播放控制栏 */}
      {showMusicPlayer ? (
        <div className="shrink-0 border-t bg-background/95 px-3 py-2.5 backdrop-blur sm:px-4">
          <audio
            ref={audioRef}
            src={currentTrack ? mediaStreamUrl(currentTrack.id) : undefined}
            autoPlay={playing}
            muted={muted}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(event) => {
              const duration = event.currentTarget.duration
              if (Number.isFinite(duration)) setAudioDuration(duration)
              event.currentTarget.volume = volume
            }}
            onTimeUpdate={(event) => {
              setCurrentTime(event.currentTarget.currentTime)
            }}
            onEnded={() => handleStepTrack("next")}
          />

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                <Music className="size-4 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {currentTrack ? currentTrack.name : "选择一首歌曲开始播放"}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {currentTrack
                    ? currentTrack.path
                    : `共 ${musicPlaylist.length} 首`}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`切换播放模式：当前${PLAY_MODE_LABEL[playMode]}`}
                title={PLAY_MODE_LABEL[playMode]}
                onClick={cyclePlayMode}
              >
                {playMode === "loop-one" ? (
                  <Repeat1 className="size-4" />
                ) : playMode === "shuffle" ? (
                  <Shuffle className="size-4" />
                ) : (
                  <ListOrdered className="size-4" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="上一首"
                disabled={musicPlaylist.length === 0}
                onClick={() => handleStepTrack("prev")}
              >
                <SkipBack className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                aria-label={playing ? "暂停" : "播放"}
                disabled={musicPlaylist.length === 0}
                onClick={handleTogglePlayPause}
              >
                {playing ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="下一首"
                disabled={musicPlaylist.length === 0}
                onClick={() => handleStepTrack("next")}
              >
                <SkipForward className="size-4" />
              </Button>
            </div>

            <div className="flex flex-1 items-center gap-2 text-xs">
              <span className="w-10 text-right font-mono text-muted-foreground tabular-nums">
                {formatDurationSec(currentTime)}
              </span>
              <input
                type="range"
                aria-label="播放进度"
                min={0}
                max={Math.max(1, effectiveDuration)}
                step={0.5}
                value={Math.min(currentTime, Math.max(1, effectiveDuration))}
                disabled={!currentTrack}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setCurrentTime(next)
                  if (audioRef.current) {
                    audioRef.current.currentTime = next
                  }
                }}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary"
              />
              <span className="w-10 font-mono text-muted-foreground tabular-nums">
                {formatDurationSec(effectiveDuration)}
              </span>
            </div>

            <div className="hidden items-center gap-1.5 md:flex">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={muted ? "取消静音" : "静音"}
                onClick={() => setMuted((prev) => !prev)}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="size-4" />
                ) : (
                  <Volume2 className="size-4" />
                )}
              </Button>
              <input
                type="range"
                aria-label="音量"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setMuted(false)
                  setVolume(next)
                  if (audioRef.current) {
                    audioRef.current.volume = next
                  }
                }}
                className="h-1.5 w-20 cursor-pointer accent-primary"
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* 图片大图预览弹窗 */}
      <Dialog
        open={previewPhoto !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewPhotoId(null)
            setZoomed(false)
          }
        }}
      >
        <DialogContent
          className="overflow-hidden p-3 sm:p-4"
          style={{ width: "min(94vw, 1024px)", maxWidth: "calc(100vw - 2rem)" }}
        >
          {previewPhoto ? (
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pr-8">
                <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">
                  {previewPhoto.name}
                </DialogTitle>
                <div className="flex items-center gap-1.5">
                  {!isTrash ? (
                    <Button
                      type="button"
                      variant={previewPhoto.favorite ? "secondary" : "outline"}
                      size="sm"
                      aria-pressed={previewPhoto.favorite}
                      onClick={() =>
                        favoriteMutation.mutate({
                          ids: [previewPhoto.id],
                          favorite: !previewPhoto.favorite,
                        })
                      }
                    >
                      <Heart
                        className={`size-4 ${previewPhoto.favorite ? "fill-red-500 text-red-500" : ""}`}
                      />
                      {previewPhoto.favorite ? "已收藏" : "收藏"}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setZoomed((prev) => !prev)}
                  >
                    {zoomed ? (
                      <ZoomOut className="size-4" />
                    ) : (
                      <ZoomIn className="size-4" />
                    )}
                    {zoomed ? "适应窗口" : "放大"}
                  </Button>
                  <Button
                    nativeButton={false}
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={mediaStreamUrl(previewPhoto.id, true)}
                        download={previewPhoto.name}
                      />
                    }
                  >
                    <Download className="size-4" />
                    下载原图
                  </Button>
                </div>
              </div>

              <div className="relative flex max-h-[72vh] min-h-64 overflow-auto rounded-md bg-black/90 p-2">
                <button
                  type="button"
                  aria-label={zoomed ? "缩小至适应窗口" : "放大预览图片"}
                  onClick={() => setZoomed((prev) => !prev)}
                  className={
                    zoomed
                      ? "m-auto flex w-[180%] shrink-0 items-center justify-center border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      : "m-auto flex items-center justify-center border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  }
                >
                  <MediaPhotoPreviewImage
                    thumbUrl={mediaThumbUrl(previewPhoto.id)}
                    originalUrl={mediaStreamUrl(previewPhoto.id)}
                    alt={previewPhoto.name}
                    zoomed={zoomed}
                  />
                </button>
                {previewList.length > 1 ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label="上一张"
                      className="absolute top-1/2 left-2 -translate-y-1/2 opacity-85"
                      onClick={() => stepPhotoPreview(-1)}
                    >
                      <ChevronLeft className="size-5" />
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label="下一张"
                      className="absolute top-1/2 right-2 -translate-y-1/2 opacity-85"
                      onClick={() => stepPhotoPreview(1)}
                    >
                      <ChevronRight className="size-5" />
                    </Button>
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="break-all">{previewPhoto.path}</span>
                <span>
                  {formatBytes(previewPhoto.size)}
                  {previewPhoto.width && previewPhoto.height
                    ? ` · ${previewPhoto.width}×${previewPhoto.height}`
                    : ""}
                  {` · ${formatTimestamp(Math.floor(previewPhoto.mtimeMs / 1000))}`}
                  {` · ${previewPhotoIndex + 1} / ${previewList.length}`}
                </span>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* 视频播放弹窗 */}
      <Dialog
        open={activeVideo !== null}
        onOpenChange={(open) => {
          if (!open) {
            setActiveVideoId(null)
            setDragVideoTime(null)
            setHoverProgress(null)
            setDebouncedHoverSec(null)
            isDraggingVideoRef.current = false
          }
        }}
      >
        <DialogContent
          ref={videoDialogRef}
          className={
            videoDialogMaximized
              ? "flex flex-col overflow-hidden rounded-none p-3 sm:p-4"
              : "flex flex-col overflow-hidden p-3 sm:p-4"
          }
          style={
            videoDialogMaximized
              ? {
                  width: "100vw",
                  maxWidth: "100vw",
                  height: "100dvh",
                  maxHeight: "100dvh",
                }
              : customVideoSize
                ? {
                    width: `${customVideoSize.width}px`,
                    maxWidth: "calc(100vw - 1rem)",
                    ...(customVideoSize.height !== undefined
                      ? {
                          height: `${customVideoSize.height}px`,
                          maxHeight: "calc(100vh - 1rem)",
                        }
                      : {}),
                  }
                : videoDialogSize === "expanded"
                  ? { width: "96vw", maxWidth: "96vw" }
                  : videoDialogSize === "compact"
                    ? {
                        width: "min(92vw, 640px)",
                        maxWidth: "calc(100vw - 2rem)",
                      }
                    : {
                        width: "min(94vw, 1024px)",
                        maxWidth: "calc(100vw - 2rem)",
                      }
          }
        >
          {activeVideo ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pr-8">
                <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">
                  {activeVideo.name}
                </DialogTitle>
                <div className="flex items-center gap-1.5">
                  {!isTrash ? (
                    <Button
                      type="button"
                      variant={activeVideo.favorite ? "secondary" : "outline"}
                      size="sm"
                      aria-pressed={activeVideo.favorite}
                      onClick={() =>
                        favoriteMutation.mutate({
                          ids: [activeVideo.id],
                          favorite: !activeVideo.favorite,
                        })
                      }
                    >
                      <Heart
                        className={`size-4 ${activeVideo.favorite ? "fill-red-500 text-red-500" : ""}`}
                      />
                      {activeVideo.favorite ? "已收藏" : "收藏"}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="缩小弹窗"
                    disabled={
                      !videoDialogMaximized &&
                      videoDialogSize === "compact" &&
                      customVideoSize === null
                    }
                    onClick={() => {
                      setVideoDialogMaximized(false)
                      setCustomVideoSize(null)
                      writeStoredVideoDialogSize(null)
                      setVideoDialogSize("compact")
                    }}
                  >
                    <ZoomOut className="size-4" />
                    缩小
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="还原弹窗"
                    disabled={
                      !videoDialogMaximized &&
                      videoDialogSize === "default" &&
                      customVideoSize === null
                    }
                    onClick={() => {
                      setVideoDialogMaximized(false)
                      setCustomVideoSize(null)
                      writeStoredVideoDialogSize(null)
                      setVideoDialogSize("default")
                    }}
                  >
                    <RotateCcw className="size-4" />
                    还原
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="放大弹窗"
                    disabled={
                      !videoDialogMaximized &&
                      videoDialogSize === "expanded" &&
                      customVideoSize === null
                    }
                    onClick={() => {
                      setVideoDialogMaximized(false)
                      setCustomVideoSize(null)
                      writeStoredVideoDialogSize(null)
                      setVideoDialogSize("expanded")
                    }}
                  >
                    <ZoomIn className="size-4" />
                    放大
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={
                      videoDialogMaximized ? "退出最大化" : "最大化弹窗"
                    }
                    onClick={() => setVideoDialogMaximized((prev) => !prev)}
                  >
                    {videoDialogMaximized ? (
                      <>
                        <Minimize2 className="size-4" />
                        退出最大化
                      </>
                    ) : (
                      <>
                        <Maximize2 className="size-4" />
                        最大化
                      </>
                    )}
                  </Button>
                  {videoItems.length > 1 ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => stepVideo(-1)}
                      >
                        <ChevronLeft className="size-4" />
                        上一个
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => stepVideo(1)}
                      >
                        下一个
                        <ChevronRight className="size-4" />
                      </Button>
                    </>
                  ) : null}
                  <Button
                    nativeButton={false}
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={mediaStreamUrl(activeVideo.id, true)}
                        download={activeVideo.name}
                      />
                    }
                  >
                    <Download className="size-4" />
                    下载
                  </Button>
                </div>
              </div>

              <div
                ref={videoBoxRef}
                className="flex min-h-0 flex-1 flex-col rounded-md border bg-black"
              >
                <video
                  ref={videoRef}
                  key={activeVideo.id}
                  src={mediaStreamUrl(activeVideo.id)}
                  autoPlay
                  playsInline
                  muted={videoMuted}
                  onClick={() => {
                    const el = videoRef.current
                    if (!el) return
                    if (el.paused) {
                      void el.play()
                    } else {
                      el.pause()
                    }
                  }}
                  onPlay={() => setVideoPlaying(true)}
                  onPause={() => setVideoPlaying(false)}
                  onLoadedMetadata={(event) => {
                    const d = event.currentTarget.duration
                    setVideoDuration(
                      Number.isFinite(d) ? d : (activeVideo.durationSec ?? 0)
                    )
                    setVideoTime(0)
                    event.currentTarget.volume = videoVolume
                  }}
                  onTimeUpdate={(event) => {
                    if (!isDraggingVideoRef.current) {
                      setVideoTime(event.currentTarget.currentTime)
                    }
                  }}
                  onEnded={() => setVideoPlaying(false)}
                  className={
                    videoDialogMaximized ||
                    customVideoSize?.height !== undefined
                      ? "min-h-0 w-full flex-1 cursor-pointer rounded-t-md object-contain"
                      : videoDialogSize === "expanded"
                        ? "max-h-[76vh] w-full cursor-pointer rounded-t-md object-contain"
                        : videoDialogSize === "compact"
                          ? "max-h-[45vh] w-full cursor-pointer rounded-t-md object-contain"
                          : "max-h-[62vh] w-full cursor-pointer rounded-t-md object-contain"
                  }
                >
                  <track kind="captions" label="无内置字幕" />
                </video>

                <div className="flex min-w-0 items-center gap-1.5 border-t border-white/10 bg-zinc-900/95 px-2.5 py-2 text-xs text-zinc-100 sm:gap-2 sm:px-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="shrink-0 text-zinc-100 hover:bg-white/15 hover:text-white"
                    aria-label={videoPlaying ? "暂停视频" : "播放视频"}
                    onClick={() => {
                      const el = videoRef.current
                      if (!el) return
                      if (el.paused) {
                        void el.play()
                      } else {
                        el.pause()
                      }
                    }}
                  >
                    {videoPlaying ? (
                      <Pause className="size-4" />
                    ) : (
                      <Play className="size-4" />
                    )}
                  </Button>

                  <span className="shrink-0 font-mono text-[11px] text-zinc-300 tabular-nums">
                    {formatDurationSec(dragVideoTime ?? videoTime)} /{" "}
                    {formatDurationSec(
                      videoDuration > 0
                        ? videoDuration
                        : (activeVideo.durationSec ?? 0)
                    )}
                  </span>

                  <div
                    className="relative flex min-w-0 flex-1 items-center"
                    onPointerMove={(event) => {
                      const totalSec =
                        videoDuration > 0
                          ? videoDuration
                          : (activeVideo.durationSec ?? 0)
                      if (totalSec <= 0) return
                      const rect = event.currentTarget.getBoundingClientRect()
                      if (rect.width <= 0) return
                      const ratio = Math.min(
                        1,
                        Math.max(0, (event.clientX - rect.left) / rect.width)
                      )
                      const timeSec = Math.round(ratio * totalSec)
                      setHoverProgress({ ratio, timeSec })
                      if (hoverTimerRef.current !== null) {
                        window.clearTimeout(hoverTimerRef.current)
                      }
                      hoverTimerRef.current = window.setTimeout(() => {
                        setDebouncedHoverSec(timeSec)
                      }, 100)
                    }}
                    onPointerLeave={() => {
                      if (hoverTimerRef.current !== null) {
                        window.clearTimeout(hoverTimerRef.current)
                      }
                      setHoverProgress(null)
                      setDebouncedHoverSec(null)
                    }}
                  >
                    {hoverProgress ? (
                      <div
                        data-testid="video-hover-preview"
                        className="pointer-events-none absolute bottom-full z-20 mb-2.5 -translate-x-1/2 overflow-hidden rounded-md border border-white/15 bg-zinc-950/95 p-1 shadow-lg"
                        style={{
                          left: `${Math.min(92, Math.max(8, hoverProgress.ratio * 100))}%`,
                        }}
                      >
                        <div className="h-20 w-36 overflow-hidden rounded-sm bg-black">
                          <MediaThumbImage
                            url={mediaThumbUrl(
                              activeVideo.id,
                              debouncedHoverSec ?? hoverProgress.timeSec
                            )}
                            alt={`${activeVideo.name} ${formatDurationSec(hoverProgress.timeSec)}`}
                            className="size-full object-cover"
                            ignoreScrollPause
                          />
                        </div>
                        <div className="pt-1 text-center font-mono text-[11px] text-zinc-100 tabular-nums">
                          {formatDurationSec(hoverProgress.timeSec)}
                        </div>
                      </div>
                    ) : null}
                    <input
                      type="range"
                      aria-label="视频进度"
                      min={0}
                      max={Math.max(
                        1,
                        videoDuration > 0
                          ? videoDuration
                          : (activeVideo.durationSec ?? 1)
                      )}
                      step={0.5}
                      value={Math.min(
                        dragVideoTime ?? videoTime,
                        Math.max(
                          1,
                          videoDuration > 0
                            ? videoDuration
                            : (activeVideo.durationSec ?? 1)
                        )
                      )}
                      onPointerDown={() => {
                        isDraggingVideoRef.current = true
                      }}
                      onChange={(event) => {
                        const next = Number(event.target.value)
                        if (isDraggingVideoRef.current) {
                          setDragVideoTime(next)
                          return
                        }
                        setVideoTime(next)
                        if (videoRef.current) {
                          videoRef.current.currentTime = next
                        }
                      }}
                      onPointerUp={() => {
                        if (!isDraggingVideoRef.current) return
                        isDraggingVideoRef.current = false
                        const target = dragVideoTime
                        setDragVideoTime(null)
                        if (target !== null) {
                          setVideoTime(target)
                          if (videoRef.current) {
                            videoRef.current.currentTime = target
                          }
                        }
                      }}
                      onPointerCancel={() => {
                        isDraggingVideoRef.current = false
                        setDragVideoTime(null)
                      }}
                      className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary"
                    />
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="shrink-0 text-zinc-100 hover:bg-white/15 hover:text-white"
                    aria-label={videoMuted ? "取消静音视频" : "静音视频"}
                    onClick={() => setVideoMuted((prev) => !prev)}
                  >
                    {videoMuted || videoVolume === 0 ? (
                      <VolumeX className="size-4" />
                    ) : (
                      <Volume2 className="size-4" />
                    )}
                  </Button>

                  <input
                    type="range"
                    aria-label="视频音量"
                    min={0}
                    max={1}
                    step={0.05}
                    value={videoMuted ? 0 : videoVolume}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      setVideoMuted(false)
                      setVideoVolume(next)
                      if (videoRef.current) {
                        videoRef.current.volume = next
                      }
                    }}
                    className="hidden h-1.5 w-14 shrink-0 cursor-pointer accent-primary sm:block"
                  />

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="shrink-0 text-zinc-100 hover:bg-white/15 hover:text-white"
                    aria-label="全屏播放"
                    onClick={() => {
                      const target = videoBoxRef.current ?? videoRef.current
                      if (document.fullscreenElement) {
                        void document.exitFullscreen()
                      } else {
                        void target?.requestFullscreen?.()
                      }
                    }}
                  >
                    <Maximize2 className="size-3.5" />
                  </Button>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="break-all">{activeVideo.path}</span>
                <span>
                  {formatBytes(activeVideo.size)}
                  {activeVideo.durationSec !== null
                    ? ` · ${formatDurationSec(activeVideo.durationSec)}`
                    : ""}
                  {` · ${activeVideoIndex + 1} / ${videoItems.length}`}
                </span>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            aria-label="拖拽调整弹窗宽度"
            onPointerDown={(event) => startVideoDialogResize("width", event)}
            className="absolute top-3 right-0 bottom-3 w-1.5 cursor-ew-resize border-0 bg-transparent p-0 hover:bg-primary/25"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="拖拽调整弹窗高度"
            onPointerDown={(event) => startVideoDialogResize("height", event)}
            className="absolute right-3 bottom-0 left-3 h-1.5 cursor-ns-resize border-0 bg-transparent p-0 hover:bg-primary/25"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="拖拽调整弹窗大小"
            onPointerDown={(event) => startVideoDialogResize("both", event)}
            className="absolute right-0 bottom-0 size-3.5 cursor-nwse-resize rounded-br-xl border-0 bg-transparent p-0 hover:bg-primary/35"
          />
        </DialogContent>
      </Dialog>

      <MediaFolderManagerDialog
        open={foldersOpen}
        onOpenChange={setFoldersOpen}
        folders={folders}
        itemCountsByFolder={itemCountsByFolder}
        lastScannedAt={query.data?.lastScannedAt ?? null}
      />

      <MediaDeleteDialog
        open={deleteDialog.open}
        permanent={deleteDialog.permanent}
        onOpenChange={(open) =>
          setDeleteDialog((prev) => ({
            ...prev,
            open,
            ...(open ? {} : { singleItemId: null }),
          }))
        }
        busy={deleteMutation.isPending}
        onConfirm={async () => {
          const ids = deleteDialog.singleItemId
            ? [deleteDialog.singleItemId]
            : selectedItems.map((i) => i.id)
          await deleteMutation.mutateAsync({
            ids,
            permanent: deleteDialog.permanent,
          })
          if (!deleteDialog.singleItemId) {
            selection.clearSelection()
          }
          setDeleteDialog((prev) => ({
            ...prev,
            open: false,
            singleItemId: null,
          }))
        }}
      />

      <MediaDeleteDirectoryDialog
        open={pendingDeleteDir !== null}
        permanent={pendingDeleteDir?.permanent ?? false}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteDir(null)
        }}
        busy={deleteDirMutation.isPending}
        onConfirm={async () => {
          if (!pendingDeleteDir) return
          const deletedPath = pendingDeleteDir.group.dirPath
          await deleteDirMutation.mutateAsync({
            dirPath: deletedPath,
            permanent: pendingDeleteDir.permanent,
          })
          if (
            selectedDirPath &&
            isMediaItemInDir(selectedDirPath, deletedPath)
          ) {
            setSelectedDirPath("")
          }
          selection.clearSelection()
          setPendingDeleteDir(null)
        }}
      />

      <MediaVideoSamplesDialog
        open={pendingVideoSamplesDir !== null}
        title={pendingVideoSamplesDir?.title ?? ""}
        dirPath={pendingVideoSamplesDir?.dirPath ?? ""}
        busy={videoSamplesAction.busy}
        onOpenChange={(open) => {
          if (!open) setPendingVideoSamplesDir(null)
        }}
        onConfirm={async (values) => {
          if (!pendingVideoSamplesDir) return
          const targetDirPath = pendingVideoSamplesDir.dirPath
          setActiveSamplesDirPath(targetDirPath || "__all__")
          const acceptedOrDone = await videoSamplesAction.run({
            ...(targetDirPath ? { dirPath: targetDirPath } : {}),
            count: values.count,
            maxWidth: values.maxWidth,
            overwrite: values.overwrite,
          })
          if (acceptedOrDone) {
            setPendingVideoSamplesDir(null)
          } else {
            setActiveSamplesDirPath(null)
          }
        }}
      />
    </div>
  )
}
