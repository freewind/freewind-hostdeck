import { execFile } from "node:child_process"
import { findCliBin, resolveCliBin } from "./cli"

/** 外部命令以英文环境执行，避免解析输出时受本机语言影响，同时保留 UTF-8 路径。 */
const commandEnv = (): NodeJS.ProcessEnv => {
  const locale = process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8"
  return { ...process.env, LANG: locale, LC_ALL: locale }
}

export type ExecOptions = {
  timeoutMs?: number
  maxBuffer?: number
}

export class CommandError extends Error {
  constructor(
    message: string,
    readonly command: string,
    readonly args: string[],
    readonly code: number | string | null,
    readonly stdout: string,
    readonly stderr: string
  ) {
    super(message, { cause: undefined })
    this.name = "CommandError"
  }
}

const execRaw = (
  command: string,
  args: string[],
  options?: ExecOptions
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolve, reject) => {
    const binary = resolveCliBin(command)
    execFile(
      binary,
      args,
      {
        timeout: options?.timeoutMs ?? 15_000,
        maxBuffer: options?.maxBuffer ?? 8 * 1024 * 1024,
        env: commandEnv(),
      },
      (error, stdout, stderr) => {
        if (error) {
          const code =
            typeof error.code === "number" || typeof error.code === "string"
              ? error.code
              : null
          const detail = stderr.trim() || error.message
          reject(
            new CommandError(
              `${command} 执行失败：${detail}`,
              command,
              args,
              code,
              stdout,
              stderr
            )
          )
          return
        }
        resolve({ stdout, stderr })
      }
    )
  })

export const execText = async (
  command: string,
  args: string[],
  options?: ExecOptions
): Promise<string> => (await execRaw(command, args, options)).stdout.trim()

/** 读取类命令失败时返回 null，用于能力探测与可缺省字段。 */
export const tryExecText = async (
  command: string,
  args: string[],
  options?: ExecOptions
): Promise<string | null> => {
  try {
    return await execText(command, args, options)
  } catch {
    return null
  }
}

export const commandExists = (command: string): boolean =>
  findCliBin(command) !== null

const shellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`

const isSudoAuthFailure = (error: unknown): boolean => {
  if (!(error instanceof CommandError)) return false
  if (error.code === "ENOENT") return true
  return /sudo:.*(password|terminal)/i.test(error.stderr)
}

/**
 * 以管理员权限执行命令。
 * Linux 走免密 sudo；macOS 在 sudo 不可用时调用系统授权弹窗（本机有人值守时可用）。
 * 注意：供页面加载的只读命令不要调用本函数，避免无故弹授权框。
 */
export const runPrivileged = async (
  command: string,
  args: string[],
  options?: ExecOptions
): Promise<string> => {
  try {
    return await execText("sudo", ["-n", resolveCliBin(command), ...args], {
      timeoutMs: 60_000,
      ...options,
    })
  } catch (error) {
    if (!isSudoAuthFailure(error)) throw error
    if (process.platform === "darwin") {
      const line = [resolveCliBin(command), ...args].map(shellQuote).join(" ")
      const script = `do shell script ${JSON.stringify(line)} with administrator privileges`
      try {
        return await execText("/usr/bin/osascript", ["-e", script], {
          timeoutMs: 120_000,
          ...options,
        })
      } catch (dialogError) {
        const detail =
          dialogError instanceof Error
            ? dialogError.message
            : String(dialogError)
        if (detail.includes("-128") || detail.includes("User canceled")) {
          throw new Error("已取消管理员授权")
        }
        throw dialogError
      }
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`需要管理员权限且当前账号无法免密 sudo：${detail}`)
  }
}

/** 只读命令：普通权限失败时在 Linux 上尝试免密 sudo，macOS 不弹授权框。 */
export const execRead = async (
  command: string,
  args: string[],
  options?: ExecOptions
): Promise<string> => {
  try {
    return await execText(command, args, options)
  } catch (error) {
    if (process.platform === "linux" && commandExists("sudo")) {
      try {
        return await execText(
          "sudo",
          ["-n", resolveCliBin(command), ...args],
          options
        )
      } catch {
        throw error
      }
    }
    throw error
  }
}
