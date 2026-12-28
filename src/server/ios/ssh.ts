import { execFile, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import type { IosDevice, IosEnvironment } from "@shared/api-contract"

/**
 * 兼容 rootful（iOS 12 Chimera）与 rootless（iPadOS 15 Dopamine /var/jb）的统一 PATH。
 * 每次 SSH 执行前注入，避免非登录 SSH 会话找不到 sysctl / dpkg / uiopen 等命令。
 */
export const REMOTE_PATH_EXPORT =
  'export PATH="/var/jb/usr/local/sbin:/var/jb/usr/local/bin:/var/jb/usr/sbin:/var/jb/usr/bin:/var/jb/sbin:/var/jb/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"'

export const shellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`

export const expandLocalPath = (input: string): string => {
  const trimmed = input.trim()
  if (trimmed === "~") return os.homedir()
  if (trimmed.startsWith("~/")) {
    return path.join(os.homedir(), trimmed.slice(2))
  }
  return path.resolve(trimmed)
}

export const getIosEnvironment = (): IosEnvironment => {
  const sshPath = findCliBin("ssh")
  const defaultKeyPath = path.join(os.homedir(), ".ssh", "id_ed25519")
  const sshConfigPath = path.join(os.homedir(), ".ssh", "config")
  return {
    sshInstalled: sshPath !== null,
    sshPath,
    platform: process.platform,
    defaultKeyExists: existsSync(defaultKeyPath),
    defaultKeyPath,
    sshConfigExists: existsSync(sshConfigPath),
    sshConfigPath,
  }
}

export const requireSshBin = (): string => {
  const sshPath = findCliBin("ssh")
  if (!sshPath) {
    throw new PublicOperationError(500, "当前主机未检测到 ssh 命令")
  }
  return sshPath
}

export type BuildSshArgsOptions = {
  connectTimeoutSec?: number
  remoteCommand: string
  includePathExport?: boolean
}

/** 构建安全的 ssh 参数数组：默认 BatchMode 免交互，显式密钥时开启 IdentitiesOnly。 */
export const buildSshArgs = (
  device: IosDevice,
  options: BuildSshArgsOptions
): string[] => {
  const connectTimeout = Math.max(
    2,
    Math.min(30, options.connectTimeoutSec ?? 6)
  )
  const args: string[] = [
    "-o",
    "BatchMode=yes",
    "-o",
    `ConnectTimeout=${connectTimeout}`,
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=2",
  ]

  // 始终显式传 user@host + port + identityFile，避免切换运行主机后依赖 ~/.ssh/config 别名。
  if (device.port && device.port !== 22) {
    args.push("-p", String(device.port))
  }
  if (device.identityFile) {
    const resolvedKey = expandLocalPath(device.identityFile)
    if (existsSync(resolvedKey)) {
      args.push("-i", resolvedKey, "-o", "IdentitiesOnly=yes")
    }
  }

  args.push(`${device.username}@${device.host}`)
  const wrapped =
    options.includePathExport === false
      ? options.remoteCommand
      : `${REMOTE_PATH_EXPORT}; ${options.remoteCommand}`
  args.push(wrapped)
  return args
}

export type SshExecResult = {
  exitCode: number | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  truncated: boolean
}

export const execSshRaw = async (
  device: IosDevice,
  remoteCommand: string,
  options?: {
    timeoutMs?: number
    connectTimeoutSec?: number
    maxBuffer?: number
    stdin?: string | Buffer
    includePathExport?: boolean
  }
): Promise<SshExecResult> => {
  const sshBin = requireSshBin()
  const timeoutMs = options?.timeoutMs ?? 20_000
  const maxBuffer = options?.maxBuffer ?? 4 * 1024 * 1024
  const args = buildSshArgs(device, {
    connectTimeoutSec: options?.connectTimeoutSec ?? 6,
    remoteCommand,
    includePathExport: options?.includePathExport,
  })
  const startedAt = Date.now()

  return new Promise<SshExecResult>((resolve) => {
    const child = execFile(
      sshBin,
      args,
      {
        timeout: timeoutMs,
        maxBuffer,
        env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" },
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - startedAt
        if (!error) {
          resolve({
            exitCode: 0,
            stdout,
            stderr,
            durationMs,
            timedOut: false,
            truncated: false,
          })
          return
        }
        const err = error as NodeJS.ErrnoException & {
          killed?: boolean
          signal?: string | null
          code?: number | string
        }
        const outText =
          typeof stdout === "string"
            ? stdout
            : Buffer.from(stdout).toString("utf8")
        const errText =
          typeof stderr === "string"
            ? stderr
            : Buffer.from(stderr).toString("utf8")
        const isMaxBuffer = err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
        const timedOut = Boolean(err.killed && err.signal === "SIGTERM")
        const exitCode = typeof err.code === "number" ? err.code : null
        resolve({
          exitCode,
          stdout: outText,
          stderr: errText || (timedOut ? "SSH 命令执行超时" : err.message),
          durationMs,
          timedOut,
          truncated: isMaxBuffer,
        })
      }
    )

    if (options?.stdin !== undefined && child.stdin) {
      child.stdin.write(options.stdin)
      child.stdin.end()
    }
  })
}

export const execSshBuffer = async (
  device: IosDevice,
  remoteCommand: string,
  options?: {
    timeoutMs?: number
    connectTimeoutSec?: number
    maxBuffer?: number
  }
): Promise<{
  exitCode: number | null
  stdout: Buffer
  stderr: string
  durationMs: number
  timedOut: boolean
}> => {
  const sshBin = requireSshBin()
  const args = buildSshArgs(device, {
    connectTimeoutSec: options?.connectTimeoutSec ?? 6,
    remoteCommand,
  })
  const startedAt = Date.now()
  return new Promise((resolve) => {
    execFile(
      sshBin,
      args,
      {
        encoding: "buffer",
        timeout: options?.timeoutMs ?? 20_000,
        maxBuffer: options?.maxBuffer ?? 4 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - startedAt
        const errText = stderr ? stderr.toString("utf8") : ""
        if (!error) {
          resolve({
            exitCode: 0,
            stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout),
            stderr: errText,
            durationMs,
            timedOut: false,
          })
          return
        }
        const err = error as NodeJS.ErrnoException & {
          killed?: boolean
          signal?: string | null
          code?: number | string
        }
        resolve({
          exitCode: typeof err.code === "number" ? err.code : null,
          stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout),
          stderr: errText || error.message,
          durationMs,
          timedOut: Boolean(err.killed && err.signal === "SIGTERM"),
        })
      }
    )
  })
}

export const execSshOrThrow = async (
  device: IosDevice,
  remoteCommand: string,
  options?: {
    timeoutMs?: number
    connectTimeoutSec?: number
    maxBuffer?: number
    stdin?: string | Buffer
    context?: string
  }
): Promise<SshExecResult> => {
  const res = await execSshRaw(device, remoteCommand, options)
  if (res.timedOut) {
    throw new PublicOperationError(
      500,
      `${options?.context ? `${options.context}：` : ""}SSH 连接或执行超时`
    )
  }
  if (res.exitCode !== 0 && !res.truncated) {
    const detail =
      res.stderr.trim() || res.stdout.trim() || `退出码 ${res.exitCode}`
    throw new PublicOperationError(
      res.exitCode === 255 ? 409 : 500,
      `${options?.context ? `${options.context}：` : ""}${detail}`
    )
  }
  return res
}

/** 启动 SSH 流式下载进程（stdout 直接输出远程文件内容）。 */
export const spawnSshDownload = (device: IosDevice, remotePath: string) => {
  const sshBin = requireSshBin()
  const args = buildSshArgs(device, {
    connectTimeoutSec: 8,
    remoteCommand: `cat -- ${shellQuote(remotePath)}`,
  })
  return spawn(sshBin, args, { stdio: ["ignore", "pipe", "pipe"] })
}

/** 启动 SSH 流式上传进程（stdin 写入远程文件）。 */
export const spawnSshUpload = (device: IosDevice, remotePath: string) => {
  const sshBin = requireSshBin()
  const args = buildSshArgs(device, {
    connectTimeoutSec: 8,
    remoteCommand: `cat > ${shellQuote(remotePath)}`,
  })
  return spawn(sshBin, args, { stdio: ["pipe", "pipe", "pipe"] })
}
