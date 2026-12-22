import type { ToolCategory, ToolPackageManager } from "@shared/api-contract"

export const TOOL_CATEGORY_LABELS: Record<ToolCategory, string> = {
  search: "文件与搜索",
  media: "媒体与图片",
  container: "容器与代理",
  network: "网络与诊断",
  system: "系统与安全",
  archive: "归档与传输",
  dev: "开发与运行时",
}

export const TOOL_CATEGORY_ORDER: readonly ToolCategory[] = [
  "search",
  "media",
  "container",
  "network",
  "system",
  "archive",
  "dev",
]

export const TOOL_PACKAGE_MANAGER_LABELS: Record<ToolPackageManager, string> = {
  brew: "Homebrew",
  apt: "apt",
  dnf: "dnf",
  pacman: "pacman",
  apk: "apk",
  none: "无包管理器",
}
