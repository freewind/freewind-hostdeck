export const GLOBAL_PAGE_KEYS = [
  "overview",
  "hosts",
  "hardware",
  "disks",
  "files",
  "file-sync",
  "fs-index",
  "store",
  "tools",
  "network",
  "services",
  "ports",
  "security",
  "features",
  "speedtest",
  "alerts",
  "topology",
  "data-sync",
  "group-stage",
] as const

export type GlobalPageKey = (typeof GLOBAL_PAGE_KEYS)[number]

export const GLOBAL_PAGE_LABELS: Record<GlobalPageKey, string> = {
  overview: "主机总览",
  hosts: "主机管理",
  hardware: "硬件对比",
  disks: "硬盘空间",
  files: "文件复制",
  "file-sync": "重要资料",
  "fs-index": "索引对比",
  store: "应用商店",
  tools: "工具对比",
  network: "网络配置",
  services: "服务矩阵",
  ports: "端口矩阵",
  security: "安全基线",
  features: "功能矩阵",
  speedtest: "主机测速",
  alerts: "异常告警",
  topology: "网络拓扑",
  "data-sync": "数据同步",
  "group-stage": "群聊编排",
}

export const resolveGlobalPageKey = (
  value: string | undefined
): GlobalPageKey => {
  if (
    value === "overview" ||
    value === "hosts" ||
    value === "hardware" ||
    value === "disks" ||
    value === "files" ||
    value === "file-sync" ||
    value === "fs-index" ||
    value === "store" ||
    value === "tools" ||
    value === "network" ||
    value === "services" ||
    value === "ports" ||
    value === "security" ||
    value === "features" ||
    value === "speedtest" ||
    value === "alerts" ||
    value === "topology" ||
    value === "data-sync" ||
    value === "group-stage"
  ) {
    return value
  }
  return "overview"
}
