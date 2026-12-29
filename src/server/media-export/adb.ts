import { execFile } from "node:child_process"
import { findAdbBin, parseAdbDevicesOutput } from "@server/android/shared"
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import type {
  MediaExportDevice,
  MediaExportMdnsDevice,
} from "@shared/api-contract"

export type UiNode = {
  text: string
  contentDesc: string
  resourceId: string
  className: string
  clickable: boolean
  cx: number
  cy: number
  x1: number
  y1: number
  x2: number
  y2: number
}

export const findFfmpegBin = (): string | null => findCliBin("ffmpeg")
export const findFfprobeBin = (): string | null => findCliBin("ffprobe")

const execRaw = (
  bin: string,
  args: string[],
  timeoutMs = 20_000,
  maxBuffer = 8 * 1024 * 1024
): Promise<{ code: number | null; stdout: string; stderr: string }> =>
  new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        timeout: timeoutMs,
        maxBuffer,
        env: {
          ...process.env,
          LANG: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          resolve({
            code: typeof error.code === "number" ? error.code : null,
            stdout: String(stdout ?? ""),
            stderr: String(stderr ?? "") || error.message,
          })
          return
        }
        resolve({
          code: 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
        })
      }
    )
  })

export const runAdb = async (
  serial: string | null,
  args: string[],
  timeoutMs = 25_000
): Promise<string> => {
  const adb = findAdbBin()
  if (!adb) throw new PublicOperationError(500, "未找到 adb 命令")
  const fullArgs = serial ? ["-s", serial, ...args] : args
  const res = await execRaw(adb, fullArgs, timeoutMs)
  if (res.code !== 0) {
    throw new PublicOperationError(
      500,
      `ADB 命令失败：${res.stderr.trim() || res.stdout.trim() || args.join(" ")}`
    )
  }
  return res.stdout
}

export const runAdbShell = async (
  serial: string,
  command: string,
  timeoutMs = 25_000
): Promise<string> => runAdb(serial, ["shell", command], timeoutMs)

export const runAdbRootShell = async (
  serial: string,
  command: string,
  timeoutMs = 30_000
): Promise<string> => {
  const escaped = command.replaceAll("'", "'\\''")
  return runAdbShell(serial, `su -c '${escaped}'`, timeoutMs)
}

export const parseMdnsServices = (raw: string): MediaExportMdnsDevice[] => {
  const items: MediaExportMdnsDevice[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("List of")) continue
    const parts = trimmed.split(/\s+/)
    if (parts.length >= 3 && parts[2].includes(":")) {
      items.push({
        serviceName: parts[0],
        serviceType: parts[1],
        address: parts[2],
      })
    }
  }
  return items
}

export const listMdnsDevices = async (): Promise<MediaExportMdnsDevice[]> => {
  const adb = findAdbBin()
  if (!adb) return []
  const res = await execRaw(adb, ["mdns", "services"], 5_000)
  if (res.code !== 0) return []
  return parseMdnsServices(res.stdout)
}

export const connectAdbAddress = async (
  address: string
): Promise<{ serial: string; message: string }> => {
  const clean = address.trim()
  if (!/^[A-Za-z0-9.:-]+$/.test(clean)) {
    throw new PublicOperationError(400, "设备地址格式无效")
  }
  const target = clean.includes(":") ? clean : `${clean}:5555`
  const adb = findAdbBin()
  if (!adb) throw new PublicOperationError(500, "未找到 adb 命令")
  const res = await execRaw(adb, ["connect", target], 10_000)
  const msg = `${res.stdout} ${res.stderr}`.trim()
  if (res.code !== 0 || /failed|unable|cannot|refused/i.test(msg)) {
    throw new PublicOperationError(500, `连接失败：${msg || target}`)
  }
  return { serial: target, message: msg || `已连接 ${target}` }
}

export const getMediaVolume = async (
  serial: string
): Promise<number | null> => {
  try {
    const out = await runAdbShell(
      serial,
      "cmd media_session volume --stream 3 --get 2>/dev/null | head -n 5",
      5_000
    )
    const match = out.match(/volume is (\d+)/i)
    return match ? Number.parseInt(match[1], 10) : null
  } catch {
    return null
  }
}

export const setMediaVolume = async (
  serial: string,
  level: number
): Promise<void> => {
  const clamped = Math.max(0, Math.min(30, Math.round(level)))
  await runAdbShell(
    serial,
    `cmd media_session volume --stream 3 --set ${clamped} >/dev/null 2>&1 || true`,
    5_000
  )
}

export const listExportDevices = async (): Promise<MediaExportDevice[]> => {
  const adb = findAdbBin()
  if (!adb) return []
  const res = await execRaw(adb, ["devices", "-l"], 6_000)
  if (res.code !== 0) return []
  const rawDevices = parseAdbDevicesOutput(res.stdout)
  const results: MediaExportDevice[] = []

  await Promise.all(
    rawDevices.map(async (dev) => {
      let rooted = false
      let hasSoda = false
      let hasDouyin = false
      let mediaVolume: number | null = null
      if (dev.state === "device") {
        try {
          const probe = await runAdbShell(
            dev.serial,
            [
              "(which su >/dev/null 2>&1 && echo ROOT=1 || echo ROOT=0)",
              "(pm path com.luna.music >/dev/null 2>&1 && echo SODA=1 || echo SODA=0)",
              "(pm path com.ss.android.ugc.aweme >/dev/null 2>&1 && echo DY=1 || echo DY=0)",
              "cmd media_session volume --stream 3 --get 2>/dev/null | grep -oE 'volume is [0-9]+' | head -n 1 || true",
            ].join("; "),
            6_000
          )
          rooted = probe.includes("ROOT=1")
          hasSoda = probe.includes("SODA=1")
          hasDouyin = probe.includes("DY=1")
          const volMatch = probe.match(/volume is (\d+)/i)
          mediaVolume = volMatch ? Number.parseInt(volMatch[1], 10) : null
        } catch {
          // 离线瞬间忽略探测失败，保留基础设备记录
        }
      }
      results.push({
        serial: dev.serial,
        state: dev.state,
        model: dev.model ?? dev.serial,
        product: dev.product ?? "",
        transport: dev.transport,
        rooted,
        hasSoda,
        hasDouyin,
        mediaVolume,
      })
    })
  )

  return results.sort((a, b) => {
    const score = (d: MediaExportDevice) =>
      (d.state === "device" ? 10 : 0) +
      (d.rooted ? 4 : 0) +
      (d.hasSoda ? 2 : 0) +
      (d.hasDouyin ? 2 : 0)
    return score(b) - score(a) || a.serial.localeCompare(b.serial)
  })
}

const decodeXmlEntities = (s: string): string =>
  s
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")

export const parseUiXmlNodes = (xmlText: string): UiNode[] => {
  const nodes: UiNode[] = []
  const nodeRegex = /<node\s+([^>]+?)\/?>/g
  for (const match of xmlText.matchAll(nodeRegex)) {
    const attrs = match[1]
    const getAttr = (name: string): string => {
      const m = attrs.match(new RegExp(`${name}="([^"]*)"`))
      return m ? decodeXmlEntities(m[1]) : ""
    }
    const bounds = getAttr("bounds")
    const bm = bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)
    if (!bm) continue
    const x1 = Number.parseInt(bm[1], 10)
    const y1 = Number.parseInt(bm[2], 10)
    const x2 = Number.parseInt(bm[3], 10)
    const y2 = Number.parseInt(bm[4], 10)
    nodes.push({
      text: getAttr("text").trim(),
      contentDesc: getAttr("content-desc").trim(),
      resourceId: getAttr("resource-id"),
      className: getAttr("class"),
      clickable: getAttr("clickable") === "true",
      cx: Math.floor((x1 + x2) / 2),
      cy: Math.floor((y1 + y2) / 2),
      x1,
      y1,
      x2,
      y2,
    })
  }
  return nodes
}

export const dumpUiNodes = async (serial: string): Promise<UiNode[]> => {
  const out = await runAdbShell(
    serial,
    "uiautomator dump --compressed /sdcard/hd_ui.xml 2>&1; cat /sdcard/hd_ui.xml 2>/dev/null; rm -f /sdcard/hd_ui.xml",
    15_000
  )
  const start = out.indexOf("<?xml")
  if (start === -1) return []
  return parseUiXmlNodes(out.slice(start))
}

export const pullFile = async (
  serial: string,
  remotePath: string,
  localPath: string,
  timeoutMs = 30_000
): Promise<void> => {
  await runAdb(serial, ["pull", remotePath, localPath], timeoutMs)
}

export const probeMediaFile = async (
  filePath: string
): Promise<{
  codec: string
  duration: number | null
  width: number | null
  height: number | null
}> => {
  const ffprobe = findFfprobeBin()
  if (!ffprobe) {
    return { codec: "", duration: null, width: null, height: null }
  }
  const res = await execRaw(
    ffprobe,
    [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    15_000
  )
  if (res.code !== 0) {
    return { codec: "", duration: null, width: null, height: null }
  }
  try {
    const parsed = JSON.parse(res.stdout) as {
      streams?: Array<{
        codec_type?: string
        codec_name?: string
        width?: number
        height?: number
      }>
      format?: { duration?: string }
    }
    const streams = parsed.streams ?? []
    const video = streams.find((s) => s.codec_type === "video")
    const audio = streams.find((s) => s.codec_type === "audio")
    const durationNum = parsed.format?.duration
      ? Number.parseFloat(parsed.format.duration)
      : Number.NaN
    return {
      codec: (audio?.codec_name ?? video?.codec_name ?? "").toLowerCase(),
      duration: Number.isFinite(durationNum) ? durationNum : null,
      width: typeof video?.width === "number" ? video.width : null,
      height: typeof video?.height === "number" ? video.height : null,
    }
  } catch {
    return { codec: "", duration: null, width: null, height: null }
  }
}

export const runFfmpeg = async (
  args: string[],
  timeoutMs = 120_000
): Promise<void> => {
  const ffmpeg = findFfmpegBin()
  if (!ffmpeg) {
    throw new PublicOperationError(500, "未找到 ffmpeg 命令")
  }
  const res = await execRaw(ffmpeg, args, timeoutMs)
  if (res.code !== 0) {
    throw new PublicOperationError(
      500,
      `ffmpeg 处理失败：${res.stderr.trim().slice(-240) || "未知错误"}`
    )
  }
}

export const sanitizeFilename = (raw: string, maxLen = 96): string => {
  const cleaned = raw
    .replaceAll(/[\\/:*?"<>|\r\n\t]+/g, "_")
    .replaceAll(/[\u200b-\u200f\ufeff]/g, "")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "")
  if (!cleaned) return "untitled"
  return cleaned.slice(0, maxLen)
}

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("任务已取消"))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error("任务已取消"))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })

export const wakeAndUnlock = async (serial: string): Promise<void> => {
  await runAdbShell(serial, "input keyevent 224; wm dismiss-keyguard", 5_000)
}
