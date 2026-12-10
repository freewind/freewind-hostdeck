// 官方这份状态放在 app/(app)/(create)/lib/search-params.ts 里，靠 nuqs 读写 URL 参数，
// 依赖 next/navigation 与 24K 的 registry/config。本项目是 Vite SPA，没有那套路由，
// 所以换成 localStorage + 自定义事件：写入方调用 setIconLibrary，读取方用 useIconLibrary。
//
// 键名独立命名（freewind-icon-library），避免与站点其它 localStorage 键冲突。

import { useEffect, useState } from "react"
import type { IconLibraryName } from "./icons/create-icon-loader"
import { iconLibraries } from "./icons/create-icon-loader"

const STORAGE_KEY = "freewind-icon-library"
const CHANGE_EVENT = "freewind-icon-library-change"

function isIconLibrary(value: string | null): value is IconLibraryName {
  return value !== null && (iconLibraries as readonly string[]).includes(value)
}

function read(): IconLibraryName {
  const stored = localStorage.getItem(STORAGE_KEY)
  return isIconLibrary(stored) ? stored : "lucide"
}

export function useIconLibrary(): IconLibraryName {
  const [library, setLibrary] = useState<IconLibraryName>(read)

  useEffect(() => {
    const sync = () => setLibrary(read())
    window.addEventListener(CHANGE_EVENT, sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync)
      window.removeEventListener("storage", sync)
    }
  }, [])

  return library
}

export function setIconLibrary(library: IconLibraryName) {
  localStorage.setItem(STORAGE_KEY, library)
  window.dispatchEvent(new Event(CHANGE_EVENT))
}
