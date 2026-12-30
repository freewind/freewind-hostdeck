import { execFile, spawn } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { findAdbBin } from "@server/android/shared"
import { logduck } from "@server/common/logduck/client"
import { DATA_DIR } from "@server/env"
import { dumpUiNodes, runAdbShell, sleep, type UiNode } from "./adb"

const DECIDE_SCRIPT = path.join(
  os.homedir(),
  ".agents",
  "skills",
  "gemini-decisions",
  "scripts",
  "decide-loop.mjs"
)
const DECIDE_CONFIG =
  process.env.GEMINI_DECISIONS_CONFIG ||
  path.join(
    os.homedir(),
    ".pi",
    "agent",
    "extensions",
    "gemini-decisions",
    "config.json"
  )

export const SCREENSHOT_DIR = path.join(DATA_DIR, "media-export-screenshots")

export type ScreenSnapshot = {
  packageName: string
  activityName: string
  nodes: UiNode[]
  texts: string[]
  isOverlayPackage: boolean
}

const SAFE_DISMISS_EXACT = new Set([
  "关闭",
  "取消",
  "跳过",
  "暂不",
  "暂不开启",
  "以后再说",
  "不再提示",
  "我知道了",
  "知道了",
  "不允许",
  "仅这一次",
  "忽略",
  "不用了",
  "残忍拒绝",
  "下次再说",
  "返回",
  "×",
  "✕",
  "✖",
  "X",
  "x",
])

const SAFE_DISMISS_INCLUDES = [
  "不再提示",
  "以后再说",
  "暂不开启",
  "暂不设置",
  "跳过广告",
  "关闭弹窗",
  "不添加",
]

const OVERLAY_PACKAGES = [
  "com.android.permissioncontroller",
  "com.google.android.permissioncontroller",
  "com.android.launcher",
  "com.android.systemui",
  "com.vivo.permissionmanager",
]

const DANGEROUS_TEXT_RE =
  /支付|付款|购买|续费|开通会员|立即开通|确认订单|添加至桌面|添加到桌面|立即添加|允许并|转发|发布|发送/i

export const nodeLabel = (node: UiNode): string =>
  (node.text || node.contentDesc || "").trim()

export const captureScreenshotFile = async (
  serial: string,
  jobId: string,
  tag = "guard"
): Promise<string | null> => {
  try {
    mkdirSync(SCREENSHOT_DIR, { recursive: true })
    const filePath = path.join(SCREENSHOT_DIR, `${jobId}_${tag}.png`)
    const adb = findAdbBin()
    if (!adb) return null
    await new Promise<void>((resolve, reject) => {
      execFile(
        adb,
        ["-s", serial, "exec-out", "screencap", "-p"],
        { encoding: "buffer", maxBuffer: 20 * 1024 * 1024, timeout: 10_000 },
        (err, stdout) => {
          if (err || !stdout || stdout.length < 100) {
            reject(err ?? new Error("empty screencap"))
            return
          }
          writeFileSync(filePath, stdout)
          resolve()
        }
      )
    })
    return filePath
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`Android 截图采集失败（${serial}）：${detail}`, {
      tag: "media-export",
    })
    return null
  }
}

export const observeScreen = async (
  serial: string
): Promise<ScreenSnapshot> => {
  const [activityOut, nodes] = await Promise.all([
    runAdbShell(
      serial,
      "dumpsys activity activities 2>/dev/null | grep -E 'topResumedActivity|ResumedActivity' | head -n 2",
      6_000
    ).catch((error) => {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`读取前台 Activity 失败（${serial}）：${detail}`, {
        tag: "media-export",
      })
      return ""
    }),
    dumpUiNodes(serial).catch((error) => {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`读取 UI 节点树失败（${serial}）：${detail}`, {
        tag: "media-export",
      })
      return [] as UiNode[]
    }),
  ])
  const match = activityOut.match(/([A-Za-z0-9._]+)\/([A-Za-z0-9._$]+)/)
  const packageName = match?.[1] ?? ""
  const activityName = match?.[2] ?? ""
  const texts = [
    ...new Set(
      nodes
        .flatMap((n) => [n.text, n.contentDesc])
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ]
  const isOverlayPackage = OVERLAY_PACKAGES.some((prefix) =>
    packageName.startsWith(prefix)
  )
  return { packageName, activityName, nodes, texts, isOverlayPackage }
}

/**
 * 本地规则查找可安全关闭的弹窗按钮（同时检查 text 与 content-desc，绝不点支付/购买/转发/添加桌面）。
 * 为避免误点视频播放器左上角返回箭头，优先匹配明确的关闭词（关闭/取消/跳过/以后再说 等），
 * 仅在没有文字时才匹配弹窗右上角（x1 > 700）的小图标按钮。
 */
export const findSafeDismissNode = (nodes: UiNode[]): UiNode | null => {
  // 1. 优先精确匹配显式关闭词（排除"返回"，避免误退业务页；返回留给 BACK 键兜底）
  for (const node of nodes) {
    const label = nodeLabel(node)
    if (!label || label === "返回" || DANGEROUS_TEXT_RE.test(label)) continue
    if (SAFE_DISMISS_EXACT.has(label)) return node
  }
  // 2. 包含安全关闭短语
  for (const node of nodes) {
    const label = nodeLabel(node)
    if (!label || DANGEROUS_TEXT_RE.test(label)) continue
    if (SAFE_DISMISS_INCLUDES.some((kw) => label.includes(kw))) return node
  }
  // 3. 右上角无文字关闭图标（兼容宽至 200px 的热区）
  for (const node of nodes) {
    const label = nodeLabel(node)
    if (
      node.clickable &&
      node.x1 > 700 &&
      node.x2 <= 1080 &&
      node.y1 > 200 &&
      node.y2 < 880 &&
      node.x2 - node.x1 <= 200 &&
      node.y2 - node.y1 <= 160 &&
      (label === "" || /^[\ue000-\uf8ff]$/.test(label))
    ) {
      return node
    }
  }
  return null
}

type DecisionResult = {
  hasPopupProb: number
  needsHumanProb: number
  targetNode: UiNode | null
  targetConfidence: number
}

const isDecisionAvailable = (): boolean =>
  existsSync(DECIDE_SCRIPT) && existsSync(DECIDE_CONFIG)

const callGeminiDecision = async (
  snap: ScreenSnapshot,
  goalDesc: string
): Promise<DecisionResult | null> => {
  if (!isDecisionAvailable()) return null
  const candidates = snap.nodes
    .filter((n) => {
      const label = nodeLabel(n)
      return (
        (n.clickable || Boolean(label)) &&
        (Boolean(label) || (n.x2 - n.x1 >= 30 && n.y2 - n.y1 >= 30))
      )
    })
    .slice(0, 80)
  if (candidates.length === 0) return null

  const criteria: Record<string, string> = {}
  const nodeByKey = new Map<string, UiNode>()
  candidates.forEach((n, idx) => {
    const key = `c${idx}`
    const lbl = nodeLabel(n)
    const desc = lbl
      ? `[${n.clickable ? "btn" : "txt"}] ${lbl.slice(0, 40)}`
      : `[icon] bounds(${n.x1},${n.y1},${n.x2},${n.y2})`
    criteria[key] = desc
    nodeByKey.set(key, n)
  })
  criteria.press_back = "[action] Press Android BACK button to dismiss overlay"

  const payload = {
    input: [
      `Goal: Dismiss any unexpected popup/dialog/sheet and reach target screen: ${goalDesc}.`,
      `Current Activity: ${snap.packageName}/${snap.activityName}`,
      "Candidates:",
      ...Object.entries(criteria).map(([k, v]) => `- ${k}: ${v}`),
    ].join("\n"),
    questions: {
      has_popup: {
        type: "noul",
        instructions:
          "Is the screen currently blocked by an unexpected popup, modal, bottom sheet (e.g. repost/share/forward sheet), VIP promo, add-to-home-screen prompt, permission dialog, red-packet modal, or overlay guide?",
      },
      needs_human: {
        type: "noul",
        instructions:
          "Does the screen require manual human action such as login, CAPTCHA, slider verification, SMS code, or payment?",
      },
      dismiss_target: {
        type: "choice",
        instructions:
          "Which candidate safely closes/dismisses the popup WITHOUT paying, subscribing, forwarding/reposting, confirming purchase, adding shortcuts, or granting unnecessary permissions?",
        criteria,
      },
    },
  }

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [DECIDE_SCRIPT], {
      stdio: ["pipe", "pipe", "ignore"],
    })
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      resolve(null)
    }, 10_000)
    let out = ""
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8")
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (code !== 0 || !out.trim()) {
        resolve(null)
        return
      }
      try {
        const parsed = JSON.parse(out) as {
          answers?: {
            has_popup?: { noul?: number; probability?: number }
            needs_human?: { noul?: number; probability?: number }
            dismiss_target?: {
              choice?: string
              confidence?: number
              probabilities?: Record<string, number>
            }
          }
        }
        const a = parsed.answers
        const choice = a?.dismiss_target?.choice ?? ""
        const conf =
          a?.dismiss_target?.confidence ??
          a?.dismiss_target?.probabilities?.[choice] ??
          0
        resolve({
          hasPopupProb: a?.has_popup?.noul ?? a?.has_popup?.probability ?? 0,
          needsHumanProb:
            a?.needs_human?.noul ?? a?.needs_human?.probability ?? 0,
          targetNode:
            choice && choice !== "press_back"
              ? (nodeByKey.get(choice) ?? null)
              : null,
          targetConfidence: conf,
        })
      } catch {
        resolve(null)
      }
    })
    child.stdin.write(JSON.stringify(payload))
    child.stdin.end()
  })
}

export class ScreenGuardBlockedError extends Error {
  readonly screenshotPath: string | null
  constructor(message: string, screenshotPath: string | null) {
    super(message)
    this.name = "ScreenGuardBlockedError"
    this.screenshotPath = screenshotPath
  }
}

/**
 * 统一屏幕守卫：
 * 1. observe 当前 Activity + 节点树（含 text 和 content-desc）
 * 2. 若已符合目标状态指纹直接放行
 * 3. 否则依次：
 *    a. 本地显式关闭词/图标按钮（任意 attempt 都优先清障，绝不直接盲调 recover！）
 *    b. gemini-decision-2 识别未知弹窗（同时识别需人工处理的验证码/登录/支付并截图熔断）
 *    c. 按 BACK 键退回上一层（解开二级弹窗/软键盘/详情页）
 *    d. 调用业务 recover 归位
 */
export const ensureScreen = async (params: {
  serial: string
  jobId: string
  targetLabel: string
  isTarget: (snap: ScreenSnapshot) => boolean
  recover?: (attempt: number, snap: ScreenSnapshot) => Promise<void>
  canPressBack?: (snap: ScreenSnapshot) => boolean
  onEmptyDump?: (snap: ScreenSnapshot) => Promise<void>
  maxAttempts?: number
  signal: AbortSignal
  log: (msg: string) => void
  onStatus?: (msg: string) => void
  onScreenshot?: (filePath: string) => void
}): Promise<ScreenSnapshot> => {
  const {
    serial,
    jobId,
    targetLabel,
    isTarget,
    recover,
    canPressBack,
    onEmptyDump,
    maxAttempts = 6,
    signal,
    log,
    onStatus,
    onScreenshot,
  } = params

  const report = (msg: string) => {
    log(msg)
    onStatus?.(msg)
  }

  let lastSnap: ScreenSnapshot | null = null
  const dismissedCoords = new Set<string>()

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) {
      throw new Error("任务已取消")
    }
    const snap = await observeScreen(serial)
    lastSnap = snap
    if (isTarget(snap)) {
      return snap
    }

    // 节点树为空通常是界面动画/视频播放导致 uiautomator 无法空闲，先回调尝试暂停，避免盲按返回退出页面
    if (snap.nodes.length === 0 && onEmptyDump) {
      report(
        `[守卫] 未拿到界面节点（当前 ${snap.packageName}/${snap.activityName}），尝试让页面静止后重读`
      )
      await onEmptyDump(snap)
      await sleep(500, signal)
      continue
    }

    report(
      `[守卫] 未处于「${targetLabel}」（当前 ${snap.packageName}/${snap.activityName}，见：${snap.texts.slice(0, 5).join("/") || "空"}），尝试第 ${attempt}/${maxAttempts} 次清障`
    )

    // 1. 本地安全关闭词 / content-desc="关闭" / 右上角 × 图标
    const dismissNode = findSafeDismissNode(snap.nodes)
    const coordKey = dismissNode ? `${dismissNode.cx},${dismissNode.cy}` : ""
    if (dismissNode && !dismissedCoords.has(coordKey)) {
      dismissedCoords.add(coordKey)
      const lbl = nodeLabel(dismissNode) || "右上角关闭"
      report(
        `[守卫] 点击关闭按钮「${lbl}」(${dismissNode.cx},${dismissNode.cy})`
      )
      await runAdbShell(
        serial,
        `input tap ${dismissNode.cx} ${dismissNode.cy}`,
        5_000
      )
      await sleep(900, signal)
      continue
    }

    // 2. 调用本机 gemini-decision-2 识别未知弹窗
    const decision = await callGeminiDecision(snap, targetLabel)
    if (decision) {
      if (decision.needsHumanProb >= 0.72) {
        const shot = await captureScreenshotFile(serial, jobId, "blocked")
        if (shot) onScreenshot?.(shot)
        throw new ScreenGuardBlockedError(
          `检测到需人工处理页面（登录/验证码/支付），已在「${targetLabel}」前自动暂停`,
          shot
        )
      }
      if (decision.hasPopupProb >= 0.55) {
        if (
          decision.targetNode &&
          decision.targetConfidence >= 0.48 &&
          !DANGEROUS_TEXT_RE.test(nodeLabel(decision.targetNode))
        ) {
          const lbl = nodeLabel(decision.targetNode) || "图标按钮"
          report(
            `[守卫·AI] 关闭未知弹窗，点击「${lbl}」（置信度 ${(decision.targetConfidence * 100).toFixed(0)}%）`
          )
          await runAdbShell(
            serial,
            `input tap ${decision.targetNode.cx} ${decision.targetNode.cy}`,
            5_000
          )
          await sleep(900, signal)
          continue
        }
        if (!canPressBack || canPressBack(snap)) {
          report(
            `[守卫·AI] 判定存在弹窗（${(decision.hasPopupProb * 100).toFixed(0)}%），按返回键关闭`
          )
          await runAdbShell(serial, "input keyevent 4", 5_000)
          await sleep(800, signal)
          continue
        }
      }
    }

    // 3. 优先按 BACK 收起软键盘或退出二级页（避免在 SplashActivity 误退 App）
    if (attempt <= 2 && (!canPressBack || canPressBack(snap))) {
      report("[守卫] 按返回键尝试收起浮层或退出当前页")
      await runAdbShell(serial, "input keyevent 4", 5_000)
      await sleep(850, signal)
      continue
    }

    // 4. 调用业务归位函数
    if (recover) {
      report(
        `[守卫] 执行归位流程（第 ${attempt} 次），重新前往「${targetLabel}」`
      )
      await recover(attempt, snap)
      await sleep(1_200, signal)
    } else if (!canPressBack || canPressBack(snap)) {
      await runAdbShell(serial, "input keyevent 4", 5_000)
      await sleep(800, signal)
    } else {
      await sleep(800, signal)
    }
  }

  // 最后一次清障完成后再确认一次，避免刚归位就误报失败
  if (!signal.aborted) {
    const finalSnap = await observeScreen(serial)
    lastSnap = finalSnap
    if (isTarget(finalSnap)) {
      return finalSnap
    }
  }

  const shot = await captureScreenshotFile(serial, jobId, "failed")
  if (shot) onScreenshot?.(shot)
  throw new ScreenGuardBlockedError(
    `连续 ${maxAttempts} 次清障仍未能确认进入「${targetLabel}」（最后页面：${lastSnap?.packageName ?? "未知"}/${lastSnap?.activityName ?? ""}）`,
    shot
  )
}
