export const syncPhaseLabel = (phase: string, mode: string): string => {
  switch (phase) {
    case "checking":
      return "检查目录变更"
    case "scanning":
      return mode === "incremental"
        ? "增量扫描目录"
        : mode === "directory"
          ? "更新指定目录"
          : "全量扫描磁盘"
    case "aggregating":
      return "汇总目录大小"
    case "writing":
      return "写入索引文件"
    case "requires_full_scan":
      return "需要全量重扫"
    case "cancelled":
      return "已取消"
    case "done":
      return "完成"
    default:
      return "正在同步索引"
  }
}

export const formatAge = (ageMs: number | null): string | null => {
  if (ageMs === null || ageMs < 0) return null
  const sec = Math.floor(ageMs / 1000)
  if (sec < 5) return "刚刚"
  if (sec < 60) return `${sec} 秒前`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  return `${Math.floor(hour / 24)} 天前`
}
