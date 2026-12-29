import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import type { SodaQuality } from "@shared/api-contract"
import {
  probeMediaFile,
  pullFile,
  runAdbRootShell,
  runAdbShell,
  runFfmpeg,
  sanitizeFilename,
  sleep,
  wakeAndUnlock,
} from "./adb"
import { ensureScreen, type ScreenSnapshot } from "./screen-guard"
import type { MediaExportStore, StoredSodaTrack } from "./store"

const popcount = (n: number): number => {
  let count = 0
  let v = n >>> 0
  while (v !== 0) {
    v &= v - 1
    count += 1
  }
  return count
}

const decodeBase36 = (byte: number): number => {
  if (byte >= 48 && byte <= 57) return byte - 48
  if (byte >= 97 && byte <= 122) return byte - 97 + 10
  return 0xff
}

/** 汽水音乐 `spade_a` 密钥还原（纯 TS 实现，输出 32 位 hex AES-128 Key）。 */
export const decryptSpadeA = (spadeA: string): string => {
  const sk = Buffer.from(spadeA, "base64")
  if (sk.length < 3) return ""
  const paddingLen = (sk[0] ^ sk[1] ^ sk[2]) - 48
  if (paddingLen < 0 || sk.length < paddingLen + 2) return ""
  const decodedLen = sk.length - paddingLen - 2
  const sub = sk.subarray(1, sk.length - paddingLen)
  const buff = Buffer.concat([Buffer.from([0xfa, 0x55]), sub])
  const out = Buffer.alloc(sub.length)
  for (let i = 0; i < sub.length; i++) {
    let v = (sub[i] ^ buff[i]) - popcount(i) - 21
    while (v < 0) v += 0xff
    out[i] = v
  }
  const skipBytes = decodeBase36(out[0])
  const end = Math.max(1, 1 + decodedLen - skipBytes)
  return out.subarray(1, end).toString("utf8")
}

const QUALITY_ORDER: Record<SodaQuality, string[]> = {
  lossless: ["lossless", "hi_res", "highest", "higher", "medium"],
  highest: ["highest", "hi_res", "higher", "medium"],
  higher: ["higher", "highest", "medium"],
  medium: ["medium", "higher", "highest"],
}

type VideoListEntry = {
  main_url?: string
  video_meta?: {
    quality?: string
    bitrate?: number
    size?: number
    vtype?: string
  }
  encrypt_info?: {
    encrypt?: boolean
    spade_a?: string
  }
}

const pickQualityEntry = (
  list: VideoListEntry[],
  preferred: SodaQuality
): VideoListEntry | null => {
  const order = QUALITY_ORDER[preferred]
  for (const target of order) {
    const hit = list.find((item) => item.video_meta?.quality === target)
    if (hit) return hit
  }
  return list[0] ?? null
}

const decodeMainUrl = (raw: string): string => {
  if (!raw) return ""
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf8")
    return decoded.startsWith("http") ? decoded : raw
  } catch {
    return raw
  }
}

const getCurrentMediaDescription = async (serial: string): Promise<string> => {
  try {
    const out = await runAdbShell(
      serial,
      "dumpsys media_session | grep 'description=' | head -n 1",
      5_000
    )
    const match = out.match(/description=(.*)/)
    return match ? match[1].trim() : ""
  } catch {
    return ""
  }
}

export type ParsedNetCachePlaylists = {
  playlists: Array<{
    name: string
    section: "created" | "collected"
    expectedCount: number
    updatedAt: number
  }>
  tracks: Array<{
    id: string
    playlistName: string
    vid: string
    name: string
    artists: string[]
    album: string
    duration: number | null
    ptype: "track" | "video"
  }>
}

/**
 * 从汽水音乐本地 `NetCacheLoader/<uid>/` 目录的明文 JSON 缓存解析精确歌单列表与已缓存曲目。
 * 完全不走 UI、零弹窗干扰、零误识别。
 */
export const parseSodaNetCacheDir = (
  cacheDir: string
): ParsedNetCachePlaylists => {
  let latestCreatedTs = -1
  let latestCreated: ParsedNetCachePlaylists["playlists"] = []
  let latestCollectedTs = -1
  let latestCollected: ParsedNetCachePlaylists["playlists"] = []
  const tracks: ParsedNetCachePlaylists["tracks"] = []

  const files = readdirSync(cacheDir)
    .map((name) => path.join(cacheDir, name))
    .filter((full) => {
      try {
        return statSync(full).isFile()
      } catch {
        return false
      }
    })

  for (const file of files) {
    const mtime = statSync(file).mtimeMs
    let data: Record<string, unknown>
    try {
      const raw = readFileSync(file, "utf8")
      if (!raw.startsWith("{")) continue
      data = JSON.parse(raw) as Record<string, unknown>
    } catch {
      continue
    }

    if (Array.isArray(data.playlists) && mtime > latestCreatedTs) {
      const list = (data.playlists as Array<Record<string, unknown>>)
        .filter((p) => typeof p.title === "string" && p.title.trim())
        .map((p) => ({
          name: String(p.title).trim(),
          section: "created" as const,
          expectedCount: Number(p.count_tracks ?? 0) || 0,
          updatedAt: mtime,
        }))
      if (list.length > 0) {
        latestCreatedTs = mtime
        latestCreated = list
      }
    }

    if (Array.isArray(data.mixed_collections) && mtime > latestCollectedTs) {
      const list = (data.mixed_collections as Array<Record<string, unknown>>)
        .filter((c) => c.item_type === "playlist" && c.playlist)
        .map((c) => c.playlist as Record<string, unknown>)
        .filter((p) => typeof p.title === "string" && p.title.trim())
        .map((p) => ({
          name: String(p.title).trim(),
          section: "collected" as const,
          expectedCount: Number(p.count_tracks ?? 0) || 0,
          updatedAt: mtime,
        }))
      if (list.length > 0) {
        latestCollectedTs = mtime
        latestCollected = list
      }
    }
  }

  const validNames = new Set([
    ...latestCreated.map((p) => p.name),
    ...latestCollected.map((p) => p.name),
  ])

  // 仅从当前仍存在于最新歌单列表的详情缓存提取曲目元信息
  for (const file of files) {
    let data: Record<string, unknown>
    try {
      const raw = readFileSync(file, "utf8")
      if (!raw.startsWith("{")) continue
      data = JSON.parse(raw) as Record<string, unknown>
    } catch {
      continue
    }
    if (!Array.isArray(data.media_resources) || !data.playlist) continue
    const pl = data.playlist as Record<string, unknown>
    const plName = typeof pl.title === "string" ? pl.title.trim() : ""
    if (!plName || (validNames.size > 0 && !validNames.has(plName))) continue

    for (const entry of data.media_resources as Array<
      Record<string, unknown>
    >) {
      const entity = entry.entity as Record<string, unknown> | undefined
      const wrapper = entity?.track_wrapper as
        | Record<string, unknown>
        | undefined
      const track = wrapper?.track as Record<string, unknown> | undefined
      if (!track) continue
      const id = String(track.id ?? "").trim()
      const vid = String(track.vid ?? "").trim()
      const name = String(track.name ?? "").trim()
      if (!id || !vid || !name) continue
      const artists = Array.isArray(track.artists)
        ? (track.artists as Array<Record<string, unknown>>)
            .map((a) => String(a.name ?? "").trim())
            .filter(Boolean)
        : []
      const albumObj = track.album as Record<string, unknown> | undefined
      const album = String(albumObj?.name ?? "").trim()
      const rawDur = Number(track.duration ?? 0)
      tracks.push({
        id,
        playlistName: plName,
        vid,
        name,
        artists,
        album,
        duration:
          Number.isFinite(rawDur) && rawDur > 0
            ? rawDur > 1000
              ? rawDur / 1000
              : rawDur
            : null,
        ptype: "track",
      })
    }
  }

  return {
    playlists: [...latestCreated, ...latestCollected],
    tracks,
  }
}

const pullSodaNetCache = async (
  serial: string,
  localDir: string
): Promise<void> => {
  rmSync(localDir, { recursive: true, force: true })
  mkdirSync(localDir, { recursive: true })
  // 动态定位非 0 的登录用户目录
  const uidOut = await runAdbRootShell(
    serial,
    "ls -1 /data/user/0/com.luna.music/cache/NetCacheLoader/ 2>/dev/null | grep -E '^[0-9]+$' | grep -v '^0$' | head -n 1",
    10_000
  )
  const uid = uidOut.trim()
  if (!uid) {
    throw new PublicOperationError(
      400,
      "未找到汽水音乐已登录用户的本地缓存目录，请先在手机上登录并打开一次「我的」"
    )
  }
  await runAdbRootShell(
    serial,
    [
      "rm -rf /data/local/tmp/hd_ncl",
      "mkdir -p /data/local/tmp/hd_ncl",
      `cp /data/user/0/com.luna.music/cache/NetCacheLoader/${uid}/* /data/local/tmp/hd_ncl/ 2>/dev/null || true`,
      "chmod 644 /data/local/tmp/hd_ncl/* 2>/dev/null || true",
    ].join(" && "),
    20_000
  )
  await pullFile(serial, "/data/local/tmp/hd_ncl/.", localDir, 30_000)
  await runAdbRootShell(serial, "rm -rf /data/local/tmp/hd_ncl", 10_000)
}

/** 直读手机汽水音乐 `NetCacheLoader` 明文 JSON 缓存同步最新歌单（零 UI、零弹窗干扰）。 */
export const scanSodaPlaylistsOnDevice = async (params: {
  serial: string
  store: MediaExportStore
  signal: AbortSignal
  log: (msg: string) => void
  progress: (current: number, total: number, message: string) => void
}): Promise<number> => {
  const { serial, store, signal, log, progress } = params
  if (signal.aborted) throw new Error("任务已取消")

  progress(0, 0, "正在直接读取汽水音乐本地歌单缓存（无需操作界面）…")
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-soda-ncl-"))
  try {
    await pullSodaNetCache(serial, tempDir)
    const parsed = parseSodaNetCacheDir(tempDir)
    if (parsed.playlists.length === 0) {
      throw new PublicOperationError(
        404,
        "本地缓存中暂无歌单 JSON，请先在手机汽水音乐中打开一次「我的」页面刷新缓存"
      )
    }

    store.upsertSodaPlaylists(parsed.playlists)
    if (parsed.tracks.length > 0) {
      store.upsertSodaTracks(parsed.tracks)
    }

    // 清理手机上已删除且本地没有已导出文件的陈旧歌单记录
    const freshNames = new Set(parsed.playlists.map((p) => p.name))
    const existing = store.listSodaPlaylists()
    const staleEmpty = existing
      .filter((p) => !freshNames.has(p.name) && p.exportedCount === 0)
      .map((p) => p.name)
    if (staleEmpty.length > 0) {
      store.deleteSodaPlaylists(staleEmpty)
      log(`已自动清理手机端已删除的歌单记录：${staleEmpty.join("、")}`)
    }
    const staleWithFiles = existing
      .filter((p) => !freshNames.has(p.name) && p.exportedCount > 0)
      .map((p) => p.name)
    if (staleWithFiles.length > 0) {
      log(
        `提示：以下歌单已不在手机上，但本地仍有已导出文件故保留：${staleWithFiles.join("、")}`
      )
    }

    for (const pl of parsed.playlists) {
      log(
        `[缓存] ${pl.section === "collected" ? "收藏" : "自建"} · ${pl.name}（${pl.expectedCount} 首）`
      )
    }
    progress(
      parsed.playlists.length,
      parsed.playlists.length,
      `已从本地缓存读取 ${parsed.playlists.length} 个歌单`
    )
    return parsed.playlists.length
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

/** 从手机汽水音乐私有数据库中动态拉取最新 player_*.db 与 recent_played_*.db。 */
const pullSodaDatabases = async (
  serial: string,
  localDir: string
): Promise<void> => {
  rmSync(localDir, { recursive: true, force: true })
  mkdirSync(localDir, { recursive: true })
  await runAdbRootShell(
    serial,
    [
      "rm -rf /data/local/tmp/hd_luna",
      "mkdir -p /data/local/tmp/hd_luna",
      "cp /data/user/0/com.luna.music/databases/player_*.db* /data/user/0/com.luna.music/databases/recent_played_*.db* /data/local/tmp/hd_luna/ 2>/dev/null || true",
      "chmod 644 /data/local/tmp/hd_luna/* 2>/dev/null || true",
    ].join(" && "),
    20_000
  )
  await pullFile(serial, "/data/local/tmp/hd_luna/.", localDir, 30_000)
  await runAdbRootShell(serial, "rm -rf /data/local/tmp/hd_luna", 10_000)
}

const findFirstMatchingDb = (dir: string, prefix: string): string | null => {
  const files = readdirSync(dir)
    .filter(
      (f) =>
        f.startsWith(prefix) && f.endsWith(".db") && !f.startsWith(`${prefix}0`)
    )
    .map((f) => path.join(dir, f))
  if (files.length === 0) return null
  return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
}

const ingestSodaDatabases = (
  localDir: string,
  playlistName: string,
  preferredQuality: SodaQuality,
  store: MediaExportStore
): { totalTracks: number; haveUrl: number } => {
  const playerDbPath = findFirstMatchingDb(localDir, "player_")
  const recentDbPath = findFirstMatchingDb(localDir, "recent_played_")

  const mediaMap = new Map<
    string,
    {
      url: string
      spadeA: string
      encrypt: boolean
      quality: string
      duration: number | null
    }
  >()

  if (playerDbPath) {
    const db = new DatabaseSync(playerDbPath, { readOnly: true })
    try {
      const rows = db
        .prepare("SELECT mediaId, videoModelString FROM player_info")
        .all() as Array<{ mediaId: string; videoModelString: string | null }>
      for (const row of rows) {
        if (!row.videoModelString) continue
        try {
          const parsed = JSON.parse(row.videoModelString) as {
            video_duration?: number
            video_list?: VideoListEntry[]
          }
          const entry = pickQualityEntry(
            parsed.video_list ?? [],
            preferredQuality
          )
          if (!entry) continue
          const url = decodeMainUrl(entry.main_url ?? "")
          if (!url) continue
          mediaMap.set(row.mediaId, {
            url,
            spadeA: entry.encrypt_info?.spade_a ?? "",
            encrypt: Boolean(entry.encrypt_info?.encrypt),
            quality: entry.video_meta?.quality ?? preferredQuality,
            duration:
              typeof parsed.video_duration === "number"
                ? parsed.video_duration
                : null,
          })
        } catch {
          // 跳过格式异常的单条记录
        }
      }
    } finally {
      db.close()
    }
  }

  let totalTracks = 0
  let haveUrl = 0

  if (recentDbPath) {
    const db = new DatabaseSync(recentDbPath, { readOnly: true })
    try {
      const sources = db
        .prepare(
          "SELECT queueId, type, playlistOrderList FROM cached_play_source ORDER BY updateTime DESC"
        )
        .all() as Array<{
        queueId: string
        type: string
        playlistOrderList: string | null
      }>
      const target = sources.find((s) => s.type !== "daily_mix")
      if (target) {
        const rows = db
          .prepare(
            "SELECT id, playableType, playableJson FROM cached_playable WHERE queueId = ?"
          )
          .all(target.queueId) as Array<{
          id: string
          playableType: string
          playableJson: string
        }>
        const parsedTracks: Array<{
          id: string
          playlistName: string
          vid: string
          name: string
          artists: string[]
          album: string
          duration: number | null
          ptype: "track" | "video"
          url?: string
          spadeA?: string
          encrypt?: boolean
          quality?: string
        }> = []

        for (const row of rows) {
          if (row.playableType !== "track" && row.playableType !== "video") {
            continue
          }
          try {
            const payload = JSON.parse(row.playableJson) as {
              track?: {
                vid?: string
                name?: string
                artists?: Array<{ name?: string }>
                album?: { name?: string }
                duration?: number
              }
              video?: {
                vid?: string
                video_id?: string
                title?: string
                artists?: Array<{ name?: string }>
                album?: { name?: string }
                duration?: number
              }
              vid?: string
              name?: string
              artists?: Array<{ name?: string }>
              album?: { name?: string }
              duration?: number
            }
            if (row.playableType === "track") {
              const tr = payload.track ?? payload
              const vid = tr.vid ?? ""
              const name = tr.name?.trim() ?? ""
              if (!vid || !name) continue
              const media = mediaMap.get(vid)
              if (media) haveUrl += 1
              parsedTracks.push({
                id: row.id,
                playlistName,
                vid,
                name,
                artists: (tr.artists ?? [])
                  .map((a) => a.name?.trim() ?? "")
                  .filter(Boolean),
                album: tr.album?.name?.trim() ?? "",
                duration:
                  media?.duration ??
                  (typeof tr.duration === "number"
                    ? tr.duration > 1000
                      ? tr.duration / 1000
                      : tr.duration
                    : null),
                ptype: "track",
                url: media?.url,
                spadeA: media?.spadeA,
                encrypt: media?.encrypt,
                quality: media?.quality,
              })
            } else {
              const v = payload.video ?? {}
              const vid = v.vid || v.video_id || ""
              const name = v.title?.trim() ?? ""
              if (!vid || !name) continue
              const media = mediaMap.get(vid)
              if (media) haveUrl += 1
              const artists = (v.artists ?? [])
                .map((a) => a.name?.trim() ?? "")
                .filter(Boolean)
              parsedTracks.push({
                id: row.id,
                playlistName,
                vid,
                name,
                artists: artists.length > 0 ? artists : ["抖音原声"],
                album: v.album?.name?.trim() ?? "",
                duration:
                  media?.duration ??
                  (typeof v.duration === "number"
                    ? v.duration > 1000
                      ? v.duration / 1000
                      : v.duration
                    : null),
                ptype: "video",
                url: media?.url,
                spadeA: media?.spadeA,
                encrypt: media?.encrypt,
                quality: media?.quality,
              })
            }
          } catch {
            // 跳过解析失败的单项
          }
        }
        totalTracks = parsedTracks.length
        if (parsedTracks.length > 0) {
          store.upsertSodaTracks(parsedTracks)
        }
      }
    } finally {
      db.close()
    }
  }

  return { totalTracks, haveUrl }
}

const isSodaMeTab = (snap: ScreenSnapshot): boolean =>
  snap.packageName === "com.luna.music" &&
  snap.texts.includes("歌单") &&
  snap.texts.includes("历史播放")

const isSodaPlaylistDetail = (
  snap: ScreenSnapshot,
  playlistName: string
): boolean =>
  snap.packageName === "com.luna.music" &&
  snap.texts.some((t) => t.includes("播放全部")) &&
  snap.texts.some((t) => t === playlistName)

export const harvestSodaPlaylist = async (params: {
  serial: string
  jobId: string
  playlistName: string
  expectedCount: number
  quality: SodaQuality
  store: MediaExportStore
  signal: AbortSignal
  log: (msg: string) => void
  progress: (current: number, total: number, message: string) => void
  onScreenshot?: (filePath: string) => void
}): Promise<{ totalTracks: number; haveUrl: number }> => {
  const {
    serial,
    jobId,
    playlistName,
    expectedCount,
    quality,
    store,
    signal,
    log,
    progress,
    onScreenshot,
  } = params

  await wakeAndUnlock(serial)
  log(`正在打开汽水音乐并进入歌单「${playlistName}」…`)

  const recoverToMeTab = async (attempt: number, snap: ScreenSnapshot) => {
    if (attempt >= 5 || snap.packageName !== "com.luna.music") {
      if (attempt >= 5) {
        await runAdbShell(serial, "am force-stop com.luna.music", 5_000)
        await sleep(800, signal)
      }
      await runAdbShell(
        serial,
        "monkey -p com.luna.music -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true",
        10_000
      )
      await sleep(1_800, signal)
    }
    const curNodes = await (await import("./adb")).dumpUiNodes(serial)
    const meTab = curNodes.find(
      (n) => (n.text === "我的" || n.contentDesc === "我的") && n.y1 > 1650
    )
    if (meTab) {
      await runAdbShell(serial, `input tap ${meTab.cx} ${meTab.cy}`, 5_000)
    } else {
      await runAdbShell(serial, "input keyevent 4", 5_000)
    }
  }

  const meSnap = await ensureScreen({
    serial,
    jobId,
    targetLabel: "汽水音乐·我的歌单页",
    isTarget: isSodaMeTab,
    recover: recoverToMeTab,
    signal,
    log,
    onScreenshot,
  })

  // 在「我的」页查找并点击目标歌单（配合守卫确保过程中弹出广告也会自动关）
  let openedDetail = false
  for (let i = 0; i < 8; i++) {
    if (signal.aborted) break
    const curSnap =
      i === 0
        ? meSnap
        : await ensureScreen({
            serial,
            jobId,
            targetLabel: "汽水音乐·我的歌单页",
            isTarget: (s) =>
              isSodaMeTab(s) || isSodaPlaylistDetail(s, playlistName),
            recover: recoverToMeTab,
            signal,
            log,
            onScreenshot,
          })
    if (isSodaPlaylistDetail(curSnap, playlistName)) {
      openedDetail = true
      break
    }
    const hit = curSnap.nodes.find(
      (n) => n.text === playlistName && n.x1 >= 220 && n.cy > 140 && n.cy < 1700
    )
    if (hit) {
      await runAdbShell(serial, `input tap ${hit.cx} ${hit.cy}`, 5_000)
      await sleep(1_200, signal)
      const detailSnap = await ensureScreen({
        serial,
        jobId,
        targetLabel: `汽水歌单「${playlistName}」详情页`,
        isTarget: (s) => isSodaPlaylistDetail(s, playlistName),
        maxAttempts: 4,
        signal,
        log,
        onScreenshot,
      })
      const playAll = detailSnap.nodes.find((n) => n.text.includes("播放全部"))
      if (playAll) {
        await runAdbShell(
          serial,
          `input tap ${playAll.cx} ${playAll.cy}`,
          5_000
        )
      } else {
        await runAdbShell(serial, "input tap 230 1250", 5_000)
      }
      openedDetail = true
      break
    }
    await runAdbShell(serial, "input swipe 540 1500 540 720 350", 5_000)
    await sleep(750, signal)
  }

  if (!openedDetail) {
    throw new PublicOperationError(
      404,
      `未在手机汽水音乐上找到歌单「${playlistName}」`
    )
  }

  await sleep(2_400, signal)

  const tempDbDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-soda-db-"))
  try {
    await pullSodaDatabases(serial, tempDbDir)
    let stats = ingestSodaDatabases(tempDbDir, playlistName, quality, store)
    const seenDescs: string[] = []
    let cur = await getCurrentMediaDescription(serial)
    if (cur) seenDescs.push(cur)

    const maxSteps = Math.max(expectedCount + 14, stats.totalTracks + 14, 15)
    let sameCount = 0
    let wrapHits = 0

    for (let step = 1; step <= maxSteps; step++) {
      if (signal.aborted) break
      const prev = cur
      await runAdbShell(
        serial,
        "cmd media_session dispatch next >/dev/null 2>&1",
        5_000
      )
      await sleep(1_050, signal)
      const deadline = Date.now() + 3_000
      while (Date.now() < deadline && !signal.aborted) {
        cur = await getCurrentMediaDescription(serial)
        if (cur && cur !== prev) break
        await sleep(300, signal)
      }

      if (cur === prev) {
        sameCount += 1
        if (sameCount >= 4) break
      } else {
        sameCount = 0
        if (step > 5 && seenDescs.slice(0, 3).includes(cur)) {
          wrapHits += 1
          if (wrapHits >= 2) break
        } else if (cur && !seenDescs.includes(cur)) {
          seenDescs.push(cur)
        }
      }

      if (step % 12 === 0 || step === maxSteps) {
        await pullSodaDatabases(serial, tempDbDir)
        stats = ingestSodaDatabases(tempDbDir, playlistName, quality, store)
        log(
          `[${playlistName}] 已采集 ${stats.haveUrl}/${stats.totalTracks || expectedCount} 首`
        )
        progress(
          stats.haveUrl,
          stats.totalTracks || expectedCount,
          `正在采集「${playlistName}」${stats.haveUrl}/${stats.totalTracks || expectedCount}`
        )
      }
    }

    await pullSodaDatabases(serial, tempDbDir)
    stats = ingestSodaDatabases(tempDbDir, playlistName, quality, store)
    await runAdbShell(
      serial,
      "cmd media_session dispatch pause >/dev/null 2>&1",
      5_000
    )
    return stats
  } finally {
    rmSync(tempDir(tempDbDir), { recursive: true, force: true })
  }
}

const tempDir = (dir: string) => dir

export const downloadAndExportSodaTrack = async (
  track: StoredSodaTrack,
  outputDir: string,
  preferredQuality: SodaQuality
): Promise<{ path: string; size: number; quality: string }> => {
  if (!track.url) {
    throw new PublicOperationError(400, "缺少音频直链，请先执行采集")
  }
  const playlistDir = path.join(
    outputDir,
    sanitizeFilename(track.playlistName, 64)
  )
  mkdirSync(playlistDir, { recursive: true })
  const artistStr =
    track.artists.length > 0 ? track.artists.join("、") : "未知歌手"
  const baseName = sanitizeFilename(`${artistStr} - ${track.name}`, 100)

  const dlTempDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-soda-dl-"))
  const rawPath = path.join(dlTempDir, `${track.id}.bin`)
  try {
    const resp = await fetch(track.url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(45_000),
    })
    if (!resp.ok) {
      throw new PublicOperationError(500, `音频下载失败（HTTP ${resp.status}）`)
    }
    const buf = Buffer.from(await resp.arrayBuffer())
    writeFileSync(rawPath, buf)

    const probed = await probeMediaFile(rawPath)
    const ext =
      probed.codec === "mp3"
        ? ".mp3"
        : probed.codec === "flac"
          ? ".flac"
          : ".m4a"
    const outPath = path.join(playlistDir, baseName + ext)

    const args: string[] = ["-y", "-v", "error"]
    if (track.encrypt && track.spadeA) {
      const key = decryptSpadeA(track.spadeA)
      if (!key) {
        throw new PublicOperationError(500, "未能还原音频解密密钥")
      }
      args.push("-decryption_key", key)
    }
    args.push(
      "-i",
      rawPath,
      "-vn",
      "-c:a",
      "copy",
      "-metadata",
      `title=${track.name}`,
      "-metadata",
      `artist=${artistStr}`
    )
    if (track.album) {
      args.push("-metadata", `album=${track.album}`)
    }
    args.push(outPath)

    await runFfmpeg(args, 90_000)
    const size = statSync(outPath).size
    return {
      path: outPath,
      size,
      quality: track.quality || preferredQuality,
    }
  } finally {
    rmSync(dlTempDir, { recursive: true, force: true })
  }
}
