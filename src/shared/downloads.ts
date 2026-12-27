import type {
  DownloadGroupKind,
  DownloadPlatform,
  DownloadResourceStatus,
  DownloadTaskStatus,
} from "./api-contract/schemas/downloads"

export const DOWNLOAD_PLATFORM_LABELS: Record<DownloadPlatform, string> = {
  douyin: "抖音",
  bilibili: "B 站",
  youtube: "YouTube",
  torrent: "BT 种子",
  magnet: "磁力链接",
  direct: "直链",
  other: "其他",
}

export const DOWNLOAD_GROUP_KIND_LABELS: Record<DownloadGroupKind, string> = {
  profile: "主页",
  playlist: "播放列表",
  channel: "频道",
  collection: "合集",
  album: "专辑",
  folder: "收藏夹",
}

export const DOWNLOAD_RESOURCE_STATUS_LABELS: Record<
  DownloadResourceStatus,
  string
> = {
  indexed: "仅索引",
  queued: "排队中",
  downloading: "下载中",
  downloaded: "已下载",
  failed: "失败",
  paused: "已暂停",
}

export const DOWNLOAD_TASK_STATUS_LABELS: Record<DownloadTaskStatus, string> = {
  queued: "排队中",
  running: "执行中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
}

export const formatDownloadDuration = (
  seconds: number | null | undefined
): string => {
  if (
    seconds === null ||
    seconds === undefined ||
    !Number.isFinite(seconds) ||
    seconds < 0
  ) {
    return "—"
  }
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  }
  return `${m}:${String(s).padStart(2, "0")}`
}

export const parseDownloadTagsText = (raw: string): string[] => [
  ...new Set(
    raw
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  ),
]

export const sanitizeDownloadFilename = (name: string): string => {
  const cleaned = name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: 需要过滤文件名中的控制字符
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
  return cleaned || "download"
}
