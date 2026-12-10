/**
 * 路径 glob 匹配与 gitignore 风格排除规则编译器（零外部依赖）。
 */

const GLOB_META_RE = /[*?[{]/

export const hasGlobMeta = (pattern: string): boolean =>
  GLOB_META_RE.test(pattern)

/**
 * 提取 glob 模式中第一个通配符之前的静态目录前缀，
 * 用于在索引树上定位起始遍历目录。
 */
export const globStaticPrefix = (rawPattern: string): string => {
  const normalized = rawPattern.trim()
  if (!normalized || normalized === "/") return "/"
  const parts = normalized.split("/").filter(Boolean)
  const prefixParts: string[] = []
  for (const part of parts) {
    if (hasGlobMeta(part)) break
    prefixParts.push(part)
  }
  return prefixParts.length === 0 ? "/" : `/${prefixParts.join("/")}`
}

/** 把单个 glob 片段（含 `*`、`?`、`[...]`、`{a,b}`）及 `**` 编译为正则。 */
const globToRegExp = (
  rawPattern: string,
  options?: { anchoredStart?: boolean; anchoredEnd?: boolean }
): RegExp => {
  const anchoredStart = options?.anchoredStart ?? true
  const anchoredEnd = options?.anchoredEnd ?? true
  let re = anchoredStart ? "^" : ""
  let i = 0
  const len = rawPattern.length

  while (i < len) {
    const ch = rawPattern[i]
    if (ch === "*") {
      if (rawPattern[i + 1] === "*") {
        if (rawPattern[i + 2] === "/") {
          re += "(?:.*/)?"
          i += 3
        } else {
          re += ".*"
          i += 2
        }
      } else {
        re += "[^/]*"
        i += 1
      }
      continue
    }
    if (ch === "?") {
      re += "[^/]"
      i += 1
      continue
    }
    if (ch === "[") {
      const close = rawPattern.indexOf("]", i + 1)
      if (close !== -1) {
        let body = rawPattern.slice(i + 1, close)
        if (body.startsWith("!")) body = `^${body.slice(1)}`
        re += `[${body}]`
        i = close + 1
        continue
      }
    }
    if (ch === "{") {
      const close = rawPattern.indexOf("}", i + 1)
      if (close !== -1) {
        const alts = rawPattern
          .slice(i + 1, close)
          .split(",")
          .map((alt) => alt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        re += `(?:${alts.join("|")})`
        i = close + 1
        continue
      }
    }
    if ("\\^$.|+()".includes(ch)) {
      re += `\\${ch}`
    } else {
      re += ch
    }
    i += 1
  }

  if (anchoredEnd) re += "$"
  return new RegExp(re)
}

export const compilePathGlob = (
  rawPattern: string
): ((target: string) => boolean) => {
  let pattern = rawPattern.trim()
  while (pattern.length > 1 && pattern.endsWith("/")) {
    pattern = pattern.slice(0, -1)
  }
  const re = globToRegExp(pattern)
  return (target: string) => re.test(target)
}

type CompiledGitignoreRule = {
  negated: boolean
  dirOnly: boolean
  absolute: boolean
  matchRelative: RegExp
  matchAbsolute: RegExp
}

export type GitignoreMatcher = {
  hasNegation: boolean
  isIgnored: (absPath: string, relPath: string, isDir: boolean) => boolean
}

/**
 * 编译 gitignore 风格排除规则：
 * - `#` 开头为注释，空行忽略
 * - `!` 开头为取反规则（按顺序覆盖前面的忽略规则）
 * - 末尾 `/` 表示仅匹配目录
 * - 含 `/`（非末尾）或 `/` 开头表示锚定路径；否则匹配任意层级的 basename
 */
export const compileGitignoreRules = (
  patterns: readonly string[]
): GitignoreMatcher => {
  const rules: CompiledGitignoreRule[] = []
  let hasNegation = false

  for (const rawLine of patterns) {
    let line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    if (line.startsWith("\\#")) line = line.slice(1)

    let negated = false
    if (line.startsWith("!")) {
      negated = true
      hasNegation = true
      line = line.slice(1).trim()
    }
    if (!line) continue

    const dirOnly = line.endsWith("/")
    if (dirOnly) line = line.slice(0, -1)
    if (!line) continue

    const absolute = line.startsWith("/")
    const hasSlash = line.includes("/")
    const clean = absolute ? line.slice(1) : line

    if (absolute) {
      const re = globToRegExp(`/${clean}`)
      const subRe = globToRegExp(`/${clean}/.*`)
      rules.push({
        negated,
        dirOnly,
        absolute: true,
        matchRelative: new RegExp(`${re.source}|${subRe.source}`),
        matchAbsolute: new RegExp(`${re.source}|${subRe.source}`),
      })
    } else if (hasSlash) {
      const re = globToRegExp(clean)
      const subRe = globToRegExp(`${clean}/.*`)
      rules.push({
        negated,
        dirOnly,
        absolute: false,
        matchRelative: new RegExp(`${re.source}|${subRe.source}`),
        matchAbsolute: new RegExp(
          `(?:^|.*/)${clean.replace(/^\*\*\//, "")}(?:/.*)?$`
        ),
      })
      // 用 glob 正确编译带斜杠的相对模式
      const relRe = globToRegExp(clean)
      const relSubRe = globToRegExp(`${clean}/**`)
      const absRe = globToRegExp(`/**/${clean}`)
      const absSubRe = globToRegExp(`/**/${clean}/**`)
      rules[rules.length - 1] = {
        negated,
        dirOnly,
        absolute: false,
        matchRelative: new RegExp(`${relRe.source}|${relSubRe.source}`),
        matchAbsolute: new RegExp(`${absRe.source}|${absSubRe.source}`),
      }
    } else {
      const segRe = globToRegExp(clean, {
        anchoredStart: true,
        anchoredEnd: true,
      })
      const segAny = new RegExp(`(?:^|/)${segRe.source.slice(1, -1)}(?:/|$)`)
      rules.push({
        negated,
        dirOnly,
        absolute: false,
        matchRelative: segAny,
        matchAbsolute: segAny,
      })
    }
  }

  return {
    hasNegation,
    isIgnored: (absPath: string, relPath: string, isDir: boolean): boolean => {
      if (rules.length === 0) return false
      let ignored = false
      for (const rule of rules) {
        if (rule.dirOnly && !isDir) {
          const parentRel = relPath.includes("/")
            ? relPath.slice(0, relPath.lastIndexOf("/"))
            : ""
          const parentAbs = absPath.slice(0, absPath.lastIndexOf("/")) || "/"
          const parentHit = rule.absolute
            ? rule.matchAbsolute.test(parentAbs)
            : (parentRel ? rule.matchRelative.test(parentRel) : false) ||
              rule.matchAbsolute.test(parentAbs)
          if (parentHit) ignored = !rule.negated
          continue
        }

        const hit = rule.absolute
          ? rule.matchAbsolute.test(absPath)
          : rule.matchRelative.test(relPath) || rule.matchAbsolute.test(absPath)
        if (hit) ignored = !rule.negated
      }
      return ignored
    },
  }
}
