import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { requireAdbBin } from "@server/android/shared"
import { PublicOperationError } from "@server/common/public-error"
import type {
  AndroidQqActionBody,
  AndroidQqChatsResponse,
  AndroidQqGroupsResponse,
  AndroidQqMessagesResponse,
  AndroidQqOpenBody,
  AndroidQqSendBody,
  AndroidQqStatusResponse,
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

const deriveAgentUrl = (serial: string): string | null => {
  const match = serial.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/)
  return match ? `http://${match[1]}:51510` : null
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

const setAgentClipboard = async (
  serial: string,
  text: string
): Promise<void> => {
  const agentUrl = deriveAgentUrl(serial)
  if (!agentUrl) {
    throw new PublicOperationError(
      409,
      `设备 ${serial} 不是局域网 IP ADB 连接，无法定位 hostdeck-agent 剪贴板接口`
    )
  }
  let response: Response
  try {
    response = await fetch(`${agentUrl}/api/android/agent/clipboard`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5_000),
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(
      409,
      `无法连接手机剪贴板接口（${agentUrl}）：${detail}`
    )
  }
  if (!response.ok) {
    throw new PublicOperationError(
      409,
      `写入手机剪贴板失败（HTTP ${response.status}）`
    )
  }
}

const pasteText = async (serial: string, text: string): Promise<void> => {
  await setAgentClipboard(serial, text)
  await adbShell(serial, "input keyevent 279")
}

const bringQqHome = async (serial: string): Promise<UiNode[]> => {
  await adbShell(serial, `am start -f 0x04000000 -n ${QQ_COMPONENT} >/dev/null`)
  await delay(800)
  return dumpNodes(serial)
}

const tap = async (serial: string, x: number, y: number): Promise<void> => {
  await adbShell(serial, `input tap ${Math.round(x)} ${Math.round(y)}`)
}

const buildMessagesResponse = (
  serial: string,
  nodes: UiNode[]
): AndroidQqMessagesResponse => ({
  sampledAt: Date.now(),
  serial,
  screen: detectScreen(nodes),
  chatTitle: parseChatTitle(nodes),
  canSend:
    findNodeById(nodes, "com.tencent.mobileqq:id/input") !== null &&
    findNodeById(nodes, "com.tencent.mobileqq:id/send_btn") !== null,
  messages: parseMessages(nodes),
})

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
        agentUrl: deriveAgentUrl(device.serial),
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
        agentUrl: deriveAgentUrl(device.serial),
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
    const searchBox = findNodeById(nodes, "com.tencent.mobileqq:id/y54")
    if (!searchBox?.bounds) {
      throw new PublicOperationError(409, "未找到 QQ 顶部搜索框")
    }
    await tap(device.serial, searchBox.bounds.cx, searchBox.bounds.cy)
    await delay(700)
    await pasteText(device.serial, body.query)
    await delay(1100)

    const resultNodes = await dumpNodes(device.serial)
    const target = findFirstSearchResultBounds(resultNodes)
    if (!target) {
      throw new PublicOperationError(
        404,
        `搜索「${body.query}」未找到可打开的联系人或群聊`
      )
    }
    await tap(device.serial, target.cx, target.cy)
    await delay(1100)
    const chatNodes = await dumpNodes(device.serial)
    return buildMessagesResponse(device.serial, chatNodes)
  })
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
    let nodes = await dumpNodes(device.serial)
    if (detectScreen(nodes) !== "chat") {
      throw new PublicOperationError(409, "当前不在 QQ 聊天窗口，请先打开会话")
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
      await adbShell(device.serial, `input swipe ${cx} ${cy} ${cx} ${cy} 900`)
      await delay(850)
      // 1080x1920 实测：长按菜单第 2 行第 1 个图标「引用」位于气泡上沿上方约 139px、左侧约 125px。
      const quoteX = 125
      const quoteY = Math.max(240, top - 139)
      await tap(device.serial, quoteX, quoteY)
      await delay(700)
      nodes = await dumpNodes(device.serial)
    }

    // 2) 点击输入框并聚焦。
    const input = findNodeById(nodes, "com.tencent.mobileqq:id/input")
    if (!input?.bounds) {
      throw new PublicOperationError(409, "未找到 QQ 输入框")
    }
    await tap(device.serial, input.bounds.cx, input.bounds.cy)
    await delay(450)

    // 3) 可选：在群聊粘贴 @ 与成员名，点击弹出的首个候选项（PopupWindow 顶部位置）。
    if (body.mention?.trim()) {
      await pasteText(device.serial, `@${body.mention.trim()}`)
      await delay(750)
      const afterAt = await dumpNodes(device.serial)
      const atInput = findNodeById(afterAt, "com.tencent.mobileqq:id/input")
      if (atInput?.bounds) {
        // 成员列表紧贴输入框上方，点击首个候选行。
        await tap(device.serial, 360, Math.max(280, atInput.bounds.top - 90))
        await delay(450)
      }
    }

    // 4) 通过 hostdeck-agent 剪贴板写入中文并粘贴。
    await pasteText(device.serial, body.text)
    await delay(550)

    // 5) 重新 dump 获取键盘弹起后的最新发送按钮坐标。
    const beforeSend = await dumpNodes(device.serial)
    const sendBtn = findNodeById(beforeSend, "com.tencent.mobileqq:id/send_btn")
    if (!sendBtn?.bounds) {
      throw new PublicOperationError(409, "未找到 QQ 发送按钮")
    }
    await tap(device.serial, sendBtn.bounds.cx, sendBtn.bounds.cy)
    await delay(1000)

    const afterSend = await dumpNodes(device.serial)
    return buildMessagesResponse(device.serial, afterSend)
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
