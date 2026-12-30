import { execFile } from "node:child_process"
import { promisify } from "node:util"
import {
  deriveAndroidAgentUrl,
  sendAndroidImeInput,
} from "@server/android/ime-service"
import { requireAdbBin } from "@server/android/shared"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { pushNotification } from "@server/notifications/service"
import { recognizeImageBuffer } from "@server/ocr/service"
import type {
  AndroidQqActionBody,
  AndroidQqChatsResponse,
  AndroidQqGroupsResponse,
  AndroidQqMessagesResponse,
  AndroidQqOcrResponse,
  AndroidQqOpenBody,
  AndroidQqSendBody,
  AndroidQqStatusResponse,
  OcrRecognizeResponse,
} from "@shared/api-contract"
import {
  detectScreen,
  findFirstSearchResultBounds,
  findNodeById,
  findNodeByText,
  parseChatTitle,
  parseGroups,
  parseMessages,
  parseRecentChats,
  parseUiNodes,
  type UiNode,
} from "./parser"
import {
  doesChatTitleMatch,
  extractHeaderTitle,
  findButtonByOcr,
  findHomeRecentChatByOcr,
  findSearchResultByOcr,
  isChatScreenByOcr,
} from "./vision"

const QQ_PACKAGE = "com.tencent.mobileqq"

const execFileAsync = promisify(execFile)
const ADB_TIMEOUT_MS = 15_000
const DEFAULT_DEVICE_SERIAL = "192.168.1.89:5555"
const QQ_COMPONENT = "com.tencent.mobileqq/.activity.SplashActivity"

/** 按设备串行锁，避免网页连点时 ADB 指令互相抢屏幕。 */
const deviceLocks = new Map<string, Promise<unknown>>()

const runExclusive = async <T>(
  serial: string,
  fn: () => Promise<T>
): Promise<T> => {
  const prev = deviceLocks.get(serial) ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((resolve) => {
    release = resolve
  })
  deviceLocks.set(
    serial,
    prev.then(() => next)
  )
  await prev
  try {
    return await fn()
  } finally {
    lastScreenshots.delete(serial)
    release()
  }
}

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

type ConnectedDevice = {
  serial: string
  model: string | null
}

const listOnlineDevices = async (): Promise<ConnectedDevice[]> => {
  try {
    const { stdout } = await execFileAsync(requireAdbBin(), ["devices", "-l"], {
      timeout: 8_000,
    })
    const devices: ConnectedDevice[] = []
    for (const line of stdout.split("\n").slice(1)) {
      const trimmed = line.trim()
      if (!trimmed) continue
      const parts = trimmed.split(/\s+/)
      if (parts[1] !== "device") continue
      const modelMatch = trimmed.match(/model:([^\s]+)/)
      devices.push({
        serial: parts[0],
        model: modelMatch ? modelMatch[1] : null,
      })
    }
    return devices
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(409, `无法执行 adb devices：${detail}`)
  }
}

const resolveDevice = async (
  requested?: string
): Promise<{ device: ConnectedDevice; devices: ConnectedDevice[] }> => {
  const devices = await listOnlineDevices()
  const target = requested?.trim()
  if (target) {
    // 既支持完整 serial（如 192.168.1.85:5555 / f1efc08f），也支持传入主机 IP 自动匹配 :端口。
    const found =
      devices.find((d) => d.serial === target) ??
      devices.find((d) => d.serial.startsWith(`${target}:`))
    if (!found) {
      throw new PublicOperationError(
        409,
        `目标手机 ${target} 未在 Mac 的 ADB 在线列表中（请检查无线/USB 调试）`
      )
    }
    return { device: found, devices }
  }
  const preferred =
    devices.find((d) => d.serial === DEFAULT_DEVICE_SERIAL) ??
    devices.find((d) => d.model?.toUpperCase().includes("MI_6")) ??
    devices[0]
  if (!preferred) {
    throw new PublicOperationError(409, "未检测到在线的 ADB 设备")
  }
  return { device: preferred, devices }
}

const adbShell = async (serial: string, cmd: string): Promise<string> => {
  try {
    const { stdout } = await execFileAsync(
      requireAdbBin(),
      ["-s", serial, "shell", cmd],
      {
        timeout: ADB_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
      }
    )
    return stdout
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(409, `ADB 执行失败：${detail}`)
  }
}

const dumpNodes = async (serial: string): Promise<UiNode[]> => {
  const xml = await adbShell(
    serial,
    "uiautomator dump /sdcard/hostdeck_qq.xml >/dev/null && cat /sdcard/hostdeck_qq.xml"
  )
  return parseUiNodes(xml)
}

const getScreenSize = async (
  serial: string
): Promise<{ width: number; height: number }> => {
  const out = await adbShell(serial, "wm size")
  const match = out.match(/(\d+)x(\d+)/)
  if (!match) return { width: 1080, height: 1920 }
  return { width: Number(match[1]), height: Number(match[2]) }
}

const imeInput = async (
  serial: string,
  payload: {
    text?: string
    clearFirst?: boolean
    editorAction?: "default" | "search" | "send"
  }
): Promise<void> => {
  await sendAndroidImeInput({
    serial,
    clearFirst: payload.clearFirst ?? false,
    deleteCount: 0,
    metaState: 0,
    autoSwitch: true,
    // 连续发送 QQ 消息时保持远程输入法激活，避免反复切换与弹出软键盘拖慢速度。
    restoreAfter: false,
    ...(payload.text !== undefined ? { text: payload.text } : {}),
    ...(payload.editorAction ? { editorAction: payload.editorAction } : {}),
  })
}

const bringQqHome = async (serial: string): Promise<UiNode[]> => {
  await adbShell(serial, `am start -f 0x04000000 -n ${QQ_COMPONENT} >/dev/null`)
  await delay(800)
  return dumpNodes(serial)
}

const tap = async (serial: string, x: number, y: number): Promise<void> => {
  await adbShell(serial, `input tap ${Math.round(x)} ${Math.round(y)}`)
}

/** 缓存每个设备最近一次截屏 PNG，异常停下时直接复用上传 LogDuck，避免重复截屏。 */
const lastScreenshots = new Map<string, Buffer>()

const notifyAndroidQqError = (
  serial: string,
  title: string,
  message: string,
  detail?: string,
  meta?: {
    event: string
    ocr?: OcrRecognizeResponse | null
    screenshot?: Buffer | null
    extra?: Record<string, unknown>
  }
): void => {
  try {
    pushNotification({
      level: "error",
      source: "android-qq",
      title,
      message: `[${serial}] ${message}`,
      detail: detail ?? null,
    })
  } catch {
    // 通知写入失败不应遮蔽原始操作错误
  }
  const event = meta?.event ?? "android_qq_error"
  const png = meta?.screenshot ?? lastScreenshots.get(serial) ?? null
  const ocr = meta?.ocr ?? null
  const images = png
    ? [
        {
          buffer: png,
          filename: `${event}-${serial.replaceAll(/[^a-zA-Z0-9._-]/g, "_")}.png`,
          mimeType: "image/png",
        },
      ]
    : []
  logduck.emitWithImages("error", event, images, {
    tag: "android-qq",
    durationMs: ocr?.durationMs,
    extra: {
      serial,
      title,
      detail: message,
      ...(ocr
        ? {
            ocr_engine: ocr.engine,
            ocr_width: ocr.width,
            ocr_height: ocr.height,
            ocr_item_count: ocr.items.length,
            ocr_sample: ocr.items
              .slice(0, 20)
              .map((item) => item.text.trim())
              .filter(Boolean)
              .join(" / "),
          }
        : {}),
      ...(meta?.extra ?? {}),
    },
  })
}

const tryDumpNodes = async (serial: string): Promise<UiNode[]> => {
  try {
    return await dumpNodes(serial)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 Android QQ 节点树失败（${serial}）：${detail}`, {
      tag: "android-qq",
    })
    return []
  }
}

const tryReadScreenOcr = async (
  serial: string
): Promise<OcrRecognizeResponse | null> => {
  try {
    const png = await captureAndroidQqScreen(serial)
    lastScreenshots.set(serial, png)
    return await recognizeImageBuffer(png)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`Android QQ 屏幕 OCR 失败（${serial}）：${detail}`, {
      tag: "android-qq",
    })
    return null
  }
}

const buildMessagesResponse = (
  serial: string,
  nodes: UiNode[],
  ocr?: OcrRecognizeResponse | null
): AndroidQqMessagesResponse => {
  const uiTitle = parseChatTitle(nodes)
  const ocrTitle = ocr
    ? extractHeaderTitle(ocr.items, ocr.width, ocr.height)
    : null
  const uiScreen = detectScreen(nodes)
  const isOcrChat = ocr
    ? isChatScreenByOcr(ocr.items, ocr.width, ocr.height)
    : false
  const screen = uiScreen === "chat" || isOcrChat ? "chat" : uiScreen
  const hasUiSend =
    findNodeById(nodes, "com.tencent.mobileqq:id/input") !== null &&
    findNodeById(nodes, "com.tencent.mobileqq:id/send_btn") !== null
  return {
    sampledAt: Date.now(),
    serial,
    screen,
    chatTitle: uiTitle ?? ocrTitle,
    canSend: hasUiSend || isOcrChat,
    messages: parseMessages(nodes),
  }
}

const readCurrentChatHeader = (
  nodes: UiNode[],
  ocr: OcrRecognizeResponse | null
): {
  isChat: boolean
  uiTitle: string | null
  ocrTitle: string | null
  title: string | null
} => {
  const uiTitle = parseChatTitle(nodes)
  const ocrTitle = ocr
    ? extractHeaderTitle(ocr.items, ocr.width, ocr.height)
    : null
  const uiIsChat = detectScreen(nodes) === "chat"
  const ocrIsChat = ocr
    ? isChatScreenByOcr(ocr.items, ocr.width, ocr.height)
    : false
  return {
    isChat: uiIsChat || ocrIsChat,
    uiTitle,
    ocrTitle,
    title: uiTitle ?? ocrTitle,
  }
}

const formatOcrSummary = (ocr: OcrRecognizeResponse | null): string => {
  if (!ocr) return "OCR 不可用"
  const topLines = ocr.items
    .slice(0, 12)
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join(" / ")
  return `${ocr.engine} (${ocr.durationMs}ms)：${topLines || "未识别到文字"}`
}

const wakeScreenIfNeeded = async (serial: string): Promise<void> => {
  await adbShell(
    serial,
    "input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true; wm dismiss-keyguard >/dev/null 2>&1 || true"
  )
}

const openGroupBySchemeUnlocked = async (
  serial: string,
  groupCode: string
): Promise<{ nodes: UiNode[]; ocr: OcrRecognizeResponse | null }> => {
  await wakeScreenIfNeeded(serial)
  const directUri = `mqqwpa://im/chat?chat_type=group&uin=${encodeURIComponent(groupCode)}`
  await adbShell(
    serial,
    `am start -a android.intent.action.VIEW -p ${QQ_PACKAGE} -d "${directUri}" >/dev/null 2>&1 || true`
  )
  await delay(1600)
  let nodes = await tryDumpNodes(serial)
  let ocr = await tryReadScreenOcr(serial)
  if (readCurrentChatHeader(nodes, ocr).isChat) {
    return { nodes, ocr }
  }

  // 退回群资料卡 intent，再用 UI 节点或 OCR 找「发消息 / 进入群聊」。
  const cardUri = `mqqapi://card/show_pslcard?src_type=internal&version=1&card_type=group&uin=${encodeURIComponent(groupCode)}`
  await adbShell(
    serial,
    `am start -a android.intent.action.VIEW -p ${QQ_PACKAGE} -d "${cardUri}" >/dev/null 2>&1 || true`
  )
  await delay(1600)
  nodes = await tryDumpNodes(serial)
  ocr = await tryReadScreenOcr(serial)
  const enterLabels = ["发消息", "进入群聊", "发起聊天"] as const
  const uiEnter = enterLabels
    .map((label) => findNodeByText(nodes, label))
    .find((node) => node?.bounds)
  if (uiEnter?.bounds) {
    await tap(serial, uiEnter.bounds.cx, uiEnter.bounds.cy)
    await delay(1400)
    return {
      nodes: await tryDumpNodes(serial),
      ocr: await tryReadScreenOcr(serial),
    }
  }
  if (ocr) {
    const ocrEnter = findButtonByOcr(
      ocr.items,
      ocr.width,
      ocr.height,
      enterLabels
    )
    if (ocrEnter) {
      await tap(serial, ocrEnter.bounds.cx, ocrEnter.bounds.cy)
      await delay(1400)
      return {
        nodes: await tryDumpNodes(serial),
        ocr: await tryReadScreenOcr(serial),
      }
    }
  }
  return { nodes, ocr }
}

const openChatBySearchUnlocked = async (
  serial: string,
  query: string
): Promise<{ nodes: UiNode[]; ocr: OcrRecognizeResponse | null }> => {
  await wakeScreenIfNeeded(serial)
  let nodes = await tryDumpNodes(serial)
  if (detectScreen(nodes) !== "home_messages") {
    nodes = await bringQqHome(serial)
    const msgTab = findNodeByText(nodes, "消息", "com.tencent.mobileqq:id/kbi")
    if (msgTab?.bounds) {
      await tap(serial, msgTab.bounds.cx, msgTab.bounds.cy)
      await delay(700)
      nodes = await tryDumpNodes(serial)
    } else {
      const homeOcr = await tryReadScreenOcr(serial)
      const ocrMsgTab = homeOcr
        ? findButtonByOcr(
            homeOcr.items,
            homeOcr.width,
            homeOcr.height,
            ["消息"],
            {
              left: 0,
              top: 0.85,
              right: 0.35,
              bottom: 1,
            }
          )
        : null
      if (ocrMsgTab) {
        await tap(serial, ocrMsgTab.bounds.cx, ocrMsgTab.bounds.cy)
        await delay(700)
        nodes = await tryDumpNodes(serial)
      }
    }
  }

  const homeOcr = await tryReadScreenOcr(serial)
  // 若目标会话就在当前「消息」首页列表里，直接点击即可，避免切进搜索页。
  const recentHit = homeOcr
    ? findHomeRecentChatByOcr(
        homeOcr.items,
        homeOcr.width,
        homeOcr.height,
        query
      )
    : null
  if (recentHit) {
    await tap(serial, recentHit.bounds.cx, recentHit.bounds.cy)
    await delay(1100)
    return {
      nodes: await tryDumpNodes(serial),
      ocr: await tryReadScreenOcr(serial),
    }
  }

  const searchBox = findNodeById(nodes, "com.tencent.mobileqq:id/y54")
  if (searchBox?.bounds) {
    await tap(serial, searchBox.bounds.cx, searchBox.bounds.cy)
  } else {
    const ocrSearch = homeOcr
      ? findButtonByOcr(
          homeOcr.items,
          homeOcr.width,
          homeOcr.height,
          ["搜索"],
          {
            left: 0,
            top: 0.08,
            right: 1,
            bottom: 0.24,
          }
        )
      : null
    if (!ocrSearch) {
      const msg = "未找到 QQ 顶部搜索框（UI 节点与 OCR 均未识别到）"
      notifyAndroidQqError(
        serial,
        "真机 QQ 未找到搜索框",
        msg,
        formatOcrSummary(homeOcr),
        { event: "android_qq_search_box_miss", ocr: homeOcr, extra: { query } }
      )
      throw new PublicOperationError(409, msg)
    }
    await tap(serial, ocrSearch.bounds.cx, ocrSearch.bounds.cy)
  }
  await delay(750)

  // 若搜索框内有上次残留文本，优先点清空按钮避免重复拼接。
  const searchOpenNodes = await tryDumpNodes(serial)
  const clearBtn = findNodeById(
    searchOpenNodes,
    "com.tencent.mobileqq:id/ib_clear_text"
  )
  if (clearBtn?.bounds) {
    await tap(serial, clearBtn.bounds.cx, clearBtn.bounds.cy)
    await delay(300)
  }

  await imeInput(serial, {
    text: query,
    clearFirst: true,
    editorAction: "search",
  })
  await delay(900)

  const resultNodes = await tryDumpNodes(serial)
  const resultOcr = await tryReadScreenOcr(serial)
  const ocrMatch = resultOcr
    ? findSearchResultByOcr(
        resultOcr.items,
        resultOcr.width,
        resultOcr.height,
        query
      )
    : null
  const uiTarget = findFirstSearchResultBounds(resultNodes)

  if (ocrMatch) {
    await tap(serial, ocrMatch.item.bounds.cx, ocrMatch.item.bounds.cy)
  } else if (uiTarget) {
    await tap(serial, uiTarget.cx, uiTarget.cy)
  } else {
    const msg = `搜索「${query}」未找到可打开的联系人或群聊`
    notifyAndroidQqError(
      serial,
      "真机 QQ 未找到目标会话",
      msg,
      formatOcrSummary(resultOcr),
      {
        event: "android_qq_search_result_miss",
        ocr: resultOcr,
        extra: { query },
      }
    )
    throw new PublicOperationError(404, msg)
  }
  await delay(1200)

  let finalNodes = await tryDumpNodes(serial)
  let finalOcr = await tryReadScreenOcr(serial)
  // 若点搜索结果进入了资料卡页（而非直进聊天页），自动再点「发消息 / 进入群聊」。
  if (!readCurrentChatHeader(finalNodes, finalOcr).isChat) {
    const enterLabels = ["发消息", "进入群聊", "发起聊天"] as const
    const uiEnter = enterLabels
      .map((label) => findNodeByText(finalNodes, label))
      .find((node) => node?.bounds)
    const ocrEnter = finalOcr
      ? findButtonByOcr(
          finalOcr.items,
          finalOcr.width,
          finalOcr.height,
          enterLabels
        )
      : null
    if (uiEnter?.bounds) {
      await tap(serial, uiEnter.bounds.cx, uiEnter.bounds.cy)
      await delay(1200)
      finalNodes = await tryDumpNodes(serial)
      finalOcr = await tryReadScreenOcr(serial)
    } else if (ocrEnter) {
      await tap(serial, ocrEnter.bounds.cx, ocrEnter.bounds.cy)
      await delay(1200)
      finalNodes = await tryDumpNodes(serial)
      finalOcr = await tryReadScreenOcr(serial)
    }
  }
  return {
    nodes: finalNodes,
    ocr: finalOcr,
  }
}

const openAndroidQqChatUnlocked = async (
  serial: string,
  body: AndroidQqOpenBody
): Promise<AndroidQqMessagesResponse> => {
  const groupCode = body.groupCode?.trim()
  const verifyTitle = body.verifyTitle !== false
  let outcome: { nodes: UiNode[]; ocr: OcrRecognizeResponse | null }

  if (groupCode && /^\d{5,15}$/.test(groupCode)) {
    outcome = await openGroupBySchemeUnlocked(serial, groupCode)
    if (!readCurrentChatHeader(outcome.nodes, outcome.ocr).isChat) {
      // Scheme 未能直接进入聊天窗时，再走搜索 + OCR 匹配。
      outcome = await openChatBySearchUnlocked(serial, body.query)
    }
  } else {
    outcome = await openChatBySearchUnlocked(serial, body.query)
  }

  const header = readCurrentChatHeader(outcome.nodes, outcome.ocr)
  if (!header.isChat) {
    const msg = `尝试打开「${body.query}」后未能进入 QQ 聊天窗口，已停下`
    notifyAndroidQqError(
      serial,
      "真机 QQ 进入会话失败",
      msg,
      formatOcrSummary(outcome.ocr),
      {
        event: "android_qq_enter_chat_failed",
        ocr: outcome.ocr,
        extra: { query: body.query, groupCode: groupCode || null },
      }
    )
    throw new PublicOperationError(409, msg)
  }

  if (
    verifyTitle &&
    body.query.trim() &&
    !/^\d{5,15}$/.test(body.query.trim())
  ) {
    const titleMatched =
      doesChatTitleMatch(header.ocrTitle, body.query).matched ||
      doesChatTitleMatch(header.uiTitle, body.query).matched
    if (!titleMatched) {
      const msg = `进入会话后顶部标题校验不匹配（期望「${body.query}」，实际「${header.title ?? "未识别"}」），已停下`
      notifyAndroidQqError(
        serial,
        "真机 QQ 会话标题不匹配",
        msg,
        formatOcrSummary(outcome.ocr),
        {
          event: "android_qq_title_mismatch",
          ocr: outcome.ocr,
          extra: {
            expected: body.query,
            actual: header.title,
            ocrTitle: header.ocrTitle,
            uiTitle: header.uiTitle,
          },
        }
      )
      throw new PublicOperationError(409, msg)
    }
  }

  return buildMessagesResponse(serial, outcome.nodes, outcome.ocr)
}

export const readAndroidQqStatus = async (
  requestedSerial?: string
): Promise<AndroidQqStatusResponse> => {
  let device: ConnectedDevice
  let devices: ConnectedDevice[] = []
  try {
    const resolved = await resolveDevice(requestedSerial)
    device = resolved.device
    devices = resolved.devices
  } catch (error) {
    try {
      devices = await listOnlineDevices()
    } catch {
      devices = []
    }
    return {
      sampledAt: Date.now(),
      connected: false,
      serial: requestedSerial ?? null,
      model: null,
      agentUrl: null,
      devices,
      screen: "other",
      chatTitle: null,
      canSend: false,
      width: 1080,
      height: 1920,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  return runExclusive(device.serial, async () => {
    try {
      const [size, nodes] = await Promise.all([
        getScreenSize(device.serial),
        dumpNodes(device.serial),
      ])
      return {
        sampledAt: Date.now(),
        connected: true,
        serial: device.serial,
        model: device.model,
        agentUrl: deriveAndroidAgentUrl(device.serial),
        devices,
        screen: detectScreen(nodes),
        chatTitle: parseChatTitle(nodes),
        canSend:
          findNodeById(nodes, "com.tencent.mobileqq:id/send_btn") !== null,
        width: size.width,
        height: size.height,
        error: null,
      }
    } catch (error) {
      return {
        sampledAt: Date.now(),
        connected: true,
        serial: device.serial,
        model: device.model,
        agentUrl: deriveAndroidAgentUrl(device.serial),
        devices,
        screen: "other",
        chatTitle: null,
        canSend: false,
        width: 1080,
        height: 1920,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  })
}

export const listAndroidQqChats = async (
  requestedSerial?: string
): Promise<AndroidQqChatsResponse> => {
  const { device } = await resolveDevice(requestedSerial)
  return runExclusive(device.serial, async () => {
    let nodes = await dumpNodes(device.serial)
    if (detectScreen(nodes) !== "home_messages") {
      nodes = await bringQqHome(device.serial)
      const msgTab = findNodeByText(
        nodes,
        "消息",
        "com.tencent.mobileqq:id/kbi"
      )
      if (msgTab?.bounds) {
        await tap(device.serial, msgTab.bounds.cx, msgTab.bounds.cy)
        await delay(700)
        nodes = await dumpNodes(device.serial)
      }
    }
    return {
      sampledAt: Date.now(),
      serial: device.serial,
      chats: parseRecentChats(nodes),
    }
  })
}

export const listAndroidQqGroups = async (
  requestedSerial?: string,
  scrolls = 2
): Promise<AndroidQqGroupsResponse> => {
  const { device } = await resolveDevice(requestedSerial)
  return runExclusive(device.serial, async () => {
    let nodes = await dumpNodes(device.serial)
    if (detectScreen(nodes) !== "home_contacts") {
      nodes = await bringQqHome(device.serial)
      const contactsTab = findNodeByText(
        nodes,
        "联系人",
        "com.tencent.mobileqq:id/kbi"
      )
      if (!contactsTab?.bounds) {
        throw new PublicOperationError(409, "未找到 QQ 底部「联系人」标签")
      }
      await tap(device.serial, contactsTab.bounds.cx, contactsTab.bounds.cy)
      await delay(800)
      nodes = await dumpNodes(device.serial)
    }
    const groupsTab = findNodeByText(nodes, "群聊")
    if (!groupsTab?.bounds) {
      throw new PublicOperationError(409, "未找到联系人页的「群聊」标签")
    }
    await tap(device.serial, groupsTab.bounds.cx, groupsTab.bounds.cy)
    await delay(800)

    const seen = new Set<string>()
    const groups: string[] = []
    for (let i = 0; i < scrolls; i++) {
      const currentNodes = await dumpNodes(device.serial)
      for (const name of parseGroups(currentNodes)) {
        if (!seen.has(name)) {
          seen.add(name)
          groups.push(name)
        }
      }
      if (i < scrolls - 1) {
        await adbShell(device.serial, "input swipe 540 1550 540 600 400")
        await delay(700)
      }
    }

    return {
      sampledAt: Date.now(),
      serial: device.serial,
      groups,
      scrolls,
    }
  })
}

export const openAndroidQqChat = async (
  body: AndroidQqOpenBody
): Promise<AndroidQqMessagesResponse> => {
  const { device } = await resolveDevice(body.serial)
  return runExclusive(device.serial, () =>
    openAndroidQqChatUnlocked(device.serial, body)
  )
}

export const readAndroidQqMessages = async (
  requestedSerial?: string,
  scrollUp = false
): Promise<AndroidQqMessagesResponse> => {
  const { device } = await resolveDevice(requestedSerial)
  return runExclusive(device.serial, async () => {
    if (scrollUp) {
      await adbShell(device.serial, "input swipe 540 500 540 1450 380")
      await delay(700)
    }
    const nodes = await dumpNodes(device.serial)
    return buildMessagesResponse(device.serial, nodes)
  })
}

export const sendAndroidQqMessage = async (
  body: AndroidQqSendBody
): Promise<AndroidQqMessagesResponse> => {
  const { device } = await resolveDevice(body.serial)
  return runExclusive(device.serial, async () => {
    const serial = device.serial
    const targetName = body.targetName?.trim() || ""
    const targetGroupCode = body.targetGroupCode?.trim() || ""
    const autoSwitch = body.autoSwitch !== false

    let nodes = await tryDumpNodes(serial)
    let ocr: OcrRecognizeResponse | null = null
    let header = readCurrentChatHeader(nodes, null)
    const needTargetCheck = Boolean(targetName || targetGroupCode)
    const uiTitleMatches =
      !targetName || doesChatTitleMatch(header.uiTitle, targetName).matched
    // UI 树已能确认位于目标聊天窗口时跳过全屏截屏与 OCR，显著降低发消息延迟。
    if (!header.isChat || (needTargetCheck && !uiTitleMatches)) {
      ocr = await tryReadScreenOcr(serial)
      header = readCurrentChatHeader(nodes, ocr)
    }
    if (needTargetCheck) {
      const titleMatches =
        !targetName ||
        doesChatTitleMatch(header.ocrTitle, targetName).matched ||
        doesChatTitleMatch(header.uiTitle, targetName).matched
      if (!header.isChat || !titleMatches) {
        if (!autoSwitch) {
          const msg = `当前会话为「${header.title ?? "未知"}」，与目标「${targetName || targetGroupCode}」不符，已停下未发送`
          notifyAndroidQqError(
            serial,
            "真机 QQ 发前校验未通过",
            msg,
            formatOcrSummary(ocr),
            {
              event: "android_qq_send_target_mismatch",
              ocr,
              extra: {
                expected: targetName || targetGroupCode,
                actual: header.title,
                autoSwitch: false,
              },
            }
          )
          throw new PublicOperationError(409, msg)
        }
        await openAndroidQqChatUnlocked(serial, {
          serial,
          query: targetName || targetGroupCode,
          groupCode: targetGroupCode || undefined,
          verifyTitle: Boolean(targetName),
        })
        nodes = await tryDumpNodes(serial)
        ocr = await tryReadScreenOcr(serial)
        header = readCurrentChatHeader(nodes, ocr)
      }
      if (!header.isChat) {
        const msg = `自动切换后仍未进入 QQ 聊天窗口，已停下未发送`
        notifyAndroidQqError(
          serial,
          "真机 QQ 发前校验未通过",
          msg,
          formatOcrSummary(ocr),
          {
            event: "android_qq_send_not_in_chat",
            ocr,
            extra: { expected: targetName || targetGroupCode },
          }
        )
        throw new PublicOperationError(409, msg)
      }
      if (targetName) {
        const verified =
          doesChatTitleMatch(header.ocrTitle, targetName).matched ||
          doesChatTitleMatch(header.uiTitle, targetName).matched
        if (!verified) {
          const msg = `发前校验失败：期望群聊/联系人「${targetName}」，实际识别为「${header.title ?? "未识别"}」，已停下未发送`
          notifyAndroidQqError(
            serial,
            "真机 QQ 标题不匹配已中止",
            msg,
            formatOcrSummary(ocr),
            {
              event: "android_qq_send_title_mismatch",
              ocr,
              extra: {
                expected: targetName,
                actual: header.title,
                ocrTitle: header.ocrTitle,
                uiTitle: header.uiTitle,
              },
            }
          )
          throw new PublicOperationError(409, msg)
        }
      }
    } else if (!header.isChat) {
      const msg = "当前不在 QQ 聊天窗口，请先打开会话（或传入目标群号/群名）"
      notifyAndroidQqError(
        serial,
        "真机 QQ 不在聊天窗口",
        msg,
        formatOcrSummary(ocr),
        { event: "android_qq_not_in_chat", ocr }
      )
      throw new PublicOperationError(409, msg)
    }

    // 1) 可选：长按并引用某条可见消息（QQ 长按菜单为独立 PopupWindow，按实测偏移点「引用」）。
    if (body.quoteIndex !== undefined) {
      const messages = parseMessages(nodes)
      const target = messages.find((m) => m.index === body.quoteIndex)
      if (!target) {
        throw new PublicOperationError(
          409,
          `未找到 index=${body.quoteIndex} 的可见消息`
        )
      }
      const { cx, cy, top } = target.bounds
      await adbShell(serial, `input swipe ${cx} ${cy} ${cx} ${cy} 900`)
      await delay(850)
      const quoteX = 125
      const quoteY = Math.max(240, top - 139)
      await tap(serial, quoteX, quoteY)
      await delay(700)
      nodes = await tryDumpNodes(serial)
    }

    // 2) 点击输入框并聚焦（优先 resource-id，找不到时用 OCR「发送」左侧输入区）。
    const input = findNodeById(nodes, "com.tencent.mobileqq:id/input")
    if (input?.bounds) {
      await tap(serial, input.bounds.cx, input.bounds.cy)
    } else {
      const inputOcr = ocr ?? (await tryReadScreenOcr(serial))
      const ocrSendBtn = inputOcr
        ? findButtonByOcr(
            inputOcr.items,
            inputOcr.width,
            inputOcr.height,
            ["发送"],
            { left: 0.65, top: 0.42, right: 1, bottom: 1 }
          )
        : null
      if (ocrSendBtn && inputOcr) {
        await tap(
          serial,
          Math.round(inputOcr.width * 0.42),
          ocrSendBtn.bounds.cy
        )
      } else {
        const msg = "未找到 QQ 输入框，已停下未发送"
        notifyAndroidQqError(
          serial,
          "真机 QQ 未找到输入框",
          msg,
          formatOcrSummary(inputOcr),
          {
            event: "android_qq_input_miss",
            ocr: inputOcr,
            extra: { targetName: targetName || null },
          }
        )
        throw new PublicOperationError(409, msg)
      }
    }
    await delay(150)

    // 3) 可选：在群聊通过远程输入法输入 @ 与成员名，点击弹出的首个候选项（PopupWindow 顶部位置）。
    if (body.mention?.trim()) {
      await imeInput(serial, { text: `@${body.mention.trim()}` })
      await delay(500)
      const afterAt = await tryDumpNodes(serial)
      const atInput = findNodeById(afterAt, "com.tencent.mobileqq:id/input")
      if (atInput?.bounds) {
        await tap(serial, 360, Math.max(280, atInput.bounds.top - 90))
        await delay(250)
      }
    }

    // 4) 通过 HostDeck 远程输入法直传文本（支持中文/Emoji，不污染剪贴板，不弹半屏键盘）。
    await imeInput(serial, { text: body.text })
    await delay(120)

    // 5) 重新 dump 获取键盘弹起后的最新发送按钮坐标；找不到则用 OCR 定位「发送」。
    const beforeSend = await tryDumpNodes(serial)
    const sendBtn = findNodeById(beforeSend, "com.tencent.mobileqq:id/send_btn")
    if (sendBtn?.bounds) {
      await tap(serial, sendBtn.bounds.cx, sendBtn.bounds.cy)
    } else {
      const sendOcr = await tryReadScreenOcr(serial)
      const ocrSend = sendOcr
        ? findButtonByOcr(
            sendOcr.items,
            sendOcr.width,
            sendOcr.height,
            ["发送"],
            {
              left: 0.65,
              top: 0.42,
              right: 1,
              bottom: 1,
            }
          )
        : null
      if (!ocrSend) {
        const msg = "未找到 QQ 发送按钮（UI 节点与 OCR 均未识别到），已停下"
        notifyAndroidQqError(
          serial,
          "真机 QQ 未找到发送按钮",
          msg,
          formatOcrSummary(sendOcr),
          {
            event: "android_qq_send_btn_miss",
            ocr: sendOcr,
            extra: { targetName: targetName || null },
          }
        )
        throw new PublicOperationError(409, msg)
      }
      await tap(serial, ocrSend.bounds.cx, ocrSend.bounds.cy)
    }
    await delay(350)

    const afterSend = await tryDumpNodes(serial)
    const afterOcr =
      afterSend.length === 0 ? await tryReadScreenOcr(serial) : null
    return buildMessagesResponse(serial, afterSend, afterOcr)
  })
}

export const runAndroidQqAction = async (
  body: AndroidQqActionBody
): Promise<AndroidQqStatusResponse> => {
  const { device } = await resolveDevice(body.serial)
  await runExclusive(device.serial, async () => {
    switch (body.action) {
      case "back":
        await adbShell(device.serial, "input keyevent 4")
        await delay(500)
        break
      case "home":
        await bringQqHome(device.serial)
        break
      case "contacts": {
        const nodes = await bringQqHome(device.serial)
        const tab = findNodeByText(
          nodes,
          "联系人",
          "com.tencent.mobileqq:id/kbi"
        )
        if (tab?.bounds) {
          await tap(device.serial, tab.bounds.cx, tab.bounds.cy)
          await delay(700)
        }
        break
      }
      case "scroll_up":
        await adbShell(device.serial, "input swipe 540 500 540 1450 380")
        await delay(600)
        break
      case "scroll_down":
        await adbShell(device.serial, "input swipe 540 1450 540 500 380")
        await delay(600)
        break
      case "tap":
        if (body.x === undefined || body.y === undefined) {
          throw new PublicOperationError(409, "tap 动作必须提供 x 与 y 坐标")
        }
        await tap(device.serial, body.x, body.y)
        await delay(650)
        break
    }
  })
  return readAndroidQqStatus(device.serial)
}

export const inspectAndroidQqOcr = async (
  requestedSerial?: string
): Promise<AndroidQqOcrResponse> => {
  const { device } = await resolveDevice(requestedSerial)
  return runExclusive(device.serial, async () => {
    const png = await captureAndroidQqScreen(device.serial)
    const ocr = await recognizeImageBuffer(png)
    return {
      sampledAt: Date.now(),
      serial: device.serial,
      engine: ocr.engine,
      durationMs: ocr.durationMs,
      width: ocr.width,
      height: ocr.height,
      detectedChatTitle: extractHeaderTitle(ocr.items, ocr.width, ocr.height),
      isChatScreen: isChatScreenByOcr(ocr.items, ocr.width, ocr.height),
      items: ocr.items,
    }
  })
}

export const captureAndroidQqScreen = async (
  requestedSerial?: string
): Promise<Buffer> => {
  const { device } = await resolveDevice(requestedSerial)
  try {
    const { stdout } = await execFileAsync(
      requireAdbBin(),
      ["-s", device.serial, "exec-out", "screencap", "-p"],
      {
        encoding: "buffer",
        timeout: ADB_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      }
    )
    return stdout
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(409, `抓取手机屏幕失败：${detail}`)
  }
}
