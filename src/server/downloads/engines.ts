import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import type { DownloadEngineInfo } from "@shared/api-contract/schemas/downloads"

const execFileAsync = promisify(execFile)

const probeBinary = async (
  cmd: string,
  versionArgs: string[]
): Promise<{
  available: boolean
  path: string | null
  version: string | null
}> => {
  try {
    const { stdout: whichOut } = await execFileAsync("/usr/bin/which", [cmd], {
      timeout: 3000,
    })
    const binPath = whichOut.trim().split("\n")[0]?.trim() || null
    if (!binPath) return { available: false, path: null, version: null }
    try {
      const { stdout, stderr } = await execFileAsync(binPath, versionArgs, {
        timeout: 4000,
      })
      const firstLine = (stdout || stderr).trim().split("\n")[0]?.trim() || null
      return { available: true, path: binPath, version: firstLine }
    } catch {
      return { available: true, path: binPath, version: null }
    }
  } catch {
    return { available: false, path: null, version: null }
  }
}

export const probeDownloadEngines = async (
  douyinDownloaderDir: string
): Promise<DownloadEngineInfo[]> => {
  const [ytdlp, ffmpeg, aria2c, transmission, qbittorrent] = await Promise.all([
    probeBinary("yt-dlp", ["--version"]),
    probeBinary("ffmpeg", ["-version"]),
    probeBinary("aria2c", ["--version"]),
    probeBinary("transmission-remote", ["--version"]),
    probeBinary("qbittorrent-nox", ["--version"]),
  ])

  const douyinRunSh = path.join(douyinDownloaderDir, "run.sh")
  const douyinVenvPython = path.join(douyinDownloaderDir, ".venv/bin/python")
  const douyinAvailable =
    existsSync(douyinRunSh) && existsSync(douyinVenvPython)

  return [
    {
      id: "yt-dlp",
      name: "yt-dlp",
      available: ytdlp.available,
      path: ytdlp.path,
      version: ytdlp.version,
      note: "用于 B 站、YouTube 等站点的主页/合集/播放列表索引与视频下载（不支持抖音）",
      installHint: ytdlp.available ? null : "brew install yt-dlp",
    },
    {
      id: "ffmpeg",
      name: "ffmpeg",
      available: ffmpeg.available,
      path: ffmpeg.path,
      version: ffmpeg.version,
      note: "用于音视频合并与转码",
      installHint: ffmpeg.available ? null : "brew install ffmpeg",
    },
    {
      id: "douyin-downloader",
      name: "douyin-downloader",
      available: douyinAvailable,
      path: douyinAvailable ? douyinDownloaderDir : null,
      version: douyinAvailable ? "browser-fallback" : null,
      note: douyinAvailable
        ? "已检测到本机抖音下载器（浏览器兜底采集，运行后需手动扫码登录）"
        : `未找到 ${douyinDownloaderDir}（需含 run.sh 与 .venv/bin/python）`,
      installHint: douyinAvailable
        ? null
        : "请确认 douyin-downloader 目录路径配置正确",
    },
    {
      id: "aria2c",
      name: "aria2c",
      available: aria2c.available,
      path: aria2c.path,
      version: aria2c.version,
      note: "用于 BT 种子 / 磁力链接真实下载；未安装时仍可正常零占用索引与导出",
      installHint: aria2c.available ? null : "brew install aria2",
    },
    {
      id: "transmission-remote",
      name: "transmission-remote",
      available: transmission.available,
      path: transmission.path,
      version: transmission.version,
      note: "可选外部 BT 下载器（当前仅探测可用性）",
      installHint: transmission.available
        ? null
        : "brew install transmission-cli",
    },
    {
      id: "qbittorrent-nox",
      name: "qbittorrent-nox",
      available: qbittorrent.available,
      path: qbittorrent.path,
      version: qbittorrent.version,
      note: "可选外部 BT 下载器（当前仅探测可用性）",
      installHint: qbittorrent.available
        ? null
        : "brew install qbittorrent-cli",
    },
  ]
}
