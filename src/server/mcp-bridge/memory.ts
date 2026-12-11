// 可配置的指令文件读取与 @path 递归导入，以及 Skills 目录索引拼接。
// 导入路径受限于对应指令文件所在目录（遵循符号链接解析），防止跨目录越权读取。

import { readFile, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, isAbsolute, relative, resolve, sep } from "node:path"
import { DEFAULT_SKILLS_DIR } from "./config"
import {
  displayPath,
  formatSkillsIndex,
  loadSkillsIndex,
  resolveSkillsDir,
} from "./skills"

const MAX_DEPTH = 5
export const FILE_CHARS = 20_000
const READ_LIMIT = 1024 * 1024

const isSpace = (c: string) =>
  c === " " || c === "\t" || c === "\n" || c === "\r"
const isLetter = (c: string) => /^[A-Za-z]$/.test(c)

function codeRegions(content: string): [number, number][] {
  const out: [number, number][] = []
  for (const m of content.matchAll(/(`+)([\s\S]*?)\1/g)) {
    out.push([m.index, m.index + m[0].length])
  }
  return out
}

export function findImports(
  content: string
): { start: number; end: number; path: string }[] {
  const code = codeRegions(content)
  const inCode = (i: number) => code.some(([a, b]) => i >= a && i < b)
  const out: { start: number; end: number; path: string }[] = []
  for (let i = 0; i < content.length; i++) {
    if (content[i] !== "@" || inCode(i)) continue
    if (i > 0 && !isSpace(content[i - 1])) continue
    const next = content[i + 1]
    if (!next || (next !== "." && next !== "/" && !isLetter(next))) continue
    let end = i + 1
    let path = ""
    while (end < content.length) {
      const c = content[end]
      if (c === "\\" && end + 1 < content.length && content[end + 1] === " ") {
        path += " "
        end += 2
      } else if (isSpace(c)) break
      else {
        path += c
        end++
      }
    }
    if (path) out.push({ start: i, end, path })
    i = end
  }
  return out
}

const inside = (dir: string, target: string) => {
  const rel = relative(dir, target)
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
}

async function readText(
  filePath: string
): Promise<{ text: string } | { error: string }> {
  try {
    const info = await stat(filePath)
    if (!info.isFile()) return { error: "not a regular file" }
    if (info.size > READ_LIMIT) {
      return { error: `larger than ${READ_LIMIT} bytes` }
    }
    const buf = await readFile(filePath)
    if (buf.subarray(0, 8192).includes(0)) return { error: "binary file" }
    return { text: buf.toString("utf8") }
  } catch (e) {
    return {
      error:
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? "no such file"
          : e instanceof Error
            ? e.message
            : String(e),
    }
  }
}

async function withImports(
  content: string,
  base: string,
  root: string,
  seen: Set<string>,
  depth: number
): Promise<string> {
  if (depth >= MAX_DEPTH) return content
  let out = ""
  let at = 0
  for (const imp of findImports(content)) {
    out += content.slice(at, imp.start)
    at = imp.end
    const failed = (why: string) =>
      `<!-- Import failed: ${imp.path} - ${why} -->`
    if (/^(file|https?):\/\//.test(imp.path)) {
      out += failed("not a path")
      continue
    }
    const full = resolve(base, imp.path)
    const real = await realpath(full).catch(() => null)
    if (real === null) {
      out +=
        /[/\\]/.test(imp.path) || imp.path.startsWith(".")
          ? failed("no such file")
          : content.slice(imp.start, imp.end)
      continue
    }
    if (!inside(root, real)) {
      out += failed(`outside ${root}`)
      continue
    }
    if (seen.has(real)) {
      out += `<!-- File already processed: ${imp.path} -->`
      continue
    }
    const got = await readText(real)
    if ("error" in got) {
      out += failed(got.error)
      continue
    }
    seen.add(real)
    const text = await withImports(
      got.text,
      dirname(real),
      root,
      seen,
      depth + 1
    )
    out += `<!-- Imported from: ${imp.path} -->\n${text.replace(/\s+$/, "")}\n<!-- End of import from: ${imp.path} -->`
  }
  return out + content.slice(at)
}

export async function instructionFile(
  filePath: string
): Promise<string | undefined> {
  const real = await realpath(filePath).catch(() => null)
  if (real === null) return undefined
  const got = await readText(real)
  if ("error" in got || !got.text.trim()) return undefined
  const root = dirname(real)
  return withImports(got.text, root, root, new Set([real]), 0)
}

const short = (filePath: string, home: string) =>
  inside(home, filePath)
    ? `~${sep}${relative(home, filePath)}`.replace(/\\/g, "/")
    : filePath

export function resolveInstructionFilePath(
  raw: string,
  home = homedir(),
  work = process.cwd()
): string {
  const trimmed = raw.trim()
  if (trimmed === "~") return home
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return resolve(home, trimmed.slice(2))
  }
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(work, trimmed)
}

/** 将配置中的指令文件路径解析并去重（按 realpath 去重，保留顺序）。 */
async function resolveUniqueFiles(
  filePaths: string[],
  home: string,
  work: string
): Promise<{ resolved: string; real: string; display: string }[]> {
  const seen = new Set<string>()
  const out: { resolved: string; real: string; display: string }[] = []
  for (const raw of filePaths) {
    if (!raw.trim()) continue
    const resolved = resolveInstructionFilePath(raw, home, work)
    const real = await realpath(resolved).catch(() => null)
    if (!real || seen.has(real)) continue
    seen.add(real)
    out.push({ resolved, real, display: short(resolved, home) })
  }
  return out
}

export async function instructionNote(
  work: string,
  files = true,
  home = homedir(),
  skillsDir = DEFAULT_SKILLS_DIR,
  filePaths: string[] = [],
  customInstructions = ""
): Promise<string> {
  const skillsDisplay = displayPath(
    resolveSkillsDir(skillsDir, home, work),
    home
  )
  const lines: string[] = []
  if (!files) {
    return `Your global skills folder is ${skillsDisplay} (a folder for each skill, whose SKILL.md says when and how to use it).`
  }

  const trimmedCustom = customInstructions.trim()
  if (trimmedCustom) {
    lines.push(
      "Custom standing instructions. Follow them:",
      "----- custom instructions -----",
      trimmedCustom,
      "----- end of custom instructions -----"
    )
  }

  const [targets, skills] = await Promise.all([
    resolveUniqueFiles(filePaths, home, work),
    loadSkillsIndex(skillsDir, home, work),
  ])

  const loaded = await Promise.all(
    targets.map(async (target) => ({
      ...target,
      text: await instructionFile(target.real),
    }))
  )

  for (const item of loaded) {
    if (item.text === undefined) continue
    if (item.text.length > FILE_CHARS) {
      lines.push(
        `${item.display} has ${item.text.length.toLocaleString("en-US")} characters (with what it imports), too many to show here: read it before you start.`
      )
      continue
    }
    lines.push(
      `Standing instructions from ${item.display}. Follow them:`,
      `----- ${item.display} -----`,
      item.text.replace(/\s+$/, ""),
      `----- end of ${item.display} -----`
    )
  }

  const skillsBlock = formatSkillsIndex(skillsDir, skills, home, work)
  if (skillsBlock) lines.push(skillsBlock)
  return lines.join("\n")
}

export async function instructionFilesThere(
  work: string,
  filePaths: string[] = [],
  home = homedir()
): Promise<string[]> {
  const targets = await resolveUniqueFiles(filePaths, home, work)
  const results = await Promise.all(
    targets.map(async (t) =>
      (await instructionFile(t.real)) !== undefined ? t.resolved : null
    )
  )
  return results.filter((p): p is string => p !== null)
}
