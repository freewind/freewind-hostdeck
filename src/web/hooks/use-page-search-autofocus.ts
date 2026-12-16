import { useEffect, useState } from "react"

let appBooted = false

/**
 * 首次打开应用时把焦点留给侧边栏「搜索功能」，避免页面内容里的搜索框抢走焦点。
 * 后续切换页面时可正常自动聚焦到页面搜索框。
 */
export const usePageSearchAutoFocus = (): boolean => {
  const [enabled] = useState(() => appBooted)
  useEffect(() => {
    appBooted = true
  }, [])
  return enabled
}
