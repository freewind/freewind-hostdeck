// 与官方 create-icon-loader.tsx 的唯一差别：把 import(`./__${libraryName}__`)
// 换成显式的加载器映射。Vite 无法静态分析模板字符串拼出的动态 import，
// 原写法在这个项目里会退化成运行时解析。其余结构、use() 缓存、
// Hugeicons 的数据分支都与官方保持一致。

import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"
import { use } from "react"

export const iconLibraries = [
  "lucide",
  "tabler",
  "hugeicons",
  "phosphor",
  "remixicon",
] as const

export type IconLibraryName = (typeof iconLibraries)[number]

type IconEntry = React.ComponentType<React.ComponentProps<"svg">> | IconSvgElement

// 模块导出的是具体对象，没有字符串索引签名，这里统一收成 Record 以便按名字取。
async function loadModule(loader: () => Promise<object>) {
  return (await loader()) as Record<string, unknown>
}

const loaders: Record<IconLibraryName, () => Promise<Record<string, unknown>>> = {
  lucide: () => loadModule(() => import("./__lucide__")),
  tabler: () => loadModule(() => import("./__tabler__")),
  hugeicons: () => loadModule(() => import("./__hugeicons__")),
  phosphor: () => loadModule(() => import("./__phosphor__")),
  remixicon: () => loadModule(() => import("./__remixicon__")),
}

// 每个库一份缓存：同一个图标名只加载一次，切换风格时不会重复请求同一个 chunk。
const caches = new Map<IconLibraryName, Map<string, Promise<IconEntry | null>>>()

function cacheFor(library: IconLibraryName) {
  const existing = caches.get(library)
  if (existing) return existing

  const created = new Map<string, Promise<IconEntry | null>>()
  caches.set(library, created)
  return created
}

// strokeWidth 不单独声明，直接用 React 的 SVG 属性类型（string | number），
// 否则与 <IconPlaceholder> 透传下来的类型对不上。
type IconLoaderProps = { name: string } & React.ComponentProps<"svg">

export function createIconLoader(libraryName: IconLibraryName) {
  const cache = cacheFor(libraryName)

  return function IconLoader({ name, strokeWidth = 2, ...props }: IconLoaderProps) {
    if (!cache.has(name)) {
      cache.set(
        name,
        loaders[libraryName]().then((mod) => (mod[name] as IconEntry | undefined) ?? null),
      )
    }

    const entry = use(cache.get(name) as Promise<IconEntry | null>)

    if (!entry) return null

    // Hugeicons 导出的是一段图标数据而不是组件，要靠 HugeiconsIcon 渲染。
    // strokeWidth 来自 SVG 属性，可能是字符串，HugeiconsIcon 只接受数字。
    if (Array.isArray(entry)) {
      return <HugeiconsIcon icon={entry} strokeWidth={Number(strokeWidth)} {...props} />
    }

    // 到这里只剩组件，但 Array.isArray 无法从联合类型里排除数组成员，需显式收窄。
    // strokeWidth 已被解构出来，不在 props 里，两个分支都要显式传回。
    const Icon = entry as React.ComponentType<React.ComponentProps<"svg">>
    return <Icon strokeWidth={strokeWidth} {...props} />
  }
}
