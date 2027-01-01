import { existsSync, mkdirSync, statSync, unlinkSync } from "node:fs"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import {
  EGO_EVENT_PREFIX,
  EGO_RESULT_PREFIX,
  findEgoBrowserBin,
  getEgoLiteService,
  parseEgoImportResult,
  parsePrefixedJsonLine,
  runEgoNodeScript,
} from "@server/ego-lite/service"
import type {
  MediaExportCreateEgoProfileResponse,
  MediaExportDouyinBrowserCheckResponse,
  MediaExportDouyinBrowserOpenResponse,
  MediaExportDouyinBrowserStatus,
} from "@shared/api-contract"
import { probeMediaFile, sanitizeFilename } from "./adb"
import { type ParsedDouyinShare, parseDouyinCollectionResponse } from "./douyin"
import type { StoredDouyinItem } from "./store"

const DOUYIN_HOME_URL = "https://www.douyin.com/"
const DOUYIN_FAVORITE_URL =
  "https://www.douyin.com/user/self?showTab=favorite_collection"

export const buildDouyinSpaceName = (profileId: string): string =>
  `hostdeck:douyin:${profileId.trim() || "Default"}`

export { findEgoBrowserBin, parseEgoImportResult, parsePrefixedJsonLine }

const buildEnsureSpacePrelude = (profileId: string): string => {
  const spaceName = buildDouyinSpaceName(profileId)
  return `
const PROFILE_ID = ${JSON.stringify(profileId)};
const SPACE_NAME = ${JSON.stringify(spaceName)};
const EVENT_PREFIX = ${JSON.stringify(EGO_EVENT_PREFIX)};
const RESULT_PREFIX = ${JSON.stringify(EGO_RESULT_PREFIX)};
const emitEvent = (payload) => console.log(EVENT_PREFIX + " " + JSON.stringify(payload));
const emitResult = (payload) => console.log(RESULT_PREFIX + " " + JSON.stringify(payload));

const availableProfiles = await profiles();
const matchedProfile = availableProfiles.find((p) => p.id === PROFILE_ID);
if (!matchedProfile) {
  throw new Error(
    "未在 Ego Lite 中找到 Profile「" + PROFILE_ID + "」。请先在 Ego Lite 管理页或右上角新建该 Profile，刷新后重新选择。"
  );
}

const ensureSpaceAndPage = async () => {
  const spaces = await listTaskSpaces();
  const existing = spaces.find((s) => s.name === SPACE_NAME);
  let task;
  if (existing) {
    if (existing.ownership === "user" || existing.state === "finished") {
      task = await claimTaskSpace(existing.id ?? SPACE_NAME);
    } else if (existing.state === "user_control") {
      throw new Error(
        "Ego Lite 任务空间「" + SPACE_NAME + "」正由用户控制中，请操作完成后交回控制权再重试。"
      );
    } else {
      task = await useTaskSpace(existing.id ?? SPACE_NAME);
    }
  } else {
    task = await createTaskSpace(SPACE_NAME, { profileId: PROFILE_ID });
  }
  const tabs = await task.tabs();
  const targetTab = tabs.find((t) => t.label && /douyin\\.com/i.test(t.url)) ?? tabs.find((t) => t.label);
  const page = targetTab ? task.page(targetTab.label) : await task.newPage();
  return { task, page };
};

const readDouyinLoginState = async (page) => {
  const { cookies } = await page.cdp("Network.getCookies", {
    urls: ["https://www.douyin.com"],
  }).catch(() => ({ cookies: [] }));
  const names = new Set((cookies || []).map((c) => c.name));
  const loginStatus = (cookies || []).find((c) => c.name === "LOGIN_STATUS")?.value;
  const hasCookie = names.has("sessionid") || names.has("sessionid_ss") || loginStatus === "1";
  const dom = await page.evaluate(() => {
    const bodyText = document.body?.innerText || "";
    const hasLoginModal = /扫码登录|登录后免费畅享|验证码登录/.test(bodyText);
    const loginBtn = [...document.querySelectorAll("button, div[role='button'], a")]
      .some((el) => {
        const t = (el.textContent || "").trim();
        return t === "登录" || t === "立即登录";
      });
    const avatar = document.querySelector('[data-e2e="user-avatar"], img[alt*="头像"]');
    return {
      url: location.href,
      hasLoginModal,
      hasLoginBtn: loginBtn && !avatar,
      nickname: avatar?.getAttribute("alt")?.replace(/头像$/g, "")?.trim() || null,
    };
  }).catch(() => ({
    url: "",
    hasLoginModal: false,
    hasLoginBtn: false,
    nickname: null,
  }));
  const loggedIn = hasCookie && !dom.hasLoginModal;
  return {
    loggedIn,
    hasCookie,
    url: dom.url,
    nickname: dom.nickname,
    hasLoginModal: dom.hasLoginModal,
  };
};
`
}

export const createEgoProfile = async (
  rawName: string
): Promise<MediaExportCreateEgoProfileResponse> => {
  const created = await getEgoLiteService().createProfile(rawName)
  return {
    profileId: created.profileId,
    name: created.name,
    spaceName: buildDouyinSpaceName(created.profileId),
    message: `${created.message}并绑定给抖音`,
  }
}

export const listEgoBrowserStatus = async (
  configuredProfileId: string
): Promise<MediaExportDouyinBrowserStatus> => {
  const profileId = configuredProfileId.trim() || "Default"
  const spaceName = buildDouyinSpaceName(profileId)
  const status = await getEgoLiteService().getStatus()
  if (!status.available) {
    return {
      available: false,
      configuredProfileId: profileId,
      spaceName,
      profiles: [],
      activeSpace: null,
      error: status.error,
    }
  }
  const activeSpace = status.spaces.find((s) => s.name === spaceName) ?? null
  return {
    available: true,
    configuredProfileId: profileId,
    spaceName,
    profiles: status.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      isDefault: p.isDefault,
    })),
    activeSpace: activeSpace
      ? {
          id: activeSpace.id,
          name: activeSpace.name,
          ownership: activeSpace.ownership,
          profileId: activeSpace.profileId,
          state: activeSpace.state,
          tabTitles: activeSpace.recentTabTitles,
        }
      : null,
    error: status.profiles.some((p) => p.id === profileId)
      ? null
      : `未在 Ego Lite 中找到已配置的 Profile「${profileId}」，请重新选择或在 Ego Lite 中创建`,
  }
}

export const openDouyinInEgo = async (
  profileId: string
): Promise<MediaExportDouyinBrowserOpenResponse> => {
  const effectiveProfileId = profileId.trim() || "Default"
  const spaceName = buildDouyinSpaceName(effectiveProfileId)
  const res = await runEgoNodeScript<{ url: string }>({
    timeoutMs: 30_000,
    script: `
${buildEnsureSpacePrelude(effectiveProfileId)}
const { page } = await ensureSpaceAndPage();
const currentUrl = await page.url();
if (!/douyin\\.com/i.test(currentUrl || "")) {
  await page.goto(${JSON.stringify(DOUYIN_FAVORITE_URL)});
}
const finalUrl = await page.url();
emitResult({ url: finalUrl || ${JSON.stringify(DOUYIN_FAVORITE_URL)} });
`,
  })
  return {
    spaceName,
    profileId: effectiveProfileId,
    url: res.url,
    message: `已在 Ego Lite（Profile：${effectiveProfileId}）打开抖音窗口，登录态将随 Profile 持久保存`,
  }
}

export const checkDouyinLoginInEgo = async (
  profileId: string
): Promise<MediaExportDouyinBrowserCheckResponse> => {
  const effectiveProfileId = profileId.trim() || "Default"
  const res = await runEgoNodeScript<{
    loggedIn: boolean
    url: string
    nickname: string | null
    hasLoginModal: boolean
  }>({
    timeoutMs: 30_000,
    script: `
${buildEnsureSpacePrelude(effectiveProfileId)}
const { page } = await ensureSpaceAndPage();
const currentUrl = await page.url();
if (!/douyin\\.com/i.test(currentUrl || "")) {
  await page.goto(${JSON.stringify(DOUYIN_HOME_URL)});
  await page.waitForTimeout(1500);
}
const state = await readDouyinLoginState(page);
emitResult(state);
`,
  })
  return {
    loggedIn: res.loggedIn,
    url: res.url,
    nickname: res.nickname,
    message: res.loggedIn
      ? `已登录抖音${res.nickname ? `（${res.nickname}）` : ""}，可直接扫描和下载收藏`
      : "当前 Profile 未登录抖音，请点击「打开浏览器登录」在 Ego Lite 中扫码登录",
  }
}

type ScanEvent =
  | { type: "log"; message: string }
  | { type: "response"; url: string; body: string }
  | { type: "not_logged_in"; message: string }

export const scanDouyinFavoritesInEgo = async (params: {
  profileId: string
  limit: number
  signal: AbortSignal
  log: (msg: string) => void
  progress: (current: number, total: number, message: string) => void
  onItem: (item: ParsedDouyinShare, position: number) => void
}): Promise<number> => {
  const effectiveProfileId = params.profileId.trim() || "Default"
  const seenIds = new Set<string>()
  let notLoggedInMessage: string | null = null
  const totalTarget = params.limit > 0 ? params.limit : 0

  params.log(
    `正在使用 Ego Lite Profile「${effectiveProfileId}」打开抖音收藏页面…`
  )
  params.progress(0, totalTarget, "正在打开 Ego Lite 抖音收藏页…")

  await runEgoNodeScript<{ done: boolean }, ScanEvent>({
    signal: params.signal,
    timeoutMs: 10 * 60_000,
    onEvent: (ev) => {
      if (ev.type === "log") {
        params.log(ev.message)
        return
      }
      if (ev.type === "not_logged_in") {
        notLoggedInMessage = ev.message
        return
      }
      if (ev.type === "response") {
        const parsed = parseDouyinCollectionResponse(ev.body)
        let addedInBatch = 0
        for (const item of parsed.items) {
          if (seenIds.has(item.awemeId)) continue
          if (params.limit > 0 && seenIds.size >= params.limit) break
          const position = seenIds.size
          seenIds.add(item.awemeId)
          params.onItem(item, position)
          addedInBatch += 1
          params.progress(
            seenIds.size,
            totalTarget || seenIds.size,
            `已收集 ${seenIds.size} 条：${item.author}`
          )
        }
        if (addedInBatch > 0) {
          params.log(
            `从收藏响应采集到 ${addedInBatch} 条视频（累计 ${seenIds.size}）`
          )
        }
      }
    },
    script: `
${buildEnsureSpacePrelude(effectiveProfileId)}
const LIMIT = ${JSON.stringify(params.limit)};
const FAVORITE_URL = ${JSON.stringify(DOUYIN_FAVORITE_URL)};
const COLLECTION_RE = /\\/aweme\\/v1\\/web\\/(?:aweme\\/listcollection|collects\\/video\\/list)/i;

const { page } = await ensureSpaceAndPage();
await page.cdp("Network.enable");
await page.events().catch(() => []);

await page.goto(FAVORITE_URL);
await page.waitForTimeout(2500);

const pendingReqIds = new Map();
const seenAwemeIds = new Set();
let hasMore = true;
let responseCount = 0;

const pumpResponses = async () => {
  const events = await page.events().catch(() => []);
  for (const ev of events || []) {
    const method = ev.method || ev.type || "";
    const p = ev.params || {};
    if (method === "Network.responseReceived" && p.requestId && COLLECTION_RE.test(p.response?.url || "")) {
      pendingReqIds.set(p.requestId, p.response.url);
    }
    if (method === "Network.loadingFinished" && p.requestId && pendingReqIds.has(p.requestId)) {
      const reqUrl = pendingReqIds.get(p.requestId);
      pendingReqIds.delete(p.requestId);
      try {
        const res = await page.cdp("Network.getResponseBody", { requestId: p.requestId });
        const rawBody = res.base64Encoded ? Buffer.from(res.body, "base64").toString("utf8") : res.body;
        if (rawBody) {
          responseCount += 1;
          try {
            const parsed = JSON.parse(rawBody);
            for (const item of parsed.aweme_list || []) {
              if (item && item.aweme_id) seenAwemeIds.add(String(item.aweme_id));
            }
            if (parsed.has_more === 0 || parsed.has_more === false) {
              hasMore = false;
            }
          } catch {}
          emitEvent({ type: "response", url: reqUrl, body: rawBody });
        }
      } catch (err) {
        emitEvent({ type: "log", message: "读取收藏响应体失败：" + (err?.message || String(err)) });
      }
    }
  }
};

await pumpResponses();
const loginState = await readDouyinLoginState(page);
if (!loginState.loggedIn && responseCount === 0) {
  emitEvent({
    type: "not_logged_in",
    message: "当前 Ego Lite Profile 未登录抖音，已在浏览器打开登录页，请扫码登录后重新扫描。",
  });
  emitResult({ done: false });
} else {
  let idleRounds = 0;
  let lastCount = seenAwemeIds.size;
  for (let round = 0; round < 120; round++) {
    if (LIMIT > 0 && seenAwemeIds.size >= LIMIT) break;
    await page.evaluate(() => {
      window.scrollBy(0, 1400);
      const candidates = [...document.querySelectorAll("div, main, section")].filter((el) => {
        const style = getComputedStyle(el);
        return (
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          el.scrollHeight > el.clientHeight + 80 &&
          el.clientHeight > 300
        );
      });
      for (const el of candidates) {
        el.scrollTop = el.scrollHeight;
      }
    }).catch(() => {});
    await page.waitForTimeout(1400);
    await pumpResponses();

    if (LIMIT > 0 && seenAwemeIds.size >= LIMIT) break;
    if (seenAwemeIds.size === lastCount) {
      idleRounds += 1;
    } else {
      idleRounds = 0;
      lastCount = seenAwemeIds.size;
    }
    if (!hasMore && idleRounds >= 1) {
      emitEvent({ type: "log", message: "已到达抖音收藏列表末尾" });
      break;
    }
    if (idleRounds >= 6) {
      emitEvent({ type: "log", message: "连续 6 次滚动未发现新增收藏，停止扫描" });
      break;
    }
  }

  emitResult({ done: true, total: seenAwemeIds.size });
}
`,
  })

  if (notLoggedInMessage) {
    throw new PublicOperationError(403, notLoggedInMessage)
  }
  return seenIds.size
}

type DownloadEvent =
  | { type: "log"; message: string }
  | { type: "downloaded"; awemeId: string; outPath: string; size: number }
  | { type: "failed"; awemeId: string; error: string }

export const downloadDouyinVideosInEgo = async (params: {
  profileId: string
  items: StoredDouyinItem[]
  outputDir: string
  overwrite: boolean
  signal: AbortSignal
  log: (msg: string) => void
  progress: (current: number, total: number, message: string) => void
  onDownloaded: (
    awemeId: string,
    info: {
      path: string
      size: number
      width: number | null
      height: number | null
      duration: number | null
    }
  ) => void
  onFailed: (awemeId: string, error: string) => void
}): Promise<{ ok: number; fail: number }> => {
  mkdirSync(params.outputDir, { recursive: true })
  const effectiveProfileId = params.profileId.trim() || "Default"
  let ok = 0
  let fail = 0
  let doneCount = 0
  const total = params.items.length

  const pendingItems: Array<{
    awemeId: string
    author: string
    desc: string
    playUrl: string
    outPath: string
  }> = []

  for (const item of params.items) {
    if (params.signal.aborted) break
    const filename =
      sanitizeFilename(`${item.author} - ${item.desc}`, 80) +
      `_${item.awemeId}.mp4`
    const outPath = path.join(params.outputDir, filename)

    if (
      !params.overwrite &&
      item.exportedPath &&
      existsSync(item.exportedPath) &&
      statSync(item.exportedPath).size > 50_000
    ) {
      const stat = statSync(item.exportedPath)
      const info = await probeMediaFile(item.exportedPath)
      params.onDownloaded(item.awemeId, {
        path: item.exportedPath,
        size: stat.size,
        width: info.width ?? item.width,
        height: info.height ?? item.height,
        duration: info.duration ?? item.duration,
      })
      ok += 1
      doneCount += 1
      params.progress(
        doneCount,
        total,
        `已存在跳过 (${doneCount}/${total})：${item.author}`
      )
      continue
    }

    pendingItems.push({
      awemeId: item.awemeId,
      author: item.author,
      desc: item.desc,
      playUrl: item.playUrl,
      outPath,
    })
  }

  if (pendingItems.length === 0 || params.signal.aborted) {
    return { ok, fail }
  }

  params.log(
    `正在通过 Ego Lite Profile「${effectiveProfileId}」下载 ${pendingItems.length} 条视频…`
  )

  await runEgoNodeScript<{ done: boolean }, DownloadEvent>({
    signal: params.signal,
    timeoutMs: Math.max(5 * 60_000, pendingItems.length * 90_000),
    onEvent: async (ev) => {
      if (ev.type === "log") {
        params.log(ev.message)
        return
      }
      if (ev.type === "downloaded") {
        const info = await probeMediaFile(ev.outPath)
        params.onDownloaded(ev.awemeId, {
          path: ev.outPath,
          size: ev.size,
          width: info.width,
          height: info.height,
          duration: info.duration,
        })
        ok += 1
        doneCount += 1
        const item = pendingItems.find((i) => i.awemeId === ev.awemeId)
        params.progress(
          doneCount,
          total,
          `浏览器下载完成 (${doneCount}/${total})：${item?.author ?? ev.awemeId}`
        )
        params.log(
          `已导出 ${item?.author ?? ev.awemeId} - ${(item?.desc ?? "").slice(0, 28)}（${(ev.size / 1e6).toFixed(1)} MB）`
        )
        return
      }
      if (ev.type === "failed") {
        params.onFailed(ev.awemeId, ev.error)
        fail += 1
        doneCount += 1
        params.progress(
          doneCount,
          total,
          `下载失败 (${doneCount}/${total})：${ev.awemeId}`
        )
        params.log(`导出失败 ${ev.awemeId}：${ev.error}`)
      }
    },
    script: `
const fs = await import("node:fs");
${buildEnsureSpacePrelude(effectiveProfileId)}
const ITEMS = ${JSON.stringify(pendingItems)};
const DETAIL_RE = /\\/aweme\\/v1\\/web\\/aweme\\/detail\\//i;

const pickUrlFromDetail = (rawBody) => {
  try {
    const parsed = JSON.parse(rawBody);
    const detail = parsed?.aweme_detail;
    if (!detail?.video) return "";
    const rates = (detail.video.bit_rate || [])
      .filter((b) => b?.play_addr?.url_list?.length > 0)
      .sort((a, b) => (b.bit_rate || 0) - (a.bit_rate || 0));
    const url = rates[0]?.play_addr?.url_list?.[0] || detail.video.play_addr?.url_list?.[0] || "";
    return url ? url.replace("/playwm/", "/play/") : "";
  } catch {
    return "";
  }
};

const { page } = await ensureSpaceAndPage();
const currentUrl = await page.url();
if (!/douyin\\.com/i.test(currentUrl || "")) {
  await page.goto(${JSON.stringify(DOUYIN_HOME_URL)});
  await page.waitForTimeout(1500);
}

const tryBrowserFetch = async (url, outPath) => {
  if (!url) return { ok: false, error: "无可用播放地址" };
  try {
    const res = await page.fetch(url, {
      saveAs: outPath,
      timeout: 120000,
    });
    if (!res.ok) {
      try { fs.unlinkSync(outPath); } catch {}
      return { ok: false, error: "HTTP " + res.status };
    }
    const stat = fs.existsSync(outPath) ? fs.statSync(outPath) : null;
    if (!stat || stat.size < 50000) {
      const sz = stat ? stat.size : 0;
      try { fs.unlinkSync(outPath); } catch {}
      return { ok: false, error: "文件过小（" + sz + " 字节）" };
    }
    return { ok: true, size: stat.size };
  } catch (err) {
    try { fs.unlinkSync(outPath); } catch {}
    return { ok: false, error: err?.message || String(err) };
  }
};

const resolveFreshPlayUrlInBrowser = async (awemeId) => {
  await page.cdp("Network.enable");
  await page.events().catch(() => []);
  await page.goto("https://www.douyin.com/video/" + awemeId);
  const pendingIds = new Set();
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(1000);
    const events = await page.events().catch(() => []);
    for (const ev of events || []) {
      const method = ev.method || ev.type || "";
      const p = ev.params || {};
      if (method === "Network.responseReceived" && p.requestId && DETAIL_RE.test(p.response?.url || "")) {
        pendingIds.add(p.requestId);
      }
      if (method === "Network.loadingFinished" && p.requestId && pendingIds.has(p.requestId)) {
        pendingIds.delete(p.requestId);
        try {
          const res = await page.cdp("Network.getResponseBody", { requestId: p.requestId });
          const rawBody = res.base64Encoded ? Buffer.from(res.body, "base64").toString("utf8") : res.body;
          const url = pickUrlFromDetail(rawBody);
          if (url) return url;
        } catch {}
      }
    }
    const domUrl = await page.evaluate(() => {
      const v = document.querySelector("video");
      const src = v?.currentSrc || v?.src || "";
      return /^https?:\\/\\//i.test(src) ? src : "";
    }).catch(() => "");
    if (domUrl) return domUrl.replace("/playwm/", "/play/");
  }
  return "";
};

for (const item of ITEMS) {
  let result = await tryBrowserFetch(item.playUrl, item.outPath);
  if (!result.ok) {
    emitEvent({
      type: "log",
      message: "直链不可用，正在通过浏览器打开详情页获取新地址：" + item.awemeId + "（" + result.error + "）",
    });
    const freshUrl = await resolveFreshPlayUrlInBrowser(item.awemeId);
    if (!freshUrl) {
      emitEvent({
        type: "failed",
        awemeId: item.awemeId,
        error: "未在浏览器页面提取到视频播放地址（原错误：" + result.error + "）",
      });
      continue;
    }
    result = await tryBrowserFetch(freshUrl, item.outPath);
  }
  if (result.ok) {
    emitEvent({
      type: "downloaded",
      awemeId: item.awemeId,
      outPath: item.outPath,
      size: result.size,
    });
  } else {
    emitEvent({
      type: "failed",
      awemeId: item.awemeId,
      error: "浏览器下载失败：" + result.error,
    });
  }
}

emitResult({ done: true });
`,
  })

  for (const item of pendingItems) {
    if (existsSync(item.outPath) && statSync(item.outPath).size < 50_000) {
      try {
        unlinkSync(item.outPath)
      } catch {
        // 清理失败不影响主结果
      }
    }
  }

  return { ok, fail }
}
