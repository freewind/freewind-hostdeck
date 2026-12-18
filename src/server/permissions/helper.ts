import { execFile, spawn } from "node:child_process"
import { existsSync, mkdirSync, statSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { logduck } from "@server/common/logduck/client"
import { DATA_DIR, PROJECT_ROOT } from "@server/env"

const execFileAsync = promisify(execFile)

const HELPER_SOURCE = path.join(
  PROJECT_ROOT,
  "src/server/permissions/helper/permission-helper.swift"
)
const HELPER_BINARY = path.join(DATA_DIR, "bin", "permission-helper")
const SWIFTC_PATH = "/usr/bin/swiftc"

let activeDragPid: number | null = null
let compilePromise: Promise<string | null> | null = null

const isBinaryUpToDate = (): boolean => {
  if (!existsSync(HELPER_BINARY) || !existsSync(HELPER_SOURCE)) return false
  try {
    const srcMtime = statSync(HELPER_SOURCE).mtimeMs
    const binMtime = statSync(HELPER_BINARY).mtimeMs
    return binMtime >= srcMtime
  } catch {
    return false
  }
}

export const ensurePermissionHelper = async (): Promise<string | null> => {
  if (process.platform !== "darwin") return null
  if (isBinaryUpToDate()) return HELPER_BINARY
  if (!existsSync(HELPER_SOURCE) || !existsSync(SWIFTC_PATH)) return null

  compilePromise ??= (async () => {
    try {
      mkdirSync(path.dirname(HELPER_BINARY), { recursive: true })
      await execFileAsync(
        SWIFTC_PATH,
        ["-O", HELPER_SOURCE, "-o", HELPER_BINARY],
        { timeout: 60_000 }
      )
      return existsSync(HELPER_BINARY) ? HELPER_BINARY : null
    } catch (error) {
      logduck.warn("编译 permission-helper 失败，将回退到 Finder 定位", {
        tag: "fallback",
        stack: error instanceof Error ? error.stack : undefined,
        extra: {
          error: error instanceof Error ? error.message : String(error),
        },
      })
      return null
    } finally {
      compilePromise = null
    }
  })()

  return compilePromise
}

export const isPermissionHelperAvailable = (): boolean =>
  process.platform === "darwin" &&
  (existsSync(HELPER_BINARY) ||
    (existsSync(HELPER_SOURCE) && existsSync(SWIFTC_PATH)))

export type CsreqVerifyInput = {
  key: string
  path: string
  csreqBase64: string
}

/** 批量校验 TCC csreq 签名要求，返回已失效的 `service|client` 键值集合。 */
export const verifyCsreqOutdatedKeys = async (
  items: readonly CsreqVerifyInput[]
): Promise<Set<string>> => {
  if (items.length === 0) return new Set()
  const binary = await ensurePermissionHelper()
  if (!binary) return new Set()

  return new Promise((resolve) => {
    const child = spawn(binary, ["--verify-csreq"], {
      stdio: ["pipe", "pipe", "ignore"],
    })
    const chunks: Buffer[] = []
    const timer = setTimeout(() => {
      child.kill()
      resolve(new Set())
    }, 15_000)
    timer.unref()

    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk))
    child.on("error", () => {
      clearTimeout(timer)
      resolve(new Set())
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        resolve(new Set())
        return
      }
      try {
        const parsed = JSON.parse(
          Buffer.concat(chunks).toString("utf8")
        ) as unknown
        if (Array.isArray(parsed)) {
          resolve(
            new Set(
              parsed.filter((item): item is string => typeof item === "string")
            )
          )
          return
        }
      } catch {
        // 解析失败按无失效处理，不影响主表格返回
      }
      resolve(new Set())
    })

    child.stdin.end(JSON.stringify(items))
  })
}

/** 弹出悬浮在系统设置旁边的可拖拽应用图标小面板。 */
export const launchDragHelper = async (input: {
  path: string
  name: string
  permTitle: string
}): Promise<boolean> => {
  const binary = await ensurePermissionHelper()
  if (!binary) return false

  if (activeDragPid !== null) {
    try {
      process.kill(activeDragPid, "SIGTERM")
    } catch {
      // 旧窗口已关闭时忽略
    }
    activeDragPid = null
  }

  try {
    const child = spawn(
      binary,
      [
        "--drag",
        "--path",
        input.path,
        "--name",
        input.name,
        "--perm",
        input.permTitle,
      ],
      {
        detached: true,
        stdio: "ignore",
      }
    )
    activeDragPid = child.pid ?? null
    child.unref()
    return true
  } catch (error) {
    logduck.warn("启动悬浮拖拽助手失败", {
      tag: "fallback",
      stack: error instanceof Error ? error.stack : undefined,
      extra: { error: error instanceof Error ? error.message : String(error) },
    })
    return false
  }
}
