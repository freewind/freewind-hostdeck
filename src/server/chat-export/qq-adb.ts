import { execFile } from "node:child_process"
import {
  findAdbBin,
  parseAdbDevicesOutput,
  requireAdbBin,
} from "@server/android/shared"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type { ChatExportDevice } from "@shared/api-contract"
import { deriveNtqqPathHash } from "./ntqq-crypto"

export const QQ_PACKAGE = "com.tencent.mobileqq"
const QQ_DB_ROOT = `/data/data/${QQ_PACKAGE}/databases/nt_db`
const QQ_UID_DIR = `/data/data/${QQ_PACKAGE}/files/uid`

const adbEnv = (): NodeJS.ProcessEnv => {
  const locale = process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8"
  return { ...process.env, LANG: locale, LC_ALL: locale }
}

const execAdbBuffer = (
  serial: string | null,
  args: string[],
  timeoutMs = 30_000,
  maxBuffer = 256 * 1024 * 1024
): Promise<{ code: number | null; stdout: Buffer; stderr: string }> => {
  const adbBin = requireAdbBin()
  const fullArgs = serial ? ["-s", serial, ...args] : args
  return new Promise((resolve) => {
    execFile(
      adbBin,
      fullArgs,
      {
        encoding: "buffer",
        timeout: timeoutMs,
        maxBuffer,
        env: adbEnv(),
      },
      (error, stdout, stderr) => {
        const outBuf = Buffer.isBuffer(stdout)
          ? stdout
          : Buffer.from(stdout ?? "")
        const errText = stderr ? stderr.toString("utf8") : ""
        if (error) {
          resolve({
            code: typeof error.code === "number" ? error.code : null,
            stdout: outBuf,
            stderr: errText || error.message,
          })
          return
        }
        resolve({ code: 0, stdout: outBuf, stderr: errText })
      }
    )
  })
}

const runAdbText = async (
  serial: string | null,
  args: string[],
  timeoutMs = 20_000
): Promise<string> => {
  const res = await execAdbBuffer(serial, args, timeoutMs, 8 * 1024 * 1024)
  if (res.code !== 0) {
    throw new PublicOperationError(
      500,
      `ADB 命令失败：${res.stderr.trim() || args.join(" ")}`
    )
  }
  return res.stdout.toString("utf8")
}

export const runShellText = (
  serial: string,
  command: string,
  timeoutMs = 20_000
): Promise<string> => runAdbText(serial, ["shell", command], timeoutMs)

const runRootText = (
  serial: string,
  command: string,
  timeoutMs = 25_000
): Promise<string> => {
  const escaped = command.replaceAll("'", "'\\''")
  return runShellText(serial, `su -c '${escaped}'`, timeoutMs)
}

/** 从已 root Android 设备以二进制流读取指定文件；不存在则返回 null。 */
export const readRemoteRootFile = async (
  serial: string,
  remotePath: string,
  timeoutMs = 60_000
): Promise<Buffer | null> => {
  const escaped = remotePath.replaceAll("'", "'\\''")
  const probe = await execAdbBuffer(
    serial,
    ["shell", `su -c 'test -f "${escaped}" && echo YES || echo NO'`],
    10_000,
    64 * 1024
  )
  if (probe.code !== 0 || !probe.stdout.toString("utf8").includes("YES")) {
    return null
  }
  const res = await execAdbBuffer(
    serial,
    ["exec-out", `su -c 'cat "${escaped}"'`],
    timeoutMs,
    256 * 1024 * 1024
  )
  if (res.code !== 0 || res.stdout.length === 0) {
    return null
  }
  return res.stdout
}

export const isAdbInstalled = (): boolean => Boolean(findAdbBin())

export const listQqDevices = async (): Promise<ChatExportDevice[]> => {
  const adb = findAdbBin()
  if (!adb) return []
  const res = await execAdbBuffer(null, ["devices", "-l"], 6_000, 1024 * 1024)
  if (res.code !== 0) return []
  const rawDevices = parseAdbDevicesOutput(res.stdout.toString("utf8"))

  const items: ChatExportDevice[] = []
  await Promise.all(
    rawDevices.map(async (dev) => {
      let rooted = false
      let hasQq = false
      if (dev.state === "device") {
        try {
          const probe = await runShellText(
            dev.serial,
            `(su -c id >/dev/null 2>&1 && echo ROOT=1 || echo ROOT=0); (pm path ${QQ_PACKAGE} >/dev/null 2>&1 && echo QQ=1 || echo QQ=0)`,
            8_000
          )
          rooted = probe.includes("ROOT=1")
          hasQq = probe.includes("QQ=1")
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error)
          logduck.warn(
            `探测 Android 设备 QQ 状态失败（${dev.serial}）：${detail}`,
            {
              tag: "chat-export",
            }
          )
        }
      }
      items.push({
        serial: dev.serial,
        state: dev.state,
        model: dev.model ?? dev.serial,
        product: dev.product ?? "",
        transport:
          dev.transport === "usb" ||
          dev.transport === "tcp" ||
          dev.transport === "emulator"
            ? dev.transport
            : "unknown",
        rooted,
        hasQq,
      })
    })
  )

  return items.sort((a, b) => {
    const score = (d: ChatExportDevice) =>
      (d.state === "device" ? 10 : 0) +
      (d.rooted ? 5 : 0) +
      (d.hasQq ? 4 : 0) +
      (d.model.includes("MI_6") || d.product.includes("sagit") ? 2 : 0)
    return score(b) - score(a) || a.serial.localeCompare(b.serial)
  })
}

export type QqAccountIdentity = {
  uin: string
  uid: string
  pathHash: string
  remoteDbDir: string
}

/** 从 /data/data/com.tencent.mobileqq/files/uid 解析当前登录 QQ 账号与 nt_db 子目录。 */
export const detectQqAccount = async (
  serial: string
): Promise<QqAccountIdentity> => {
  const out = await runRootText(
    serial,
    `ls -1t ${QQ_UID_DIR} 2>/dev/null || true`
  )
  const candidates = out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes("###"))

  if (candidates.length === 0) {
    throw new PublicOperationError(
      404,
      "未在设备 QQ 目录中找到已登录账号（files/uid 为空）"
    )
  }

  for (const name of candidates) {
    const sep = name.indexOf("###")
    const uin = name.slice(0, sep).trim()
    const uid = name.slice(sep + 3).trim()
    if (!uin || !uid) continue
    const pathHash = deriveNtqqPathHash(uid)
    const remoteDbDir = `${QQ_DB_ROOT}/nt_qq_${pathHash}`
    const exists = await runRootText(
      serial,
      `test -f "${remoteDbDir}/nt_msg.db" && echo OK || echo NO`
    )
    if (exists.includes("OK")) {
      return { uin, uid, pathHash, remoteDbDir }
    }
  }

  throw new PublicOperationError(
    404,
    "未在设备上找到对应的 QQ NT 数据库（nt_msg.db）"
  )
}

export const readScreenSize = async (
  serial: string
): Promise<{ width: number; height: number }> => {
  const out = await runShellText(serial, "wm size", 6_000)
  const override = /Override size:\s*(\d+)x(\d+)/i.exec(out)
  const physical = /Physical size:\s*(\d+)x(\d+)/i.exec(out)
  const match = override ?? physical
  if (!match) return { width: 1080, height: 1920 }
  return {
    width: Number.parseInt(match[1], 10),
    height: Number.parseInt(match[2], 10),
  }
}

export const wakeScreen = async (serial: string): Promise<void> => {
  await runShellText(
    serial,
    "input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true; wm dismiss-keyguard >/dev/null 2>&1 || true",
    8_000
  )
}

export const dumpUiXml = async (serial: string): Promise<string> => {
  const tmp = "/data/local/tmp/hostdeck_qq_ui.xml"
  return runShellText(
    serial,
    `uiautomator dump ${tmp} >/dev/null 2>&1 && cat ${tmp} 2>/dev/null; rm -f ${tmp}`,
    12_000
  )
}

const findClickableBounds = (
  xml: string,
  textMatcher: RegExp
): { x: number; y: number } | null => {
  const regex = /<node\s+([^>]+?)\/?>/g
  for (const match of xml.matchAll(regex)) {
    const attrs = match[1]
    const text = /text="([^"]*)"/.exec(attrs)?.[1] ?? ""
    const desc = /content-desc="([^"]*)"/.exec(attrs)?.[1] ?? ""
    if (!textMatcher.test(text) && !textMatcher.test(desc)) continue
    const bounds = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(attrs)
    if (!bounds) continue
    const x1 = Number.parseInt(bounds[1], 10)
    const y1 = Number.parseInt(bounds[2], 10)
    const x2 = Number.parseInt(bounds[3], 10)
    const y2 = Number.parseInt(bounds[4], 10)
    return {
      x: Math.round((x1 + x2) / 2),
      y: Math.round((y1 + y2) / 2),
    }
  }
  return null
}

/**
 * 通过 QQ Scheme 打开指定群聊。
 * 优先尝试直接进入群聊会话（mqqwpa），若停在群资料页则自动点击「发消息」。
 */
export const openQqGroupChat = async (
  serial: string,
  groupCode: string,
  log: (msg: string) => void
): Promise<void> => {
  await wakeScreen(serial)

  const directUri = `mqqwpa://im/chat?chat_type=group&uin=${encodeURIComponent(groupCode)}`
  log(`正在设备上拉起群聊 ${groupCode}…`)
  await runShellText(
    serial,
    `am start -a android.intent.action.VIEW -p ${QQ_PACKAGE} -d "${directUri}" >/dev/null 2>&1 || true`,
    12_000
  )
  await sleep(1800)

  let xml = await dumpUiXml(serial)
  // 若未直接进入聊天界面（停留在主页或群资料页），退回群资料卡 intent 并点「发消息」。
  if (!xml.includes("com.tencent.mobileqq") || !hasChatInputArea(xml)) {
    const cardUri = `mqqapi://card/show_pslcard?src_type=internal&version=1&card_type=group&uin=${encodeURIComponent(groupCode)}`
    log("尝试通过群资料页进入群聊…")
    await runShellText(
      serial,
      `am start -a android.intent.action.VIEW -p ${QQ_PACKAGE} -d "${cardUri}" >/dev/null 2>&1 || true`,
      12_000
    )
    await sleep(1800)
    xml = await dumpUiXml(serial)
    const enterBtn = findClickableBounds(xml, /^(发消息|进入群聊|发起聊天)$/)
    if (enterBtn) {
      log(`点击「发消息」(${enterBtn.x}, ${enterBtn.y})`)
      await runShellText(serial, `input tap ${enterBtn.x} ${enterBtn.y}`, 6_000)
      await sleep(1600)
    }
  }
}

const hasChatInputArea = (xml: string): boolean =>
  xml.includes("android.widget.EditText") ||
  xml.includes('content-desc="发送"') ||
  xml.includes('text="发送"')

/** 在聊天列表区域向下拖动（加载更早历史消息）。 */
export const swipeLoadOlderMessages = async (
  serial: string,
  screen: { width: number; height: number }
): Promise<void> => {
  const x = Math.round(screen.width * 0.5)
  const yStart = Math.round(screen.height * 0.28)
  const yEnd = Math.round(screen.height * 0.82)
  await runShellText(
    serial,
    `input swipe ${x} ${yStart} ${x} ${yEnd} 260`,
    8_000
  )
}

const NO_MORE_PATTERNS = [
  "没有更多消息",
  "已加载全部消息",
  "以上是全部消息",
  "没有更多聊天记录",
  "到顶了",
]

export const detectReachedTopHint = (xml: string): string | null => {
  for (const hint of NO_MORE_PATTERNS) {
    if (xml.includes(hint)) return hint
  }
  return null
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))
