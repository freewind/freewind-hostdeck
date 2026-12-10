export const FILE_DRAG_MIME = "application/x-hostdeck-file-paths"

export const writeDragPaths = (
  dataTransfer: DataTransfer | null | undefined,
  paths: readonly string[]
): void => {
  if (!dataTransfer || paths.length === 0) return
  const payload = JSON.stringify(paths)
  dataTransfer.effectAllowed = "copyMove"
  try {
    dataTransfer.setData(FILE_DRAG_MIME, payload)
  } catch {
    // 忽略部分浏览器对自定义 MIME 的限制
  }
  try {
    dataTransfer.setData("text/plain", payload)
  } catch {
    // 忽略测试环境 mock 异常
  }
}

export const readDragPaths = (
  dataTransfer: DataTransfer | null | undefined,
  fallback: readonly string[]
): string[] => {
  if (dataTransfer) {
    for (const mime of [FILE_DRAG_MIME, "text/plain"]) {
      try {
        const raw = dataTransfer.getData(mime)
        if (raw?.startsWith("[")) {
          const parsed: unknown = JSON.parse(raw)
          if (
            Array.isArray(parsed) &&
            parsed.every((item): item is string => typeof item === "string")
          ) {
            return parsed
          }
        }
      } catch {
        // 回退读取其它 MIME 或内存列表
      }
    }
  }
  return [...fallback]
}
