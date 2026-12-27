import { Badge, type BadgeProps } from "@freewind-ui/primitives/badge"
import type {
  DownloadPlatform,
  DownloadResourceStatus,
  DownloadTaskStatus,
} from "@shared/api-contract/schemas/downloads"
import {
  DOWNLOAD_PLATFORM_LABELS,
  DOWNLOAD_RESOURCE_STATUS_LABELS,
  DOWNLOAD_TASK_STATUS_LABELS,
} from "@shared/downloads"

const PLATFORM_VARIANT: Record<DownloadPlatform, BadgeProps["variant"]> = {
  douyin: "info",
  bilibili: "info",
  youtube: "destructive",
  torrent: "warning",
  magnet: "warning",
  direct: "secondary",
  other: "muted",
}

const RESOURCE_STATUS_VARIANT: Record<
  DownloadResourceStatus,
  BadgeProps["variant"]
> = {
  indexed: "outline",
  queued: "warning",
  downloading: "info",
  downloaded: "success",
  failed: "destructive",
  paused: "muted",
}

const TASK_STATUS_VARIANT: Record<DownloadTaskStatus, BadgeProps["variant"]> = {
  queued: "warning",
  running: "info",
  completed: "success",
  failed: "destructive",
  cancelled: "muted",
}

export const PlatformBadge = ({ platform }: { platform: DownloadPlatform }) => (
  <Badge variant={PLATFORM_VARIANT[platform]} size="sm">
    {DOWNLOAD_PLATFORM_LABELS[platform]}
  </Badge>
)

export const ResourceStatusBadge = ({
  status,
}: {
  status: DownloadResourceStatus
}) => (
  <Badge variant={RESOURCE_STATUS_VARIANT[status]} size="sm">
    {DOWNLOAD_RESOURCE_STATUS_LABELS[status]}
  </Badge>
)

export const TaskStatusBadge = ({ status }: { status: DownloadTaskStatus }) => (
  <Badge variant={TASK_STATUS_VARIANT[status]} size="sm">
    {DOWNLOAD_TASK_STATUS_LABELS[status]}
  </Badge>
)
