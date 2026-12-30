import { existsSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import type { FrpConfigInput } from "@shared/api-contract"
import { serializeFrpcToml } from "@shared/frp-format"
import { parse } from "smol-toml"

/**
 * frpc 配置文件的读写。
 *
 * 文本怎么解析、怎么序列化交给 @shared/frp-format；这里只负责文件本身，
 * 以及「写回时以磁盘原文档为底、保留未建模字段」这件事。
 */

export const readConfigText = async (file: string): Promise<string> => {
  if (!existsSync(file)) {
    throw new Error(`找不到 frpc 配置文件：${file}`)
  }
  return readFile(file, "utf8")
}

/** 原文非空时必须可解析，防止静默丢弃原文档里未建模的键。 */
const parseOriginal = (text: string): Record<string, unknown> | undefined => {
  if (!text.trim()) return undefined
  let document: unknown
  try {
    document = parse(text)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`解析原有 frpc 配置失败，已中止覆盖写回：${detail}`, {
      cause: error,
    })
  }
  if (
    typeof document !== "object" ||
    document === null ||
    Array.isArray(document)
  ) {
    throw new Error("原有 frpc 配置根节点不是有效的 TOML 表，已中止覆盖写回")
  }
  return document as Record<string, unknown>
}

/** 写回配置：只覆盖建模字段，原文档里的其它键原样保留。 */
export const writeConfigText = async (
  file: string,
  input: FrpConfigInput,
  original: string
): Promise<void> => {
  await writeFile(
    file,
    serializeFrpcToml(input, parseOriginal(original)),
    "utf8"
  )
}
