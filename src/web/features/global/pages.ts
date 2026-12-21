export const GLOBAL_PAGE_KEYS = [
  "overview",
  "disks",
  "alerts",
  "topology",
] as const

export type GlobalPageKey = (typeof GLOBAL_PAGE_KEYS)[number]

export const GLOBAL_PAGE_LABELS: Record<GlobalPageKey, string> = {
  overview: "主机总览",
  disks: "硬盘空间",
  alerts: "异常告警",
  topology: "网络拓扑",
}

export const resolveGlobalPageKey = (
  value: string | undefined
): GlobalPageKey => {
  if (
    value === "overview" ||
    value === "disks" ||
    value === "alerts" ||
    value === "topology"
  ) {
    return value
  }
  return "overview"
}
