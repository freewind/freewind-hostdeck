export type IndexSearchMode = "fuzzy" | "substring" | "wildcard" | "exact"

/**
 * 计算 UTF-8 字节片段的 32 位字符存在性位图：
 * - bit 0..25: ASCII a-z（忽略大小写）
 * - bit 26..29: ASCII 数字 0-9（分 4 桶）
 * - bit 30..31: 非 ASCII UTF-8 字节（分 2 桶，便于中文/Unicode 同样参与初筛）
 *
 * 用于在字节扫描热循环里做 O(1) 剪枝，跳过绝大多数不可能命中的文件名。
 */
export const computeCharMask = (
  buf: Uint8Array,
  start: number,
  end: number
): number => {
  let mask = 0
  for (let i = start; i < end; i++) {
    const raw = buf[i]
    if (raw >= 65 && raw <= 90) {
      mask |= 1 << (raw - 65)
    } else if (raw >= 97 && raw <= 122) {
      mask |= 1 << (raw - 97)
    } else if (raw >= 48 && raw <= 57) {
      mask |= 1 << (26 + ((raw - 48) & 3))
    } else if (raw >= 128) {
      mask |= 1 << (30 + (raw & 1))
    }
  }
  return mask >>> 0
}

/** 将单个 ASCII 大写字母转小写，其余字节保持原样。 */
const foldAscii = (byte: number): number =>
  byte >= 65 && byte <= 90 ? byte + 32 : byte

const isWordSeparator = (byte: number): boolean =>
  byte === 45 || // -
  byte === 95 || // _
  byte === 46 || // .
  byte === 32 || // space
  byte === 47 // /

const isAsciiUpper = (byte: number): boolean => byte >= 65 && byte <= 90
const isAsciiLower = (byte: number): boolean => byte >= 97 && byte <= 122

export type CompiledNameQuery = {
  mode: IndexSearchMode
  caseSensitive: boolean
  /** 仅针对文件名的查询词（若用户输入包含 /，此处是最后一段）。 */
  nameQuery: string
  /** 若用户输入包含 /，此处是前置路径片段（如 "server/files" 中的 ["server"]）。 */
  pathTokens: string[]
  /** 拆分后的字节级 token（fuzzy 模式按空格拆多词，其余模式为单词）。 */
  tokens: Uint8Array[]
  /** 所有必须出现的字符位图；用于热循环 O(1) 预过滤。 */
  requiredMask: number
  /** wildcard 模式编译后的单 token 字节数组。 */
  wildcardPattern: Uint8Array | null
}

/** 构造用于位图预过滤的查询掩码：wildcard 模式跳过 `*` 与 `?`。 */
const computeQueryMask = (
  tokens: Uint8Array[],
  mode: IndexSearchMode
): number => {
  let mask = 0
  for (const token of tokens) {
    for (let i = 0; i < token.length; i++) {
      const b = token[i]
      if (mode === "wildcard" && (b === 42 || b === 63)) continue
      if (b >= 65 && b <= 90) {
        mask |= 1 << (b - 65)
      } else if (b >= 97 && b <= 122) {
        mask |= 1 << (b - 97)
      } else if (b >= 48 && b <= 57) {
        mask |= 1 << (26 + ((b - 48) & 3))
      } else if (b >= 128) {
        mask |= 1 << (30 + (b & 1))
      }
    }
  }
  return mask >>> 0
}

/** 编译搜索词为字节级匹配结构，避免在百万级热循环里重复编码。 */
export const compileNameQuery = (
  rawQuery: string,
  mode: IndexSearchMode,
  caseSensitive: boolean
): CompiledNameQuery => {
  const trimmed = rawQuery.trim()
  let pathTokens: string[] = []
  let namePart = trimmed

  // 支持类似 "server/files" 的路径片段搜索：先用最后一段在文件名池快筛，再验父路径
  if (trimmed.includes("/") && mode !== "exact") {
    const segments = trimmed.split("/").filter((s) => s.length > 0)
    if (segments.length > 1) {
      namePart = segments[segments.length - 1]
      pathTokens = segments
        .slice(0, -1)
        .map((s) => (caseSensitive ? s : s.toLowerCase()))
    }
  }

  const encoder = new TextEncoder()
  const rawTokens =
    mode === "fuzzy"
      ? namePart.split(/\s+/).filter((t) => t.length > 0)
      : [namePart]

  const tokens = rawTokens.map((t) => {
    const normalized = caseSensitive ? t : t.toLowerCase()
    return encoder.encode(normalized)
  })

  return {
    mode,
    caseSensitive,
    nameQuery: namePart,
    pathTokens,
    tokens,
    requiredMask: computeQueryMask(tokens, mode),
    wildcardPattern: mode === "wildcard" ? (tokens[0] ?? null) : null,
  }
}

/** 精确匹配（字节级，不分配字符串）。命中返回高分，否则返回 -1。 */
const matchExactBytes = (
  buf: Uint8Array,
  start: number,
  end: number,
  needle: Uint8Array,
  caseSensitive: boolean
): number => {
  const len = end - start
  if (len !== needle.length) return -1
  for (let i = 0; i < len; i++) {
    const hb = caseSensitive ? buf[start + i] : foldAscii(buf[start + i])
    if (hb !== needle[i]) return -1
  }
  return 10_000
}

/** 子串匹配（字节级）。命中返回按精确/前缀/短文件名加权的分数，否则返回 -1。 */
const matchSubstringBytes = (
  buf: Uint8Array,
  start: number,
  end: number,
  needle: Uint8Array,
  caseSensitive: boolean
): number => {
  const nLen = needle.length
  const hLen = end - start
  if (nLen === 0) return 0
  if (nLen > hLen) return -1

  const first = needle[0]
  const limit = end - nLen
  for (let i = start; i <= limit; i++) {
    const hb = caseSensitive ? buf[i] : foldAscii(buf[i])
    if (hb !== first) continue
    let ok = true
    for (let j = 1; j < nLen; j++) {
      const b = caseSensitive ? buf[i + j] : foldAscii(buf[i + j])
      if (b !== needle[j]) {
        ok = false
        break
      }
    }
    if (ok) {
      let score = 500
      if (hLen === nLen) score += 5000
      else if (i === start) score += 1000
      else if (isWordSeparator(buf[i - 1])) score += 400
      score -= Math.min(hLen, 200)
      return score
    }
  }
  return -1
}

/** 通配符匹配（`*` 匹配任意长度、`?` 匹配单字节/字符，双指针 O(N) 无回溯爆炸）。 */
const matchWildcardBytes = (
  buf: Uint8Array,
  start: number,
  end: number,
  pattern: Uint8Array,
  caseSensitive: boolean
): number => {
  let hi = start
  let pi = 0
  let starIdx = -1
  let matchIdx = start
  const pLen = pattern.length

  while (hi < end) {
    if (pi < pLen && pattern[pi] === 42) {
      starIdx = pi
      matchIdx = hi
      pi++
    } else if (
      pi < pLen &&
      (pattern[pi] === 63 ||
        (caseSensitive ? buf[hi] : foldAscii(buf[hi])) === pattern[pi])
    ) {
      hi++
      pi++
    } else if (starIdx !== -1) {
      pi = starIdx + 1
      matchIdx++
      hi = matchIdx
    } else {
      return -1
    }
  }

  while (pi < pLen && pattern[pi] === 42) pi++
  if (pi !== pLen) return -1

  return 1000 - Math.min(end - start, 200)
}

/**
 * 子序列模糊匹配（fzf / VS Code Cmd+P 风格）：
 * 连续命中、首字母、分隔符/驼峰边界加分，长文件名略减分。
 */
const matchFuzzyTokenBytes = (
  buf: Uint8Array,
  start: number,
  end: number,
  needle: Uint8Array,
  caseSensitive: boolean
): number => {
  const nLen = needle.length
  const hLen = end - start
  if (nLen === 0) return 0
  if (nLen > hLen) return -1

  let ni = 0
  let score = 0
  let consecutive = 0
  let firstMatchOffset = -1

  for (let hi = start; hi < end; hi++) {
    const raw = buf[hi]
    const hb = caseSensitive ? raw : foldAscii(raw)
    if (hb === needle[ni]) {
      if (firstMatchOffset === -1) firstMatchOffset = hi - start
      score += 10
      if (consecutive > 0) {
        score += 15 + Math.min(consecutive * 4, 24)
      }
      if (hi === start) {
        score += 30
      } else {
        const prev = buf[hi - 1]
        if (isWordSeparator(prev)) {
          score += 24
        } else if (isAsciiUpper(raw) && isAsciiLower(prev)) {
          score += 20
        }
      }
      consecutive++
      ni++
      if (ni === nLen) {
        if (hLen === nLen) score += 200
        score -= Math.min(firstMatchOffset, 40)
        score -= Math.min(hLen - nLen, 120)
        return score
      }
    } else {
      consecutive = 0
    }
  }

  return -1
}

/**
 * 在字节切片上评估查询是否命中。返回正整数/0 分数表示命中，返回 -1 表示未命中。
 */
export const scoreCompiledNameMatch = (
  buf: Uint8Array,
  start: number,
  end: number,
  compiled: CompiledNameQuery
): number => {
  if (compiled.tokens.length === 0) return -1

  if (compiled.mode === "exact") {
    return matchExactBytes(
      buf,
      start,
      end,
      compiled.tokens[0],
      compiled.caseSensitive
    )
  }

  if (compiled.mode === "substring") {
    return matchSubstringBytes(
      buf,
      start,
      end,
      compiled.tokens[0],
      compiled.caseSensitive
    )
  }

  if (compiled.mode === "wildcard") {
    if (!compiled.wildcardPattern) return -1
    return matchWildcardBytes(
      buf,
      start,
      end,
      compiled.wildcardPattern,
      compiled.caseSensitive
    )
  }

  // fuzzy 模式支持空格分隔的多词，所有词都命中才算命中，分数累加
  let totalScore = 0
  for (const token of compiled.tokens) {
    const part = matchFuzzyTokenBytes(
      buf,
      start,
      end,
      token,
      compiled.caseSensitive
    )
    if (part < 0) return -1
    totalScore += part
  }
  return totalScore
}

/** 校验候选完整路径是否依次包含用户查询中的前置路径段（如 "server/files" 的 "server"）。 */
export const matchesPathTokens = (
  fullPath: string,
  pathTokens: readonly string[],
  caseSensitive: boolean
): boolean => {
  if (pathTokens.length === 0) return true
  const haystack = caseSensitive ? fullPath : fullPath.toLowerCase()
  let cursor = 0
  for (const token of pathTokens) {
    const found = haystack.indexOf(token, cursor)
    if (found < 0) return false
    cursor = found + token.length
  }
  return true
}

/** 供测试或 Delta 层直接对 JS 字符串做一致的匹配打分。 */
export const scoreFileNameString = (
  name: string,
  compiled: CompiledNameQuery
): number => {
  const bytes = Buffer.from(name, "utf8")
  return scoreCompiledNameMatch(bytes, 0, bytes.length, compiled)
}
