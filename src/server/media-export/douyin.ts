import {
  existsSync,
  mkdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import {
  dumpUiNodes,
  probeMediaFile,
  runAdbShell,
  sanitizeFilename,
  sleep,
  wakeAndUnlock,
} from "./adb"
import { ensureScreen, type ScreenSnapshot } from "./screen-guard"
import type { MediaExportStore, StoredDouyinItem } from "./store"

const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

export type ParsedDouyinShare = {
  awemeId: string
  shareUrl: string
  author: string
  desc: string
  duration: number | null
  coverUrl: string | null
  width: number | null
  height: number | null
  playUrl: string
}

/** 从任意粘贴文本中提取全部抖音链接或视频 ID。 */
export const extractDouyinLinks = (text: string): string[] => {
  const results = new Set<string>()
  const urlMatches = text.match(
    /https?:\/\/(?:v\.douyin\.com|www\.iesdouyin\.com|www\.douyin\.com)\/[^\s"'<>，。；！）)]+/gi
  )
  for (const raw of urlMatches ?? []) {
    results.add(raw.trim())
  }
  if (results.size === 0) {
    const idMatches = text.match(/\b\d{18,20}\b/g)
    for (const id of idMatches ?? []) {
      results.add(`https://www.iesdouyin.com/share/video/${id}/`)
    }
  }
  return [...results]
}

/** 从分享页 HTML 的 `_ROUTER_DATA` 解析视频元数据与无水印直链。 */
export const parseDouyinRouterData = (
  html: string,
  fallbackAwemeId: string,
  shareUrl: string
): ParsedDouyinShare => {
  const match = html.match(/_ROUTER_DATA\s*=\s*(\{.*?\});?\s*<\/script>/s)
  if (!match) {
    throw new PublicOperationError(500, "未能解析抖音分享页 _ROUTER_DATA")
  }
  const root = JSON.parse(match[1]) as {
    loaderData?: Record<
      string,
      {
        videoInfoRes?: {
          item_list?: Array<{
            aweme_id?: string
            desc?: string
            duration?: number
            author?: { nickname?: string }
            video?: {
              duration?: number
              width?: number
              height?: number
              cover?: { url_list?: string[] }
              play_addr?: { url_list?: string[] }
            }
          }>
        }
      }
    >
  }
  const loader = root.loaderData ?? {}
  let item:
    | NonNullable<
        NonNullable<
          NonNullable<(typeof loader)[string]>["videoInfoRes"]
        >["item_list"]
      >[number]
    | null = null
  for (const entry of Object.values(loader)) {
    const first = entry?.videoInfoRes?.item_list?.[0]
    if (first) {
      item = first
      break
    }
  }
  if (!item) {
    throw new PublicOperationError(
      404,
      "抖音分享页未返回视频详情（可能已删除或为私密）"
    )
  }
  const awemeId = String(item.aweme_id || fallbackAwemeId)
  const urls = item.video?.play_addr?.url_list ?? []
  const rawPlayUrl = urls[0] ?? ""
  if (!rawPlayUrl) {
    throw new PublicOperationError(
      404,
      "未提取到视频播放地址（可能是图集作品）"
    )
  }
  const playUrl = rawPlayUrl.replace("/playwm/", "/play/")
  const rawDuration = item.video?.duration ?? item.duration ?? null
  const duration =
    typeof rawDuration === "number" && rawDuration > 0
      ? rawDuration > 1000
        ? rawDuration / 1000
        : rawDuration
      : null
  return {
    awemeId,
    shareUrl: shareUrl || `https://www.iesdouyin.com/share/video/${awemeId}/`,
    author: item.author?.nickname?.trim() || "未知作者",
    desc: item.desc?.trim() || awemeId,
    duration,
    coverUrl: item.video?.cover?.url_list?.[0] ?? null,
    width: typeof item.video?.width === "number" ? item.video.width : null,
    height: typeof item.video?.height === "number" ? item.video.height : null,
    playUrl,
  }
}

export const resolveDouyinShareLink = async (
  rawInput: string
): Promise<ParsedDouyinShare> => {
  const input = rawInput.trim()
  let awemeId = ""
  const directIdMatch = input.match(/\/(?:video|note)\/(\d{15,22})/)
  if (directIdMatch) {
    awemeId = directIdMatch[1]
  } else if (/^\d{15,22}$/.test(input)) {
    awemeId = input
  }

  let canonicalShareUrl = input
  if (!awemeId) {
    const resp = await fetch(input, {
      redirect: "follow",
      headers: { "User-Agent": MOBILE_UA },
      signal: AbortSignal.timeout(20_000),
    })
    const finalUrl = resp.url || input
    const idMatch = finalUrl.match(/\/(?:video|note)\/(\d{15,22})/)
    if (!idMatch) {
      throw new PublicOperationError(400, `无法从链接解析视频 ID：${input}`)
    }
    awemeId = idMatch[1]
    canonicalShareUrl = input
  }

  const pageUrl = `https://www.iesdouyin.com/share/video/${awemeId}/`
  const pageResp = await fetch(pageUrl, {
    headers: { "User-Agent": MOBILE_UA },
    signal: AbortSignal.timeout(20_000),
  })
  if (!pageResp.ok) {
    throw new PublicOperationError(
      500,
      `请求抖音分享页失败（HTTP ${pageResp.status}）`
    )
  }
  const html = await pageResp.text()
  return parseDouyinRouterData(html, awemeId, canonicalShareUrl)
}

const buildHdCandidateUrl = (playUrl: string): string =>
  playUrl.includes("ratio=")
    ? playUrl.replace(/ratio=[^&]+/, "ratio=1080p")
    : playUrl

export const downloadDouyinVideo = async (
  item: StoredDouyinItem,
  outputDir: string,
  overwrite: boolean
): Promise<{
  path: string
  size: number
  width: number | null
  height: number | null
  duration: number | null
}> => {
  mkdirSync(outputDir, { recursive: true })
  const filename =
    sanitizeFilename(`${item.author} - ${item.desc}`, 80) +
    `_${item.awemeId}.mp4`
  const outPath = path.join(outputDir, filename)

  if (!overwrite && item.exportedPath) {
    if (
      existsSync(item.exportedPath) &&
      statSync(item.exportedPath).size > 50_000
    ) {
      const info = await probeMediaFile(item.exportedPath)
      return {
        path: item.exportedPath,
        size: statSync(item.exportedPath).size,
        width: info.width,
        height: info.height,
        duration: info.duration,
      }
    }
  }

  const fresh = await resolveDouyinShareLink(item.shareUrl || item.awemeId)
  const candidates = [buildHdCandidateUrl(fresh.playUrl), fresh.playUrl]
  let lastError: unknown = null

  for (const url of candidates) {
    try {
      const resp = await fetch(url, {
        redirect: "follow",
        headers: {
          "User-Agent": MOBILE_UA,
          Referer: "https://www.iesdouyin.com/",
        },
        signal: AbortSignal.timeout(90_000),
      })
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`)
      }
      const buf = Buffer.from(await resp.arrayBuffer())
      if (buf.byteLength < 50_000) {
        throw new Error(`响应过小（${buf.byteLength} 字节）`)
      }
      writeFileSync(outPath, buf)
      const info = await probeMediaFile(outPath)
      return {
        path: outPath,
        size: buf.byteLength,
        width: info.width ?? fresh.width,
        height: info.height ?? fresh.height,
        duration: info.duration ?? fresh.duration,
      }
    } catch (error) {
      lastError = error
      try {
        unlinkSync(outPath)
      } catch {
        // 清理失败不阻断回退到原始链接
      }
    }
  }
  throw new PublicOperationError(
    500,
    `下载失败：${lastError instanceof Error ? lastError.message : String(lastError)}`
  )
}

const isDouyin = (snap: ScreenSnapshot) =>
  snap.packageName === "com.ss.android.ugc.aweme"

const isDouyinSplash = (snap: ScreenSnapshot) =>
  isDouyin(snap) && snap.activityName.includes("SplashActivity")

const isDouyinMeTab = (snap: ScreenSnapshot) =>
  isDouyin(snap) &&
  snap.texts.includes("收藏") &&
  (snap.texts.includes("编辑主页") || snap.texts.includes("我的订单"))

const isDouyinFavGrid = (snap: ScreenSnapshot) =>
  isDouyin(snap) &&
  snap.texts.includes("视频") &&
  snap.texts.some((t) => t.includes("我的收藏夹") || t.includes("搜索我的内容"))

const isDouyinShareSheet = (snap: ScreenSnapshot) =>
  isDouyin(snap) &&
  (snap.texts.includes("分享给") || snap.texts.includes("分享链接"))

const isDouyinSearchPage = (snap: ScreenSnapshot) =>
  isDouyin(snap) &&
  (snap.activityName.includes("SearchResultActivity") ||
    snap.nodes.some(
      (n) => n.className.includes("EditText") && n.y2 > 0 && n.y2 <= 260
    )) &&
  !snap.texts.includes("分享给")

const isDouyinVideoPlayer = (snap: ScreenSnapshot) =>
  isDouyin(snap) &&
  !isDouyinShareSheet(snap) &&
  !isDouyinSearchPage(snap) &&
  !isDouyinFavGrid(snap) &&
  !isDouyinMeTab(snap) &&
  snap.activityName.includes("UltraDetailActivity") &&
  snap.texts.some(
    (t) =>
      t.includes("评论") ||
      t.includes("分享") ||
      t.includes("收藏") ||
      t.includes("相关搜索")
  )

const canBackInDouyin = (snap: ScreenSnapshot) =>
  !(isDouyinSplash(snap) && snap.texts.includes("我"))

const canBackExceptPlayer = (snap: ScreenSnapshot) =>
  canBackInDouyin(snap) && !isDouyinVideoPlayer(snap)

const findVisibleLinkBtn = (snap: ScreenSnapshot) =>
  snap.nodes.find(
    (n) =>
      (n.text.includes("分享链接") || n.text.includes("复制链接")) &&
      n.x1 >= 0 &&
      n.x1 < 980 &&
      n.x2 <= 1080 &&
      n.x2 - n.x1 >= 60
  )

const pauseDouyinMedia = async (serial: string): Promise<void> => {
  await runAdbShell(serial, "input keyevent 127", 5_000)
}

const bringDouyinToFront = async (
  serial: string,
  signal: AbortSignal
): Promise<void> => {
  await runAdbShell(
    serial,
    "monkey -p com.ss.android.ugc.aweme -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true",
    10_000
  )
  await sleep(1_500, signal)
}

const copyCurrentDouyinVideoLink = async (params: {
  serial: string
  jobId: string
  signal: AbortSignal
  log: (msg: string) => void
  onStatus: (msg: string) => void
  onScreenshot?: (filePath: string) => void
}): Promise<string | null> => {
  const { serial, jobId, signal, log, onStatus, onScreenshot } = params
  const onEmptyDump = () => pauseDouyinMedia(serial)

  // 1. 先确保处在视频播放页且没有弹窗/浮层遮挡
  const playerSnap = await ensureScreen({
    serial,
    jobId,
    targetLabel: "抖音·视频播放页",
    isTarget: isDouyinVideoPlayer,
    canPressBack: canBackInDouyin,
    onEmptyDump,
    recover: async (_attempt, snap) => {
      if (!isDouyin(snap)) await bringDouyinToFront(serial, signal)
    },
    signal,
    log,
    onStatus,
    onScreenshot,
  })

  // 2. 动态定位分享按钮，并断言真的进入了分享面板（绝不在播放页误按返回退出）
  const shareBtn = playerSnap.nodes.find(
    (n) => n.clickable && n.contentDesc.includes("分享") && n.x1 > 750
  )
  const tapShare = shareBtn
    ? `input tap ${shareBtn.cx} ${shareBtn.cy}`
    : "input tap 990 1370"
  onStatus("打开分享面板…")
  await runAdbShell(serial, tapShare, 5_000)
  await sleep(900, signal)
  let shareSnap = await ensureScreen({
    serial,
    jobId,
    targetLabel: "抖音·分享面板",
    isTarget: isDouyinShareSheet,
    canPressBack: canBackExceptPlayer,
    onEmptyDump,
    maxAttempts: 4,
    recover: async (_attempt, snap) => {
      if (!isDouyin(snap)) {
        await bringDouyinToFront(serial, signal)
        return
      }
      await runAdbShell(serial, tapShare, 5_000)
    },
    signal,
    log,
    onStatus,
    onScreenshot,
  })

  // 3. 查找可见的「分享链接 / 复制链接」按钮（避免点到被裁切边缘的文字）
  let linkBtn = findVisibleLinkBtn(shareSnap)
  for (const dir of [
    "input swipe 900 1800 200 1800 300",
    "input swipe 200 1800 850 1800 300",
  ]) {
    if (linkBtn) break
    await runAdbShell(serial, dir, 5_000)
    await sleep(600, signal)
    shareSnap = await ensureScreen({
      serial,
      jobId,
      targetLabel: "抖音·分享面板",
      isTarget: isDouyinShareSheet,
      canPressBack: canBackExceptPlayer,
      onEmptyDump,
      maxAttempts: 2,
      signal,
      log,
      onStatus,
      onScreenshot,
    })
    linkBtn = findVisibleLinkBtn(shareSnap)
  }

  if (!linkBtn) {
    await runAdbShell(serial, "input keyevent 4", 5_000)
    return null
  }
  // 点图标上方热区更稳（文字节点本身可能不可点击）
  const linkTapY = Math.max(1500, linkBtn.cy - 80)
  onStatus("点击「分享链接」并等待返回播放页…")
  await runAdbShell(serial, `input tap ${linkBtn.cx} ${linkTapY}`, 5_000)
  await sleep(900, signal)
  await pauseDouyinMedia(serial)

  // 关闭二级「链接已复制成功」提示框，确认回到视频播放页
  const backToPlayerSnap = await ensureScreen({
    serial,
    jobId,
    targetLabel: "抖音·视频播放页",
    isTarget: isDouyinVideoPlayer,
    canPressBack: canBackInDouyin,
    onEmptyDump,
    maxAttempts: 4,
    signal,
    log,
    onStatus,
    onScreenshot,
  })

  // 4. 点右上角搜索图标打开搜索框并清空旧内容后粘贴
  const searchIcon = backToPlayerSnap.nodes.find(
    (n) =>
      (n.text === "搜索" || n.contentDesc === "搜索") && n.y2 > 0 && n.y2 < 300
  )
  const tapSearch = searchIcon
    ? `input tap ${searchIcon.cx} ${searchIcon.cy}`
    : "input tap 980 156"
  onStatus("前往搜索框读取剪贴板链接…")
  await runAdbShell(serial, tapSearch, 5_000)
  await sleep(1_200, signal)
  const searchOpenSnap = await ensureScreen({
    serial,
    jobId,
    targetLabel: "抖音·搜索框",
    isTarget: isDouyinSearchPage,
    canPressBack: canBackExceptPlayer,
    onEmptyDump,
    maxAttempts: 4,
    recover: async (_attempt, snap) => {
      if (!isDouyin(snap)) {
        await bringDouyinToFront(serial, signal)
        return
      }
      await runAdbShell(serial, tapSearch, 5_000)
      await sleep(800, signal)
    },
    signal,
    log,
    onStatus,
    onScreenshot,
  })
  const editNode = searchOpenSnap.nodes.find(
    (n) => n.className.includes("EditText") && n.y2 > 0 && n.y2 <= 260
  )
  if (editNode) {
    await runAdbShell(serial, `input tap ${editNode.cx} ${editNode.cy}`, 5_000)
    await sleep(250, signal)
  }
  await runAdbShell(
    serial,
    "input keycombination 113 29; input keyevent 67; input keyevent 279",
    5_000
  )
  await sleep(500, signal)
  const searchSnap = await ensureScreen({
    serial,
    jobId,
    targetLabel: "抖音·搜索框",
    isTarget: isDouyinSearchPage,
    canPressBack: canBackExceptPlayer,
    onEmptyDump,
    maxAttempts: 2,
    signal,
    log,
    onStatus,
    onScreenshot,
  })
  const pasted =
    searchSnap.nodes.find((n) => /douyin\.com/i.test(n.text))?.text ?? ""
  if (pasted) {
    const preview = extractDouyinLinks(pasted)[0] ?? pasted.slice(0, 48)
    log(`已读取分享链接：${preview}`)
  }

  // 5. 清空搜索框并点击左上角「返回」退出搜索页（避免双按返回键误退视频播放页）
  const backArrow = searchSnap.nodes.find(
    (n) =>
      (n.contentDesc === "返回" || n.text === "返回") && n.y2 > 0 && n.y2 < 300
  )
  await runAdbShell(
    serial,
    backArrow
      ? `input keycombination 113 29; input keyevent 67; input tap ${backArrow.cx} ${backArrow.cy}`
      : "input keycombination 113 29; input keyevent 67; input keyevent 4",
    5_000
  )
  await sleep(700, signal)
  await pauseDouyinMedia(serial)
  await ensureScreen({
    serial,
    jobId,
    targetLabel: "抖音·视频播放页",
    isTarget: isDouyinVideoPlayer,
    canPressBack: canBackInDouyin,
    onEmptyDump,
    maxAttempts: 4,
    signal,
    log,
    onStatus,
    onScreenshot,
  })
  return pasted || null
}

/** 在手机抖音「我 → 收藏 → 视频」中逐条滑动并复制分享链接入库（全程状态守卫保护）。 */
export const scanDouyinFavoritesOnDevice = async (params: {
  serial: string
  jobId: string
  limit: number
  startFromTop: boolean
  store: MediaExportStore
  signal: AbortSignal
  log: (msg: string) => void
  progress: (current: number, total: number, message: string) => void
  onScreenshot?: (filePath: string) => void
}): Promise<number> => {
  const {
    serial,
    jobId,
    limit,
    startFromTop,
    store,
    signal,
    log,
    progress,
    onScreenshot,
  } = params
  await wakeAndUnlock(serial)
  const totalTarget = limit > 0 ? limit : 0
  let scanned = 0
  const onStatus = (msg: string) => progress(scanned, totalTarget, msg)

  if (startFromTop) {
    log("正在打开抖音并进入「我 → 收藏 → 视频」（已启用状态守卫）…")
    onStatus("正在打开抖音并进入「我 → 收藏 → 视频」…")
    const recoverToMe = async (attempt: number, snap: ScreenSnapshot) => {
      if (attempt >= 5 || snap.packageName !== "com.ss.android.ugc.aweme") {
        if (attempt >= 5) {
          log("[归位] 强制重启抖音回到首页")
          await runAdbShell(
            serial,
            "am force-stop com.ss.android.ugc.aweme",
            5_000
          )
          await sleep(800, signal)
        }
        await runAdbShell(
          serial,
          "monkey -p com.ss.android.ugc.aweme -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true",
          10_000
        )
        await sleep(2_500, signal)
      }
      const curNodes = await dumpUiNodes(serial)
      const meTab = curNodes.find(
        (n) => (n.text === "我" || n.contentDesc === "我") && n.y1 > 1650
      )
      if (meTab) {
        await runAdbShell(serial, `input tap ${meTab.cx} ${meTab.cy}`, 5_000)
      } else {
        await runAdbShell(serial, "input keyevent 4", 5_000)
      }
    }
    const meOrFavSnap = await ensureScreen({
      serial,
      jobId,
      targetLabel: "抖音·我的页面/收藏列表",
      isTarget: (snap) => isDouyinMeTab(snap) || isDouyinFavGrid(snap),
      canPressBack: canBackInDouyin,
      onEmptyDump: () => pauseDouyinMedia(serial),
      recover: recoverToMe,
      signal,
      log,
      onStatus,
      onScreenshot,
    })

    if (!isDouyinFavGrid(meOrFavSnap)) {
      const favTab = meOrFavSnap.nodes.find((n) => n.text === "收藏")
      if (favTab) {
        await runAdbShell(serial, `input tap ${favTab.cx} ${favTab.cy}`, 5_000)
      } else {
        await runAdbShell(serial, "input tap 630 1400", 5_000)
      }
      await sleep(1_200, signal)
      await runAdbShell(serial, "input swipe 540 1500 540 700 350", 5_000)
      await sleep(900, signal)

      await ensureScreen({
        serial,
        jobId,
        targetLabel: "抖音·收藏视频列表",
        isTarget: isDouyinFavGrid,
        canPressBack: canBackInDouyin,
        onEmptyDump: () => pauseDouyinMedia(serial),
        recover: async () => {
          await runAdbShell(serial, "input tap 630 1400", 5_000)
          await sleep(800, signal)
          await runAdbShell(serial, "input swipe 540 1500 540 700 350", 5_000)
        },
        signal,
        log,
        onStatus,
        onScreenshot,
      })
    } else {
      log("当前已在「我 → 收藏 → 视频」列表，直接打开首条视频")
    }

    // 打开左上角第一个视频并立即暂停播放，避免 uiautomator 等动画空闲超时
    await runAdbShell(serial, "input tap 180 650", 5_000)
    await sleep(1_600, signal)
    await pauseDouyinMedia(serial)
    await ensureScreen({
      serial,
      jobId,
      targetLabel: "抖音·视频播放页",
      isTarget: isDouyinVideoPlayer,
      canPressBack: canBackInDouyin,
      onEmptyDump: () => pauseDouyinMedia(serial),
      maxAttempts: 4,
      signal,
      log,
      onStatus,
      onScreenshot,
    })
  }

  const maxCount = limit > 0 ? limit : 500
  const seenIds = new Set<string>()
  let repeatedHits = 0

  for (let i = 0; i < maxCount; i++) {
    if (signal.aborted) break
    progress(scanned, totalTarget, `正在扫描第 ${i + 1} 条收藏视频…`)
    const pasted = await copyCurrentDouyinVideoLink({
      serial,
      jobId,
      signal,
      log,
      onStatus,
      onScreenshot,
    })
    if (!pasted) {
      log(`第 ${i + 1} 条未能拿到分享链接，尝试滑到下一条`)
    } else {
      const links = extractDouyinLinks(pasted)
      if (links.length === 0) {
        log(`第 ${i + 1} 条剪贴板未识别到抖音链接`)
      } else {
        try {
          const parsed = await resolveDouyinShareLink(links[0])
          if (seenIds.has(parsed.awemeId)) {
            repeatedHits += 1
            log(`检测到重复视频 ${parsed.awemeId}（${repeatedHits}/3）`)
            if (repeatedHits >= 3) {
              log("连续重复 3 次，判断已到达收藏列表末尾")
              break
            }
          } else {
            repeatedHits = 0
            seenIds.add(parsed.awemeId)
            store.upsertDouyinItem({ ...parsed, position: i })
            scanned += 1
            log(
              `已收集 [${scanned}] ${parsed.author} - ${parsed.desc.slice(0, 36)}`
            )
            progress(
              scanned,
              limit > 0 ? limit : scanned,
              `已收集 ${scanned} 条：${parsed.author}`
            )
          }
        } catch (error) {
          log(
            `解析第 ${i + 1} 条失败：${error instanceof Error ? error.message : String(error)}`
          )
        }
      }
    }

    if (limit > 0 && scanned >= limit) {
      log(`已达到扫描上限 ${limit} 条`)
      break
    }
    // 滑到下一条视频并立即暂停播放
    await runAdbShell(serial, "input swipe 540 1500 540 350 300", 5_000)
    await sleep(1_400, signal)
    await pauseDouyinMedia(serial)
  }

  return scanned
}
