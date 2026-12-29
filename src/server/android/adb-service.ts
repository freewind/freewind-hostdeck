import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import { execText, tryExecText } from "@server/common/system-exec"
import type {
  AndroidAdbBatchUninstallBody,
  AndroidAdbBatchUninstallItemResult,
  AndroidAdbBatchUninstallResponse,
  AndroidAdbConnectionBody,
  AndroidAdbControlBody,
  AndroidAdbDeviceInfo,
  AndroidAdbDevicesResponse,
  AndroidAdbInstallBody,
  AndroidAdbLogcatQuery,
  AndroidAdbLogcatResponse,
  AndroidAdbPackageActionBody,
  AndroidAdbPackagesQuery,
  AndroidAdbPackagesResponse,
  AndroidAdbScreenshotResponse,
  AndroidAdbShellBody,
  AndroidAdbShellResponse,
  AndroidAdbTransferBody,
} from "@shared/api-contract"
import {
  ensureDeviceOnline,
  expandLocalPath,
  findAdbBin,
  listAdbDeviceDetails,
  parseIntOrNull,
  requireAdbBin,
  tailLines,
} from "./shared"

const MAX_SHELL_OUTPUT_BYTES = 256 * 1024
const MAX_SCREENSHOT_BYTES = 16 * 1024 * 1024

const adbEnv = (): NodeJS.ProcessEnv => {
  const locale = process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8"
  return { ...process.env, LANG: locale, LC_ALL: locale }
}

const escapeAndroidInputText = (text: string): string => {
  // Android input text 对空格与 shell 元字符敏感，统一转义后交由远端 sh 解析。
  const replaced = text.replaceAll(" ", "%s")
  return `'${replaced.replaceAll("'", `'\\''`)}'`
}

const runAdbRaw = (
  adbBin: string,
  args: string[],
  timeoutMs: number
): Promise<{
  exitCode: number | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
}> =>
  new Promise((resolve) => {
    const started = Date.now()
    execFile(
      adbBin,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        env: adbEnv(),
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - started
        if (error) {
          const exitCode = typeof error.code === "number" ? error.code : null
          resolve({
            exitCode,
            stdout: String(stdout ?? ""),
            stderr: String(stderr ?? "") || error.message,
            durationMs,
            timedOut: error.killed === true,
          })
          return
        }
        resolve({
          exitCode: 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          durationMs,
          timedOut: false,
        })
      }
    )
  })

export const readAdbDevices = async (): Promise<AndroidAdbDevicesResponse> => {
  const adbPath = findAdbBin()
  if (!adbPath) {
    return {
      sampledAt: Date.now(),
      adbInstalled: false,
      adbPath: null,
      adbVersion: null,
      devices: [],
    }
  }
  const [versionRaw, devices] = await Promise.all([
    tryExecText(adbPath, ["version"], { timeoutMs: 4_000 }),
    listAdbDeviceDetails(),
  ])
  const firstLine = versionRaw?.split(/\r?\n/)[0]?.trim() ?? null
  return {
    sampledAt: Date.now(),
    adbInstalled: true,
    adbPath,
    adbVersion: firstLine,
    devices,
  }
}

export const readAdbDeviceInfo = async (
  serial: string
): Promise<AndroidAdbDeviceInfo> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(serial)

  const script = [
    'echo "===MODEL==="; getprop ro.product.model',
    'echo "===BRAND==="; getprop ro.product.brand',
    'echo "===MFR==="; getprop ro.product.manufacturer',
    'echo "===VER==="; getprop ro.build.version.release',
    'echo "===SDK==="; getprop ro.build.version.sdk',
    'echo "===ABI==="; getprop ro.product.cpu.abi',
    'echo "===SIZE==="; wm size 2>/dev/null || true',
    'echo "===DENSITY==="; wm density 2>/dev/null || true',
    'echo "===BATTERY==="; dumpsys battery 2>/dev/null | grep -E "^\\s*level:" | head -n 1 || true',
    'echo "===IP==="; ip -f inet addr show wlan0 2>/dev/null | grep "inet " | head -n 1 || true',
  ].join("\n")

  const raw = await execText(adbBin, ["-s", serial, "shell", script], {
    timeoutMs: 10_000,
  })
  const sections: Record<string, string> = {}
  let current = ""
  for (const line of raw.split(/\r?\n/)) {
    const marker = /^===([A-Z]+)===$/.exec(line.trim())
    if (marker) {
      current = marker[1] ?? ""
    } else if (current && line.trim()) {
      sections[current] = sections[current]
        ? `${sections[current]} ${line.trim()}`
        : line.trim()
    }
  }

  const batteryMatch = /level:\s*(\d+)/.exec(sections.BATTERY ?? "")
  const ipMatch = /inet\s+([0-9.]+)\//.exec(sections.IP ?? "")
  const sizeText = (sections.SIZE ?? "")
    .replace(/^Physical size:\s*/i, "")
    .trim()
  const densityText = (sections.DENSITY ?? "")
    .replace(/^Physical density:\s*/i, "")
    .trim()

  return {
    serial,
    sampledAt: Date.now(),
    model: sections.MODEL || null,
    brand: sections.BRAND || null,
    manufacturer: sections.MFR || null,
    androidVersion: sections.VER || null,
    sdkInt: sections.SDK || null,
    abi: sections.ABI || null,
    screenSize: sizeText || null,
    density: densityText || null,
    batteryLevel: batteryMatch ? parseIntOrNull(batteryMatch[1]) : null,
    ipAddress: ipMatch?.[1] ?? null,
  }
}

export const performAdbConnection = async (
  body: AndroidAdbConnectionBody
): Promise<{ message: string }> => {
  const adbBin = requireAdbBin()

  switch (body.action) {
    case "connect": {
      const out = await execText(adbBin, ["connect", body.address], {
        timeoutMs: 10_000,
      })
      if (/cannot connect|failed to connect|unable to connect/i.test(out)) {
        throw new PublicOperationError(409, out || `连接 ${body.address} 失败`)
      }
      return { message: out || `已连接 ${body.address}` }
    }
    case "disconnect": {
      const out = await execText(adbBin, ["disconnect", body.address], {
        timeoutMs: 8_000,
      })
      return { message: out || `已断开 ${body.address}` }
    }
    case "tcpip": {
      await ensureDeviceOnline(body.serial)
      const out = await execText(
        adbBin,
        ["-s", body.serial, "tcpip", String(body.port)],
        { timeoutMs: 10_000 }
      )
      return {
        message: out || `已为 ${body.serial} 开启 TCP/IP 端口 ${body.port}`,
      }
    }
    case "restart-server": {
      await tryExecText(adbBin, ["kill-server"], { timeoutMs: 8_000 })
      const out = await execText(adbBin, ["start-server"], {
        timeoutMs: 12_000,
      })
      return { message: out || "ADB 服务已重启" }
    }
  }
}

export const executeAdbShell = async (
  body: AndroidAdbShellBody
): Promise<AndroidAdbShellResponse> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(body.serial)

  const result = await runAdbRaw(
    adbBin,
    ["-s", body.serial, "shell", body.command],
    body.timeoutMs
  )
  const truncated =
    result.stdout.length > MAX_SHELL_OUTPUT_BYTES ||
    result.stderr.length > MAX_SHELL_OUTPUT_BYTES

  return {
    serial: body.serial,
    command: body.command,
    exitCode: result.exitCode,
    stdout: result.stdout.slice(0, MAX_SHELL_OUTPUT_BYTES),
    stderr: result.stderr.slice(0, MAX_SHELL_OUTPUT_BYTES),
    durationMs: result.durationMs,
    truncated,
  }
}

export const performAdbControl = async (
  body: AndroidAdbControlBody
): Promise<{ message: string }> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(body.serial)

  switch (body.action) {
    case "keyevent": {
      await execText(
        adbBin,
        ["-s", body.serial, "shell", "input", "keyevent", body.keycode],
        { timeoutMs: 8_000 }
      )
      return { message: `已发送按键 ${body.keycode}` }
    }
    case "text": {
      await execText(
        adbBin,
        [
          "-s",
          body.serial,
          "shell",
          `input text ${escapeAndroidInputText(body.text)}`,
        ],
        { timeoutMs: 8_000 }
      )
      return { message: "已向设备发送文本输入" }
    }
    case "reboot": {
      const args =
        body.mode === "system"
          ? ["-s", body.serial, "reboot"]
          : ["-s", body.serial, "reboot", body.mode]
      await execText(adbBin, args, { timeoutMs: 10_000 })
      const modeLabel =
        body.mode === "system"
          ? "正常重启"
          : body.mode === "bootloader"
            ? "Bootloader"
            : "Recovery"
      return { message: `已向 ${body.serial} 发送重启指令（${modeLabel}）` }
    }
  }
}

export const captureAdbScreenshot = async (
  serial: string
): Promise<AndroidAdbScreenshotResponse> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(serial)

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    execFile(
      adbBin,
      ["-s", serial, "exec-out", "screencap", "-p"],
      {
        encoding: "buffer",
        timeout: 15_000,
        maxBuffer: MAX_SCREENSHOT_BYTES,
        env: adbEnv(),
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = stderr?.toString("utf8").trim() || error.message
          reject(new PublicOperationError(500, `截屏失败：${detail}`))
          return
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout))
      }
    )
  })

  if (
    buffer.length < 8 ||
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47
  ) {
    throw new PublicOperationError(500, "设备返回的截图数据不是有效 PNG")
  }

  return {
    serial,
    mimeType: "image/png",
    dataUrl: `data:image/png;base64,${buffer.toString("base64")}`,
    bytes: buffer.length,
    capturedAt: Date.now(),
  }
}

export const listAdbPackages = async (
  query: AndroidAdbPackagesQuery
): Promise<AndroidAdbPackagesResponse> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(query.serial)

  const args = ["-s", query.serial, "shell", "pm", "list", "packages"]
  if (query.scope === "third-party") args.push("-3")
  const raw = await execText(adbBin, args, { timeoutMs: 12_000 })
  const all = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("package:"))
    .map((line) => line.slice("package:".length).trim())
    .filter(Boolean)
    .sort()

  const kw = query.query?.trim().toLowerCase() ?? ""
  const filtered = kw
    ? all.filter((pkg) => pkg.toLowerCase().includes(kw))
    : all

  return {
    serial: query.serial,
    scope: query.scope,
    total: filtered.length,
    packages: filtered,
  }
}

export const performAdbPackageAction = async (
  body: AndroidAdbPackageActionBody
): Promise<{ message: string }> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(body.serial)

  switch (body.action) {
    case "launch": {
      const out = await execText(
        adbBin,
        [
          "-s",
          body.serial,
          "shell",
          "monkey",
          "-p",
          body.packageName,
          "-c",
          "android.intent.category.LAUNCHER",
          "1",
        ],
        { timeoutMs: 10_000 }
      )
      if (/No activities found/i.test(out)) {
        throw new PublicOperationError(
          409,
          `未找到 ${body.packageName} 的可启动 Activity`
        )
      }
      return { message: `已启动应用 ${body.packageName}` }
    }
    case "force-stop": {
      await execText(
        adbBin,
        ["-s", body.serial, "shell", "am", "force-stop", body.packageName],
        { timeoutMs: 10_000 }
      )
      return { message: `已强行停止 ${body.packageName}` }
    }
    case "clear": {
      const out = await execText(
        adbBin,
        ["-s", body.serial, "shell", "pm", "clear", body.packageName],
        { timeoutMs: 10_000 }
      )
      if (!/Success/i.test(out)) {
        throw new PublicOperationError(409, out || "清除应用数据失败")
      }
      return { message: `已清除应用数据：${body.packageName}` }
    }
    case "uninstall": {
      const raw = await runAdbRaw(
        adbBin,
        ["-s", body.serial, "uninstall", body.packageName],
        30_000
      )
      const outcome = formatAdbUninstallOutcome(raw)
      if (!outcome.succeeded) {
        throw new PublicOperationError(409, outcome.message)
      }
      return { message: `已卸载应用 ${body.packageName}` }
    }
  }
}

export const formatAdbUninstallOutcome = (result: {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut?: boolean
}): { succeeded: boolean; message: string } => {
  if (result.timedOut) {
    return {
      succeeded: false,
      message: "卸载超时，请刷新应用列表核实是否已卸载",
    }
  }
  const combined = `${result.stdout}\n${result.stderr}`.trim()
  if (result.exitCode === 0 && /Success/i.test(result.stdout)) {
    return { succeeded: true, message: "已卸载" }
  }
  return {
    succeeded: false,
    message: combined || "卸载应用失败",
  }
}

export const uninstallAdbPackagesBatch = async (
  body: AndroidAdbBatchUninstallBody
): Promise<AndroidAdbBatchUninstallResponse> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(body.serial)

  // 去重并保持用户勾选顺序；Android pm 并发卸载容易出现锁冲突，按顺序串行执行。
  const uniquePackages = [...new Set(body.packageNames)]
  const results: AndroidAdbBatchUninstallItemResult[] = []
  let succeededCount = 0

  for (const packageName of uniquePackages) {
    const raw = await runAdbRaw(
      adbBin,
      ["-s", body.serial, "uninstall", packageName],
      30_000
    )
    const outcome = formatAdbUninstallOutcome(raw)
    if (outcome.succeeded) {
      succeededCount += 1
    }
    results.push({
      packageName,
      succeeded: outcome.succeeded,
      message: outcome.succeeded
        ? `已卸载应用 ${packageName}`
        : outcome.message,
    })
  }

  return {
    serial: body.serial,
    total: uniquePackages.length,
    succeededCount,
    failedCount: uniquePackages.length - succeededCount,
    results,
  }
}

export const installAdbApk = async (
  body: AndroidAdbInstallBody
): Promise<{ message: string }> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(body.serial)

  const resolved = expandLocalPath(body.apkPath)
  if (!existsSync(resolved)) {
    throw new PublicOperationError(404, `本机未找到 APK 文件：${resolved}`)
  }
  const args = ["-s", body.serial, "install"]
  if (body.replace) args.push("-r")
  if (body.grantPermissions) args.push("-g")
  args.push(resolved)

  const out = await execText(adbBin, args, { timeoutMs: 120_000 })
  return {
    message: out
      ? `${path.basename(resolved)}：${out}`
      : `已安装 ${path.basename(resolved)}`,
  }
}

export const readAdbLogcat = async (
  query: AndroidAdbLogcatQuery
): Promise<AndroidAdbLogcatResponse> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(query.serial)

  const raw = await execText(
    adbBin,
    [
      "-s",
      query.serial,
      "logcat",
      "-d",
      "-t",
      String(query.lines),
      `*:${query.level}`,
    ],
    { timeoutMs: 12_000, maxBuffer: 4 * 1024 * 1024 }
  )
  const filter = query.filter?.trim() ?? ""
  const kw = filter.toLowerCase()
  const lines = kw
    ? raw.split(/\r?\n/).filter((line) => line.toLowerCase().includes(kw))
    : raw.split(/\r?\n/)
  const joined = lines.join("\n")
  const slice =
    joined.length > MAX_SHELL_OUTPUT_BYTES
      ? joined.slice(-MAX_SHELL_OUTPUT_BYTES)
      : joined
  const tailed = tailLines(slice, query.lines)

  return {
    serial: query.serial,
    lines: query.lines,
    level: query.level,
    filter,
    text: tailed.text || "暂无匹配日志",
    truncated: tailed.truncated || joined.length > MAX_SHELL_OUTPUT_BYTES,
  }
}

export const transferAdbFile = async (
  body: AndroidAdbTransferBody
): Promise<{ message: string }> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(body.serial)

  if (body.direction === "push") {
    const localResolved = expandLocalPath(body.localPath)
    if (!existsSync(localResolved)) {
      throw new PublicOperationError(404, `本机文件不存在：${localResolved}`)
    }
    const out = await execText(
      adbBin,
      ["-s", body.serial, "push", localResolved, body.remotePath],
      { timeoutMs: 120_000 }
    )
    return { message: out || `已推送到 ${body.remotePath}` }
  }

  const localResolved = expandLocalPath(body.localPath)
  const parentDir = path.dirname(localResolved)
  if (!existsSync(parentDir)) {
    throw new PublicOperationError(404, `本机目标目录不存在：${parentDir}`)
  }
  const out = await execText(
    adbBin,
    ["-s", body.serial, "pull", body.remotePath, localResolved],
    { timeoutMs: 120_000 }
  )
  return { message: out || `已拉取到 ${localResolved}` }
}
