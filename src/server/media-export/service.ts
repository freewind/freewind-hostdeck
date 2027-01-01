import {
  createReadStream,
  existsSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs"
import path from "node:path"
import { findAdbBin } from "@server/android/shared"
import { PublicOperationError } from "@server/common/public-error"
import type {
  MediaExportDeleteSodaPlaylistsResponse,
  MediaExportDouyinAddLinksResponse,
  MediaExportDouyinItem,
  MediaExportDouyinItemsQuery,
  MediaExportDouyinScanBody,
  MediaExportJob,
  MediaExportJobsResponse,
  MediaExportSettings,
  MediaExportSodaExportBody,
  MediaExportSodaPlaylist,
  MediaExportSodaTrack,
  MediaExportSodaTracksQuery,
  MediaExportStatus,
  MediaExportSyncLocalResponse,
  SodaQuality,
  UpdateMediaExportSettingsBody,
} from "@shared/api-contract"
import {
  connectAdbAddress,
  findFfmpegBin,
  getMediaVolume,
  listExportDevices,
  listMdnsDevices,
  probeMediaFile,
  sanitizeFilename,
  setMediaVolume,
} from "./adb"
import { extractDouyinLinks, resolveDouyinShareLink } from "./douyin"
import {
  checkDouyinLoginInEgo,
  createEgoProfile,
  downloadDouyinVideosInEgo,
  listEgoBrowserStatus,
  openDouyinInEgo,
  scanDouyinFavoritesInEgo,
} from "./ego-douyin"
import { SCREENSHOT_DIR, ScreenGuardBlockedError } from "./screen-guard"
import {
  downloadAndExportSodaTrack,
  harvestSodaPlaylist,
  scanSodaPlaylistsOnDevice,
} from "./soda"
import {
  getMediaExportStore,
  type MediaExportStore,
  type StoredDouyinItem,
} from "./store"

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".webm": "video/webm",
}

const isPathInside = (target: string, root: string): boolean => {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(target)
  return (
    resolvedTarget === resolvedRoot ||
    resolvedTarget.startsWith(resolvedRoot + path.sep)
  )
}

const formatLogLine = (msg: string): string => {
  const d = new Date()
  const hh = String(d.getHours()).padStart(2, "0")
  const mm = String(d.getMinutes()).padStart(2, "0")
  const ss = String(d.getSeconds()).padStart(2, "0")
  return `[${hh}:${mm}:${ss}] ${msg}`
}

export class MediaExportService {
  private readonly store: MediaExportStore
  private activeJobId: string | null = null
  private activeAbort: AbortController | null = null

  constructor(store: MediaExportStore = getMediaExportStore()) {
    this.store = store
  }

  private getActiveJob(): MediaExportJob | null {
    if (!this.activeJobId) return null
    const job = this.store.getJob(this.activeJobId)
    if (job?.status !== "running") {
      this.activeJobId = null
      this.activeAbort = null
      return null
    }
    return job
  }

  async getStatus(): Promise<MediaExportStatus> {
    const [devices, mdnsDevices] = await Promise.all([
      listExportDevices(),
      listMdnsDevices(),
    ])
    return {
      adbAvailable: Boolean(findAdbBin()),
      ffmpegAvailable: Boolean(findFfmpegBin()),
      devices,
      mdnsDevices,
      settings: this.store.getSettings(),
      activeJob: this.getActiveJob(),
      summary: this.store.getSummary(),
    }
  }

  async connectDevice(address: string) {
    return connectAdbAddress(address)
  }

  updateSettings(patch: UpdateMediaExportSettingsBody): MediaExportSettings {
    return this.store.updateSettings(patch)
  }

  listSodaPlaylists(): MediaExportSodaPlaylist[] {
    return this.store.listSodaPlaylists()
  }

  deleteSodaPlaylists(
    names: string[],
    deleteFiles = false
  ): MediaExportDeleteSodaPlaylistsResponse {
    const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    if (unique.length === 0) {
      throw new PublicOperationError(400, "请至少选择一个歌单")
    }
    const { deletedPlaylists, deletedTracks } =
      this.store.deleteSodaPlaylists(unique)
    let deletedDirs = 0
    if (deleteFiles) {
      const settings = this.store.getSettings()
      for (const name of unique) {
        const dirPath = path.resolve(
          settings.sodaOutputDir,
          sanitizeFilename(name, 64)
        )
        if (
          dirPath !== path.resolve(settings.sodaOutputDir) &&
          isPathInside(dirPath, settings.sodaOutputDir) &&
          existsSync(dirPath)
        ) {
          rmSync(dirPath, { recursive: true, force: true })
          deletedDirs += 1
        }
      }
    }
    return {
      deletedPlaylists,
      deletedTracks,
      deletedDirs,
      message: deleteFiles
        ? `已删除 ${deletedPlaylists} 个歌单记录（${deletedTracks} 首曲目，${deletedDirs} 个本地目录）`
        : `已删除 ${deletedPlaylists} 个歌单记录（${deletedTracks} 首曲目，保留本地文件）`,
    }
  }

  listSodaTracks(query: MediaExportSodaTracksQuery): MediaExportSodaTrack[] {
    return this.store.listSodaTracks(query)
  }

  listDouyinItems(query: MediaExportDouyinItemsQuery): MediaExportDouyinItem[] {
    return this.store.listDouyinItems(query)
  }

  listJobs(): MediaExportJobsResponse {
    return {
      activeJob: this.getActiveJob(),
      items: this.store.listJobs(),
    }
  }

  cancelJob(jobId: string): { message: string } {
    if (this.activeJobId !== jobId || !this.activeAbort) {
      throw new PublicOperationError(404, "该任务未在运行中")
    }
    this.activeAbort.abort()
    return { message: "已发送取消信号，等待当前步骤结束" }
  }

  async addDouyinLinks(
    text: string
  ): Promise<MediaExportDouyinAddLinksResponse> {
    const links = extractDouyinLinks(text)
    if (links.length === 0) {
      throw new PublicOperationError(
        400,
        "未在文本中识别到抖音分享链接或视频 ID"
      )
    }
    const added: MediaExportDouyinItem[] = []
    const failed: Array<{ input: string; reason: string }> = []
    for (const link of links) {
      try {
        const parsed = await resolveDouyinShareLink(link)
        const stored = this.store.upsertDouyinItem(parsed)
        added.push(this.toPublicDouyin(stored))
      } catch (error) {
        failed.push({
          input: link,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }
    return { added, failed }
  }

  deleteDouyinItem(awemeId: string, deleteFile: boolean): { message: string } {
    const removed = this.store.deleteDouyinItem(awemeId)
    if (!removed) {
      throw new PublicOperationError(404, "未找到对应的视频记录")
    }
    if (deleteFile && removed.exportedPath) {
      const settings = this.store.getSettings()
      if (isPathInside(removed.exportedPath, settings.douyinOutputDir)) {
        try {
          if (existsSync(removed.exportedPath)) {
            unlinkSync(removed.exportedPath)
          }
        } catch {
          return { message: "记录已删除，但本地文件删除失败" }
        }
      }
    }
    return { message: deleteFile ? "已删除记录和本地文件" : "已删除记录" }
  }

  /** 扫描本地默认/配置导出目录，把磁盘已有的音视频同步回数据库展示。 */
  async syncLocalFiles(): Promise<MediaExportSyncLocalResponse> {
    const settings = this.store.getSettings()
    let sodaMatched = 0
    let douyinMatched = 0

    // 1. 汽水音乐导出目录：<root>/<playlist>/<artist - title>.(m4a|mp3|flac)
    if (existsSync(settings.sodaOutputDir)) {
      const entries = readdirSync(settings.sodaOutputDir, {
        withFileTypes: true,
      })
      const playlistUpserts: Array<{
        name: string
        section: "created" | "collected"
        expectedCount: number
      }> = []
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const playlistName = entry.name
        const plDir = path.join(settings.sodaOutputDir, playlistName)
        const audioFiles = readdirSync(plDir).filter((f) =>
          /\.(m4a|mp3|flac)$/i.test(f)
        )
        if (audioFiles.length === 0) continue
        playlistUpserts.push({
          name: playlistName,
          section: "created",
          expectedCount: audioFiles.length,
        })
        const existingTracks = this.store.listStoredSodaTracks({ playlistName })
        for (const file of audioFiles) {
          const fullPath = path.join(plDir, file)
          const size = statSync(fullPath).size
          const stem = file.replace(/\.(m4a|mp3|flac)$/i, "")
          const sepIdx = stem.indexOf(" - ")
          const artistPart = sepIdx >= 0 ? stem.slice(0, sepIdx) : "未知歌手"
          const titlePart = sepIdx >= 0 ? stem.slice(sepIdx + 3) : stem
          const matched = existingTracks.find(
            (t) =>
              t.exportedPath === fullPath ||
              sanitizeFilename(
                `${t.artists.length > 0 ? t.artists.join("、") : "未知歌手"} - ${t.name}`,
                100
              ) === stem
          )
          if (matched) {
            this.store.markSodaTrackResult(matched.id, {
              status: "exported",
              path: fullPath,
              size,
              quality: matched.exportedQuality ?? settings.sodaQuality,
            })
          } else {
            const syntheticId = `local_${playlistName}_${stem}`
            this.store.upsertSodaTracks([
              {
                id: syntheticId,
                playlistName,
                vid: "",
                name: titlePart,
                artists: artistPart.split("、").filter(Boolean),
                album: "",
                duration: null,
                ptype: "track",
              },
            ])
            this.store.markSodaTrackResult(syntheticId, {
              status: "exported",
              path: fullPath,
              size,
              quality: settings.sodaQuality,
            })
          }
          sodaMatched += 1
        }
      }
      if (playlistUpserts.length > 0) {
        this.store.upsertSodaPlaylists(playlistUpserts)
      }
    }

    // 2. 抖音收藏导出目录：<root>/<author> - <desc>_<awemeId>.mp4
    if (existsSync(settings.douyinOutputDir)) {
      const files = readdirSync(settings.douyinOutputDir).filter((f) =>
        f.toLowerCase().endsWith(".mp4")
      )
      for (const file of files) {
        const idMatch = file.match(/_(\d{15,22})\.mp4$/i)
        if (!idMatch) continue
        const awemeId = idMatch[1]
        const fullPath = path.join(settings.douyinOutputDir, file)
        const size = statSync(fullPath).size
        const stem = file.replace(/_\d{15,22}\.mp4$/i, "")
        const sepIdx = stem.indexOf(" - ")
        const author = sepIdx >= 0 ? stem.slice(0, sepIdx) : "未知作者"
        const desc = sepIdx >= 0 ? stem.slice(sepIdx + 3) : stem
        const info = await probeMediaFile(fullPath)
        this.store.upsertDouyinItem({
          awemeId,
          shareUrl: `https://www.iesdouyin.com/share/video/${awemeId}/`,
          author,
          desc,
          duration: info.duration,
          coverUrl: null,
          width: info.width,
          height: info.height,
          playUrl: "",
        })
        this.store.markDouyinResult(awemeId, {
          status: "exported",
          path: fullPath,
          size,
          width: info.width,
          height: info.height,
          duration: info.duration,
        })
        douyinMatched += 1
      }
    }

    return {
      sodaMatched,
      douyinMatched,
      message: `已同步本地文件：汽水音乐 ${sodaMatched} 首，抖音视频 ${douyinMatched} 个`,
    }
  }

  openExportedFileStream(filePath: string) {
    const settings = this.store.getSettings()
    const resolved = path.resolve(filePath)
    const allowed =
      isPathInside(resolved, settings.sodaOutputDir) ||
      isPathInside(resolved, settings.douyinOutputDir)
    if (!allowed) {
      throw new PublicOperationError(403, "仅允许访问已配置的导出目录内的文件")
    }
    if (!existsSync(resolved)) {
      throw new PublicOperationError(404, "文件不存在或已被移动")
    }
    const stat = statSync(resolved)
    const ext = path.extname(resolved).toLowerCase()
    return {
      name: path.basename(resolved),
      size: stat.size,
      contentType: CONTENT_TYPES[ext] ?? "application/octet-stream",
      stream: createReadStream(resolved),
    }
  }

  openJobScreenshotStream(jobId: string) {
    const shotPath = this.store.getJobScreenshotPath(jobId)
    if (!shotPath) {
      throw new PublicOperationError(404, "该任务没有保存异常截图")
    }
    const resolved = path.resolve(shotPath)
    if (!isPathInside(resolved, SCREENSHOT_DIR) || !existsSync(resolved)) {
      throw new PublicOperationError(404, "异常截图文件不存在")
    }
    const stat = statSync(resolved)
    return {
      name: path.basename(resolved),
      size: stat.size,
      contentType: "image/png",
      stream: createReadStream(resolved),
    }
  }

  private async resolveOnlineDevice(
    requestedSerial?: string,
    opts?: {
      requireRoot?: boolean
      requireSoda?: boolean
      requireDouyin?: boolean
    }
  ): Promise<string> {
    const devices = await listExportDevices()
    const online = devices.filter((d) => d.state === "device")
    if (online.length === 0) {
      throw new PublicOperationError(
        400,
        "未检测到在线的 Android 设备，请先连接 ADB"
      )
    }
    const settings = this.store.getSettings()
    const preferred = requestedSerial?.trim() || settings.deviceSerial.trim()
    let target = preferred
      ? online.find((d) => d.serial === preferred)
      : undefined
    if (!target) {
      target =
        online.find(
          (d) =>
            (!opts?.requireRoot || d.rooted) &&
            (!opts?.requireSoda || d.hasSoda) &&
            (!opts?.requireDouyin || d.hasDouyin)
        ) ?? online[0]
    }
    if (opts?.requireRoot && !target.rooted) {
      throw new PublicOperationError(
        400,
        `设备 ${target.model} 未获取 Root 权限，无法读取汽水音乐私有库`
      )
    }
    if (opts?.requireSoda && !target.hasSoda) {
      throw new PublicOperationError(400, `设备 ${target.model} 未安装汽水音乐`)
    }
    if (opts?.requireDouyin && !target.hasDouyin) {
      throw new PublicOperationError(400, `设备 ${target.model} 未安装抖音`)
    }
    return target.serial
  }

  private startBackgroundJob(
    kind: MediaExportJob["kind"],
    deviceSerial: string | null,
    runner: (ctx: {
      jobId: string
      signal: AbortSignal
      log: (msg: string) => void
      progress: (current: number, total: number, message: string) => void
      onScreenshot: (filePath: string) => void
    }) => Promise<string>
  ): MediaExportJob {
    if (this.getActiveJob()) {
      throw new PublicOperationError(
        409,
        "已有正在执行的扫描或导出任务，请等待完成或先取消"
      )
    }
    const job = this.store.createJob(kind, deviceSerial)
    const abort = new AbortController()
    this.activeJobId = job.id
    this.activeAbort = abort

    const logs: string[] = []
    const log = (msg: string) => {
      logs.push(formatLogLine(msg))
      if (logs.length > 200) logs.shift()
      this.store.updateJob(job.id, { logs: [...logs] })
    }
    const progress = (current: number, total: number, message: string) => {
      this.store.updateJob(job.id, {
        progressCurrent: current,
        progressTotal: total,
        message,
        logs: [...logs],
      })
    }

    const onScreenshot = (filePath: string) => {
      this.store.updateJob(job.id, { screenshotPath: filePath })
    }

    const settings = this.store.getSettings()
    void (async () => {
      let prevVolume: number | null = null
      try {
        if (deviceSerial && settings.autoMute) {
          prevVolume = await getMediaVolume(deviceSerial)
          await setMediaVolume(deviceSerial, 0)
          if (prevVolume !== null && prevVolume > 0) {
            log(`已临时静音设备媒体音量（原音量 ${prevVolume}）`)
          }
        }
        const finalMessage = await runner({
          jobId: job.id,
          signal: abort.signal,
          log,
          progress,
          onScreenshot,
        })
        if (abort.signal.aborted) {
          log("任务已取消")
          this.store.updateJob(job.id, {
            status: "cancelled",
            message: "已取消",
            logs: [...logs],
            finishedAt: Date.now(),
          })
        } else {
          log(finalMessage)
          this.store.updateJob(job.id, {
            status: "completed",
            message: finalMessage,
            logs: [...logs],
            finishedAt: Date.now(),
          })
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        const screenshotPath =
          error instanceof ScreenGuardBlockedError
            ? error.screenshotPath
            : undefined
        if (abort.signal.aborted) {
          log("任务已取消")
          this.store.updateJob(job.id, {
            status: "cancelled",
            message: "已取消",
            logs: [...logs],
            screenshotPath,
            finishedAt: Date.now(),
          })
        } else {
          log(`任务失败：${msg}`)
          this.store.updateJob(job.id, {
            status: "failed",
            message: msg,
            logs: [...logs],
            screenshotPath,
            finishedAt: Date.now(),
          })
        }
      } finally {
        if (
          deviceSerial &&
          settings.autoMute &&
          settings.restoreVolume &&
          prevVolume !== null &&
          prevVolume > 0
        ) {
          try {
            await setMediaVolume(deviceSerial, prevVolume)
            log(`已恢复设备媒体音量至 ${prevVolume}`)
            this.store.updateJob(job.id, { logs: [...logs] })
          } catch {
            // 恢复音量失败不覆盖主结果
          }
        }
        if (this.activeJobId === job.id) {
          this.activeJobId = null
          this.activeAbort = null
        }
      }
    })()

    return job
  }

  async startSodaScan(deviceSerial?: string): Promise<MediaExportJob> {
    const serial = await this.resolveOnlineDevice(deviceSerial, {
      requireRoot: true,
      requireSoda: true,
    })
    return this.startBackgroundJob("soda_scan", serial, async (ctx) => {
      const count = await scanSodaPlaylistsOnDevice({
        serial,
        store: this.store,
        signal: ctx.signal,
        log: ctx.log,
        progress: ctx.progress,
      })
      return `汽水音乐歌单扫描完成：共发现 ${count} 个歌单`
    })
  }

  async startSodaExport(
    body: MediaExportSodaExportBody
  ): Promise<MediaExportJob> {
    const settings = this.store.getSettings()
    const quality: SodaQuality = body.quality ?? settings.sodaQuality
    const playlistNames = [...new Set(body.playlistNames)]
    const trackIds = [...new Set(body.trackIds)]

    if (playlistNames.length === 0 && trackIds.length === 0) {
      throw new PublicOperationError(400, "请至少选择一个歌单或曲目")
    }

    const needPhone =
      playlistNames.length > 0 ||
      this.store.listStoredSodaTracks({ trackIds }).some((t) => !t.url)
    const serial = needPhone
      ? await this.resolveOnlineDevice(body.deviceSerial, {
          requireRoot: true,
          requireSoda: true,
        })
      : null

    return this.startBackgroundJob("soda_export", serial, async (ctx) => {
      const allPlaylists = this.store.listSodaPlaylists()
      const expectedMap = new Map(
        allPlaylists.map((p) => [p.name, p.expectedCount])
      )

      if (serial && playlistNames.length > 0) {
        for (const plName of playlistNames) {
          if (ctx.signal.aborted) break
          const existing = this.store.listStoredSodaTracks({
            playlistName: plName,
          })
          const allHaveUrl =
            existing.length > 0 &&
            existing.every((t) => Boolean(t.url)) &&
            body.skipHarvestIfCached
          if (!allHaveUrl) {
            await harvestSodaPlaylist({
              serial,
              jobId: ctx.jobId,
              playlistName: plName,
              expectedCount: expectedMap.get(plName) ?? 30,
              quality,
              store: this.store,
              signal: ctx.signal,
              log: ctx.log,
              progress: ctx.progress,
              onScreenshot: ctx.onScreenshot,
            })
          } else {
            ctx.log(`歌单「${plName}」已缓存全部直链，跳过手机切歌采集`)
          }
        }
      }

      const targets =
        trackIds.length > 0
          ? this.store.listStoredSodaTracks({ trackIds })
          : playlistNames.flatMap((pl) =>
              this.store.listStoredSodaTracks({ playlistName: pl })
            )
      const uniqueTargets = [...new Map(targets.map((t) => [t.id, t])).values()]
      let ok = 0
      let skip = 0
      let fail = 0

      for (let i = 0; i < uniqueTargets.length; i++) {
        if (ctx.signal.aborted) break
        const tr = uniqueTargets[i]
        ctx.progress(
          i + 1,
          uniqueTargets.length,
          `导出汽水音乐 (${i + 1}/${uniqueTargets.length})：${tr.name}`
        )
        if (
          tr.exportedPath &&
          existsSync(tr.exportedPath) &&
          tr.exportedQuality === quality &&
          statSync(tr.exportedPath).size > 10_000
        ) {
          skip += 1
          continue
        }
        try {
          const res = await downloadAndExportSodaTrack(
            tr,
            settings.sodaOutputDir,
            quality
          )
          this.store.markSodaTrackResult(tr.id, {
            status: "exported",
            path: res.path,
            size: res.size,
            quality: res.quality,
          })
          ok += 1
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error)
          this.store.markSodaTrackResult(tr.id, {
            status: "failed",
            error: msg,
          })
          fail += 1
          ctx.log(`导出失败「${tr.name}」：${msg}`)
        }
      }
      return `汽水音乐导出完成：成功 ${ok}，跳过 ${skip}，失败 ${fail}`
    })
  }

  async getDouyinBrowserStatus() {
    const settings = this.store.getSettings()
    return listEgoBrowserStatus(settings.douyinEgoProfileId)
  }

  async createDouyinProfile(name: string) {
    const created = await createEgoProfile(name)
    this.store.updateSettings({ douyinEgoProfileId: created.profileId })
    return created
  }

  async openDouyinBrowser() {
    const settings = this.store.getSettings()
    return openDouyinInEgo(settings.douyinEgoProfileId)
  }

  async checkDouyinBrowser() {
    const settings = this.store.getSettings()
    return checkDouyinLoginInEgo(settings.douyinEgoProfileId)
  }

  async startDouyinScan(
    body: MediaExportDouyinScanBody
  ): Promise<MediaExportJob> {
    const settings = this.store.getSettings()
    const profileId = settings.douyinEgoProfileId
    return this.startBackgroundJob("douyin_scan", null, async (ctx) => {
      const count = await scanDouyinFavoritesInEgo({
        profileId,
        limit: body.limit,
        signal: ctx.signal,
        log: ctx.log,
        progress: ctx.progress,
        onItem: (item, position) => {
          this.store.upsertDouyinItem({ ...item, position })
        },
      })
      return `抖音收藏扫描完成（Ego Lite · ${profileId}）：新增/更新 ${count} 条视频`
    })
  }

  startDouyinExport(body: {
    awemeIds: string[]
    overwrite?: boolean
  }): MediaExportJob {
    const settings = this.store.getSettings()
    const items = this.store.listStoredDouyinItems({
      awemeIds: [...new Set(body.awemeIds)],
    })
    if (items.length === 0) {
      throw new PublicOperationError(404, "未找到选中的抖音视频记录")
    }
    const profileId = settings.douyinEgoProfileId
    return this.startBackgroundJob("douyin_export", null, async (ctx) => {
      const { ok, fail } = await downloadDouyinVideosInEgo({
        profileId,
        items,
        outputDir: settings.douyinOutputDir,
        overwrite: Boolean(body.overwrite),
        signal: ctx.signal,
        log: ctx.log,
        progress: ctx.progress,
        onDownloaded: (awemeId, res) => {
          this.store.markDouyinResult(awemeId, {
            status: "exported",
            path: res.path,
            size: res.size,
            width: res.width,
            height: res.height,
            duration: res.duration,
          })
        },
        onFailed: (awemeId, error) => {
          this.store.markDouyinResult(awemeId, {
            status: "failed",
            error,
          })
        },
      })
      return `抖音收藏下载完成（Ego Lite · ${profileId}）：成功 ${ok}，失败 ${fail}`
    })
  }

  private toPublicDouyin(item: StoredDouyinItem): MediaExportDouyinItem {
    return {
      awemeId: item.awemeId,
      shareUrl: item.shareUrl,
      author: item.author,
      desc: item.desc,
      duration: item.duration,
      coverUrl: item.coverUrl,
      width: item.width,
      height: item.height,
      exportedPath: item.exportedPath,
      exportedSize: item.exportedSize,
      status: item.status,
      error: item.error,
      position: item.position,
      discoveredAt: item.discoveredAt,
      exportedAt: item.exportedAt,
    }
  }
}

let singletonService: MediaExportService | null = null

export const getMediaExportService = (): MediaExportService => {
  if (!singletonService) {
    singletonService = new MediaExportService()
  }
  return singletonService
}
