export const MAX_NAPCAT_IMAGE_BYTES = 5 * 1024 * 1024

export type EncodedImageInput = {
  /** 传给 OneBot11 的 `file` 值（`base64://...` 或 `http(s)://...`）。 */
  source: string
  /** 供浏览器 `<img>` 预览的地址（`data:...` 或 `http(s)://...`）。 */
  previewUrl: string
  /** 文件名或 URL 摘要。 */
  label: string
}

export const readImageFileAsBase64 = (
  file: File
): Promise<EncodedImageInput> => {
  if (!file.type.startsWith("image/")) {
    return Promise.reject(new Error("请选择图片文件"))
  }
  if (file.size > MAX_NAPCAT_IMAGE_BYTES) {
    return Promise.reject(new Error("图片不能超过 5 MB"))
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : ""
      const commaIdx = result.indexOf(",")
      if (!result.startsWith("data:") || commaIdx < 0) {
        reject(new Error("读取图片内容失败"))
        return
      }
      const rawBase64 = result.slice(commaIdx + 1)
      resolve({
        source: `base64://${rawBase64}`,
        previewUrl: result,
        label: file.name || "本地图片",
      })
    }
    reader.onerror = () => reject(new Error("读取图片文件失败"))
    reader.readAsDataURL(file)
  })
}

export const isHttpImageUrl = (value: string): boolean => {
  const trimmed = value.trim()
  return trimmed.startsWith("http://") || trimmed.startsWith("https://")
}
