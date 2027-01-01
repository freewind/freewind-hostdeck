import { spawn } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import type {
  EgoLiteCreateProfileResponse,
  EgoLiteImportProfileBody,
  EgoLiteImportProfileResponse,
  EgoLiteImportSource,
  EgoLiteOpenSpaceBody,
  EgoLiteOpenSpaceResponse,
  EgoLiteProfile,
  EgoLiteSpace,
  EgoLiteStatus,
  EgoLiteVersion,
} from "@shared/api-contract"

export const EGO_EVENT_PREFIX = "__HOSTDECK_EVENT__"
export const EGO_RESULT_PREFIX = "__HOSTDECK_RESULT__"

export const findEgoBrowserBin = (): string | null => {
  const fromEnv = process.env.EGO_BROWSER_BIN?.trim()
  if (fromEnv && existsSync(fromEnv)) return fromEnv
  const candidates = [
    path.join(os.homedir(), ".local", "bin", "ego-browser"),
    "/opt/homebrew/bin/ego-browser",
    "/usr/local/bin/ego-browser",
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  const pathEnv = process.env.PATH ?? ""
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue
    const full = path.join(dir, "ego-browser")
    if (existsSync(full)) return full
  }
  return null
}

/** 解析 ego-browser 脚本 stdout 中带特定前缀的 JSON 行。 */
export const parsePrefixedJsonLine = <T>(
  line: string,
  prefix: string
): T | null => {
  const trimmed = line.trim()
  if (!trimmed.startsWith(prefix)) return null
  const jsonPart = trimmed.slice(prefix.length).trim()
  if (!jsonPart) return null
  try {
    return JSON.parse(jsonPart) as T
  } catch {
    return null
  }
}

export const parseEgoVersionOutput = (raw: string): EgoLiteVersion => {
  const egoMatch = raw.match(/ego-browser\s+([^\s]+)/i)
  const chromiumMatch = raw.match(/chromium\s+([^\s]+)/i)
  const nodeMatch = raw.match(/node\s+(v?[^\s]+)/i)
  return {
    egoBrowser: egoMatch?.[1] ?? null,
    chromium: chromiumMatch?.[1] ?? null,
    node: nodeMatch?.[1] ?? null,
  }
}

export const parseEgoImportResult = (
  raw: string
): { success: boolean; profileId: string | null; error: string | null } => {
  const line = raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .reverse()
    .find((item) => item.startsWith("{"))
  if (!line) {
    return {
      success: false,
      profileId: null,
      error: raw.trim() || "ego-browser import 未返回结果",
    }
  }
  try {
    const parsed = JSON.parse(line) as {
      success?: boolean
      new_profile_dirs?: string[]
      result_code_name?: string
    }
    const profileId =
      Array.isArray(parsed.new_profile_dirs) && parsed.new_profile_dirs[0]
        ? String(parsed.new_profile_dirs[0])
        : null
    if (parsed.success && profileId) {
      return { success: true, profileId, error: null }
    }
    return {
      success: false,
      profileId: null,
      error: parsed.result_code_name || "导入/创建 Profile 失败",
    }
  } catch (error) {
    return {
      success: false,
      profileId: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export const parseEgoImportSourcesOutput = (
  raw: string
): EgoLiteImportSource[] => {
  const line = raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .reverse()
    .find((item) => item.startsWith("{"))
  if (!line) return []
  try {
    const parsed = JSON.parse(line) as {
      browser_sources?: Array<{
        browser_source?: string
        display_name?: string
        source_version?: string | null
        is_default_browser?: boolean
        profiles?: Array<{
          dir_name?: string
          display_name?: string
          email?: string
          is_default?: boolean
        }>
      }>
    }
    return (parsed.browser_sources ?? [])
      .filter((src) => Boolean(src.browser_source))
      .map((src) => ({
        browserSource: String(src.browser_source),
        displayName: String(src.display_name || src.browser_source),
        sourceVersion:
          typeof src.source_version === "string" ? src.source_version : null,
        isDefaultBrowser: Boolean(src.is_default_browser),
        profiles: (src.profiles ?? [])
          .filter((p) => Boolean(p.dir_name))
          .map((p) => ({
            dirName: String(p.dir_name),
            displayName: String(p.display_name || p.dir_name),
            email: typeof p.email === "string" ? p.email : "",
            isDefault: Boolean(p.is_default),
          })),
      }))
  } catch {
    return []
  }
}

const runEgoCliCommand = async (
  args: string[],
  timeoutMs = 30_000
): Promise<string> => {
  const bin = findEgoBrowserBin()
  if (!bin) {
    throw new PublicOperationError(
      400,
      "未检测到 ego-browser CLI，请确认本机已安装 Ego Lite"
    )
  }
  return new Promise<string>((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      child.kill("SIGTERM")
      reject(
        new PublicOperationError(
          500,
          `ego-browser ${args[0] ?? ""} 超时（${Math.round(timeoutMs / 1000)}s）`
        )
      )
    }, timeoutMs)
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8")
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8")
    })
    child.on("error", (err) => {
      clearTimeout(timer)
      reject(
        new PublicOperationError(500, `启动 ego-browser 失败：${err.message}`)
      )
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        reject(
          new PublicOperationError(
            500,
            `ego-browser 执行失败：${stderr.trim() || stdout.trim() || `退出码 ${code ?? "null"}`}`
          )
        )
        return
      }
      resolve(stdout.trim() ? stdout : stderr)
    })
  })
}

/** 运行 `ego-browser nodejs` 脚本，支持流式事件前缀与最终结果前缀解析。 */
export const runEgoNodeScript = async <
  TResult,
  TEvent = Record<string, unknown>,
>(params: {
  script: string
  signal?: AbortSignal
  timeoutMs?: number
  onEvent?: (event: TEvent) => void | Promise<void>
}): Promise<TResult> => {
  const bin = findEgoBrowserBin()
  if (!bin) {
    throw new PublicOperationError(
      400,
      "未检测到 ego-browser CLI，请确认本机已安装 Ego Lite"
    )
  }

  return new Promise<TResult>((resolve, reject) => {
    const child = spawn(bin, ["nodejs"], {
      stdio: ["pipe", "pipe", "pipe"],
    })
    let stdoutBuf = ""
    let stderrTail = ""
    let result: TResult | undefined
    let hasResult = false
    let settled = false
    let eventChain = Promise.resolve()

    const finishError = (err: Error) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      params.signal?.removeEventListener("abort", onAbort)
      reject(err)
    }

    const onAbort = () => {
      child.kill("SIGTERM")
      setTimeout(() => child.kill("SIGKILL"), 2_000).unref()
      finishError(new PublicOperationError(409, "任务已取消"))
    }
    params.signal?.addEventListener("abort", onAbort, { once: true })

    const timeoutMs = params.timeoutMs
    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => {
            child.kill("SIGTERM")
            setTimeout(() => child.kill("SIGKILL"), 2_000).unref()
            finishError(
              new PublicOperationError(
                500,
                `Ego Lite 操作超时（${Math.round(timeoutMs / 1000)}s）`
              )
            )
          }, timeoutMs)
        : null

    const processLine = (line: string) => {
      const ev = parsePrefixedJsonLine<TEvent>(line, EGO_EVENT_PREFIX)
      if (ev && params.onEvent) {
        eventChain = eventChain.then(() =>
          Promise.resolve(params.onEvent?.(ev)).catch(() => undefined)
        )
        return
      }
      const res = parsePrefixedJsonLine<TResult>(line, EGO_RESULT_PREFIX)
      if (res !== null) {
        result = res
        hasResult = true
      }
    }

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8")
      let idx = stdoutBuf.indexOf("\n")
      while (idx >= 0) {
        processLine(stdoutBuf.slice(0, idx))
        stdoutBuf = stdoutBuf.slice(idx + 1)
        idx = stdoutBuf.indexOf("\n")
      }
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000)
    })
    child.on("error", (err) => {
      finishError(
        new PublicOperationError(500, `启动 ego-browser 失败：${err.message}`)
      )
    })
    child.on("close", async (code) => {
      if (stdoutBuf.trim()) processLine(stdoutBuf)
      await eventChain
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      params.signal?.removeEventListener("abort", onAbort)
      if (code !== 0) {
        const detail = stderrTail.trim() || `退出码 ${code ?? "null"}`
        reject(new PublicOperationError(500, `Ego Lite 执行失败：${detail}`))
        return
      }
      if (!hasResult) {
        reject(new PublicOperationError(500, "Ego Lite 脚本未返回预期结果"))
        return
      }
      resolve(result as TResult)
    })

    child.stdin?.end(params.script, "utf8")
  })
}

export class EgoLiteService {
  async getVersion(): Promise<EgoLiteVersion> {
    if (!findEgoBrowserBin()) {
      return { egoBrowser: null, chromium: null, node: null }
    }
    try {
      const raw = await runEgoCliCommand(["--version"], 10_000)
      return parseEgoVersionOutput(raw)
    } catch {
      return { egoBrowser: null, chromium: null, node: null }
    }
  }

  async listProfilesAndSpaces(): Promise<{
    profiles: EgoLiteProfile[]
    spaces: EgoLiteSpace[]
  }> {
    const res = await runEgoNodeScript<{
      profiles: Array<{ id: string; name: string; isDefault: boolean }>
      spaces: Array<{
        id: number
        name: string
        ownership: string
        profileId: string
        profileName: string | null
        state: string
        createdBy: string
        recentTabTitles: string[]
      }>
    }>({
      timeoutMs: 15_000,
      script: `
const list = await profiles();
const spaces = await listTaskSpaces();
console.log(${JSON.stringify(EGO_RESULT_PREFIX)} + " " + JSON.stringify({
  profiles: list.map((p) => ({
    id: String(p.id),
    name: String(p.name || p.id),
    isDefault: Boolean(p.isDefault),
  })),
  spaces: spaces.map((s) => ({
    id: Number(s.id),
    name: String(s.name || ""),
    ownership: String(s.ownership || ""),
    profileId: String(s.profileId || ""),
    profileName: s.profileName ? String(s.profileName) : null,
    state: String(s.state || ""),
    createdBy: String(s.createdBy || ""),
    recentTabTitles: Array.isArray(s.recentTabTitles)
      ? s.recentTabTitles.map(String)
      : [],
  })),
}));
`,
    })

    const countByProfile = new Map<string, number>()
    for (const space of res.spaces) {
      countByProfile.set(
        space.profileId,
        (countByProfile.get(space.profileId) ?? 0) + 1
      )
    }
    return {
      profiles: res.profiles.map((p) => ({
        ...p,
        spaceCount: countByProfile.get(p.id) ?? 0,
      })),
      spaces: res.spaces,
    }
  }

  async getStatus(): Promise<EgoLiteStatus> {
    const binaryPath = findEgoBrowserBin()
    if (!binaryPath) {
      return {
        available: false,
        binaryPath: null,
        version: { egoBrowser: null, chromium: null, node: null },
        profiles: [],
        spaces: [],
        error: "未检测到 ego-browser CLI，请先安装并启用 Ego Lite",
      }
    }
    try {
      const [version, data] = await Promise.all([
        this.getVersion(),
        this.listProfilesAndSpaces(),
      ])
      return {
        available: true,
        binaryPath,
        version,
        profiles: data.profiles,
        spaces: data.spaces,
        error: null,
      }
    } catch (error) {
      return {
        available: false,
        binaryPath,
        version: await this.getVersion(),
        profiles: [],
        spaces: [],
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  /**
   * 通过 `ego-browser import --browser chrome --data-path <临时空目录> --no-default`
   * 在不重启、不影响已有 Profile 的前提下，增量创建一个全新干净的隔离 Profile。
   */
  async createProfile(rawName: string): Promise<EgoLiteCreateProfileResponse> {
    const name = rawName.trim()
    if (!name) {
      throw new PublicOperationError(400, "请输入 Profile 名称")
    }
    const dirName = "SeedProfile"
    const seedRoot = mkdtempSync(path.join(os.tmpdir(), "hostdeck-ego-seed-"))
    try {
      const profileDir = path.join(seedRoot, dirName)
      mkdirSync(profileDir, { recursive: true })
      writeFileSync(
        path.join(seedRoot, "Local State"),
        JSON.stringify({
          profile: {
            info_cache: {
              [dirName]: { name, is_using_default_name: false },
            },
            profiles_order: [dirName],
          },
        })
      )
      writeFileSync(
        path.join(profileDir, "Preferences"),
        JSON.stringify({ profile: { name } })
      )

      const output = await runEgoCliCommand(
        [
          "import",
          "--browser",
          "chrome",
          "--data-path",
          seedRoot,
          "--profile",
          dirName,
          "--no-default",
        ],
        30_000
      )
      const parsed = parseEgoImportResult(output)
      if (!parsed.success || !parsed.profileId) {
        throw new PublicOperationError(
          500,
          `创建 Ego Lite Profile 失败：${parsed.error ?? "未知错误"}`
        )
      }
      return {
        profileId: parsed.profileId,
        name,
        message: `已创建隔离 Profile「${name}」（${parsed.profileId}）`,
      }
    } finally {
      rmSync(seedRoot, { recursive: true, force: true })
    }
  }

  async listImportSources(): Promise<EgoLiteImportSource[]> {
    const output = await runEgoCliCommand(["import", "list"], 15_000)
    return parseEgoImportSourcesOutput(output)
  }

  async importProfile(
    body: EgoLiteImportProfileBody
  ): Promise<EgoLiteImportProfileResponse> {
    const output = await runEgoCliCommand(
      [
        "import",
        "--browser",
        body.browser,
        "--profile",
        body.profileDirName,
        "--no-default",
      ],
      60_000
    )
    const parsed = parseEgoImportResult(output)
    if (!parsed.success || !parsed.profileId) {
      throw new PublicOperationError(
        500,
        `导入 Profile 失败：${parsed.error ?? "未知错误"}`
      )
    }
    return {
      profileId: parsed.profileId,
      browser: body.browser,
      sourceProfile: body.profileDirName,
      message: `已从 ${body.browser} 导入「${body.profileDirName}」→ 新 Profile：${parsed.profileId}`,
    }
  }

  async openSpace(
    body: EgoLiteOpenSpaceBody
  ): Promise<EgoLiteOpenSpaceResponse> {
    const targetUrl = body.url?.trim() || ""
    const res = await runEgoNodeScript<{ url: string }>({
      timeoutMs: 30_000,
      script: `
const PROFILE_ID = ${JSON.stringify(body.profileId)};
const SPACE_NAME = ${JSON.stringify(body.name)};
const TARGET_URL = ${JSON.stringify(targetUrl)};
const availableProfiles = await profiles();
if (!availableProfiles.find((p) => p.id === PROFILE_ID)) {
  throw new Error("未找到 Ego Lite Profile「" + PROFILE_ID + "」");
}
const spaces = await listTaskSpaces();
const existing = spaces.find((s) => s.name === SPACE_NAME);
let task;
if (existing) {
  if (existing.ownership === "user" || existing.state === "finished") {
    task = await claimTaskSpace(existing.id ?? SPACE_NAME);
  } else if (existing.state === "user_control") {
    throw new Error("任务空间「" + SPACE_NAME + "」正由用户控制中，请先交回控制权");
  } else {
    task = await useTaskSpace(existing.id ?? SPACE_NAME);
  }
} else {
  task = await createTaskSpace(SPACE_NAME, { profileId: PROFILE_ID });
}
const tabs = await task.tabs();
const firstTab = tabs.find((t) => t.label);
const page = firstTab ? task.page(firstTab.label) : await task.newPage();
if (TARGET_URL) {
  await page.goto(TARGET_URL);
}
const finalUrl = await page.url().catch(() => "");
console.log(${JSON.stringify(EGO_RESULT_PREFIX)} + " " + JSON.stringify({ url: finalUrl || TARGET_URL }));
`,
    })
    return {
      spaceName: body.name,
      profileId: body.profileId,
      url: res.url,
      message: `已打开任务空间「${body.name}」（Profile：${body.profileId}）`,
    }
  }

  async closeSpace(idOrName: number | string): Promise<{ message: string }> {
    const res = await runEgoNodeScript<{ name: string }>({
      timeoutMs: 20_000,
      script: `
const TARGET = ${JSON.stringify(idOrName)};
const spaces = await listTaskSpaces();
const found = spaces.find((s) => s.id === TARGET || s.name === TARGET);
if (!found) {
  throw new Error("未找到指定的任务空间");
}
if (found.ownership === "user") {
  throw new Error("不能关闭用户自己的任务空间「" + (found.name || found.id) + "」");
}
if (found.state === "user_control") {
  throw new Error("任务空间「" + (found.name || found.id) + "」正由用户控制中，请先交回控制权");
}
const task = found.state === "finished"
  ? await claimTaskSpace(found.id ?? found.name)
  : await useTaskSpace(found.id ?? found.name);
await task.finish({ keep: [] });
console.log(${JSON.stringify(EGO_RESULT_PREFIX)} + " " + JSON.stringify({ name: String(found.name || found.id) }));
`,
    })
    return { message: `已关闭任务空间「${res.name}」` }
  }
}

let singletonService: EgoLiteService | null = null

export const getEgoLiteService = (): EgoLiteService => {
  if (!singletonService) {
    singletonService = new EgoLiteService()
  }
  return singletonService
}
