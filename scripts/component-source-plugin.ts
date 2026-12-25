import path from "node:path"
import type { Plugin } from "vite"

export type ComponentSourcePluginOptions = {
  /** 需要扫描注入的绝对目录列表（默认只处理 .tsx / .jsx）。 */
  include: string[]
  /** 可选排除的绝对路径或文件名判定。 */
  exclude?: (absPath: string) => boolean
  /** 将文件绝对路径转为稳定的 source 字符串；返回 null 则跳过该文件。 */
  normalizeSource?: (absPath: string) => string | null
}

const DEFAULT_EXT_RE = /\.[tj]sx$/
const TEST_FILE_RE = /\.(test|spec)\.[tj]sx$/
const JSX_RUNTIME_RE = /\b(?:_?jsx|_?jsxs|_?jsxDEV|createElement)\s*\(/
const TOP_LEVEL_COMPONENT_RE =
  /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|const|let|var)\s+([A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*)\b/gm

const BUILTIN_SKIP_NAMES = new Set([
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Date",
  "RegExp",
  "Error",
  "Promise",
  "Array",
  "Object",
  "Symbol",
  "Proxy",
  "Reflect",
])

const toPosix = (value: string): string => value.replace(/\\/g, "/")

const defaultNormalizeSource = (
  absPath: string,
  rootDirs: string[]
): string | null => {
  const file = toPosix(absPath)
  for (const dir of rootDirs) {
    const prefix = dir.endsWith("/") ? dir : `${dir}/`
    if (file.startsWith(prefix)) {
      return `${path.posix.basename(dir)}/${file.slice(prefix.length)}`
    }
  }
  return null
}

const isIncluded = (absPath: string, rootDirs: string[]): boolean => {
  const file = toPosix(absPath)
  return rootDirs.some((dir) => {
    const prefix = dir.endsWith("/") ? dir : `${dir}/`
    return file.startsWith(prefix)
  })
}

const extractComponentNames = (code: string): string[] => {
  const names = new Set<string>()
  TOP_LEVEL_COMPONENT_RE.lastIndex = 0
  let match = TOP_LEVEL_COMPONENT_RE.exec(code)
  while (match !== null) {
    const name = match[1]
    if (
      name &&
      !BUILTIN_SKIP_NAMES.has(name) &&
      !name.endsWith("Context") &&
      !name.endsWith("Error")
    ) {
      names.add(name)
    }
    match = TOP_LEVEL_COMPONENT_RE.exec(code)
  }
  return [...names]
}

const buildTagFooter = (names: string[], source: string): string => {
  const encodedSource = JSON.stringify(source)
  const lines = names.map((name) => {
    const encodedName = JSON.stringify(name)
    return `if((typeof ${name}==="function"||(typeof ${name}==="object"&&${name}!==null&&"$$typeof" in ${name}))&&!Object.isFrozen(${name})){${name}.__uiSource=${encodedSource};if(!${name}.displayName)${name}.displayName=${encodedName};}`
  })
  return `\n;${lines.join("\n")}\n`
}

/**
 * 零依赖 Vite 插件（兼容 Vite 5/6/7/8，不依赖 Babel）：
 * 在 JSX 编译后（enforce: "post"）为顶层 React 组件末尾追加 `__uiSource` 与 `displayName`。
 */
export const componentSourcePlugin = (
  options: ComponentSourcePluginOptions
): Plugin => {
  const normalizedDirs = options.include.map((dir) =>
    toPosix(path.resolve(dir))
  )

  return {
    name: "freewind-component-source",
    enforce: "post",
    transform(code, id) {
      // 仅对客户端环境生效，避免污染 SSR / worker 产物。
      const envName = (this as { environment?: { name?: string } }).environment
        ?.name
      if (envName === "ssr") return null

      const cleanId = id.split("?")[0] ?? id
      if (!DEFAULT_EXT_RE.test(cleanId)) return null
      if (TEST_FILE_RE.test(cleanId)) return null
      if (cleanId.includes("/node_modules/")) return null
      if (cleanId.endsWith("/component-overlay.tsx")) return null

      const absPath = toPosix(path.resolve(cleanId))
      if (!isIncluded(absPath, normalizedDirs)) return null
      if (options.exclude?.(absPath)) return null
      if (!JSX_RUNTIME_RE.test(code)) return null

      const source = options.normalizeSource
        ? options.normalizeSource(absPath)
        : defaultNormalizeSource(absPath, normalizedDirs)
      if (!source) return null

      const names = extractComponentNames(code)
      if (names.length === 0) return null

      return {
        code: `${code}${buildTagFooter(names, source)}`,
        map: null,
      }
    },
  }
}
