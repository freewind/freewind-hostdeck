import { PublicOperationError } from "@server/common/public-error"
import { execText, tryExecText } from "@server/common/system-exec"
import type {
  AndroidQuickAction,
  AndroidQuickActionRun,
  AndroidQuickActionStep,
  AndroidQuickActionStepStatus,
  AndroidQuickActionUpsertBody,
} from "@shared/api-contract"
import { getAndroidQuickActionsStore } from "./actions-store"
import { listRunningScrcpySessions } from "./scrcpy-service"
import {
  launchRedroidScrcpy,
  performRedroidVmAction,
  readRedroidStatus,
  startRedroidContainer,
} from "./service"
import { findAdbBin, isAdbBootCompleted } from "./shared"
import {
  findLoginElements,
  parseUiDumpXml,
  type UiNode,
} from "./ui-login-parser"

const BOOT_TIMEOUT_MS = 90_000
const LOGIN_POLL_ATTEMPTS = 8
const UI_DUMP_REMOTE_PATH = "/data/local/tmp/hostdeck_action_ui.xml"

const activeActionIds = new Set<string>()
const activeRedroidIds = new Set<number>()

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

const hasNonAscii = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) return true
  }
  return false
}

const escapeAndroidInputText = (text: string): string => {
  // Android input text 对空格与 shell 元字符敏感，统一转义后交由远端 sh 解析。
  const replaced = text.replaceAll(" ", "%s")
  return `'${replaced.replaceAll("'", `'\\''`)}'`
}

const buildInitialSteps = (
  action: AndroidQuickAction
): AndroidQuickActionStep[] => [
  {
    id: "vm",
    label: "检查 / 启动 Lima Redroid 虚拟机",
    status: "pending",
    detail: null,
    startedAt: null,
    finishedAt: null,
  },
  {
    id: "container",
    label: `检查 / 启动 redroid-${action.redroidId}`,
    status: "pending",
    detail: null,
    startedAt: null,
    finishedAt: null,
  },
  {
    id: "adb",
    label: `连接 ADB 并等待系统就绪（127.0.0.1:${5554 + action.redroidId}）`,
    status: "pending",
    detail: null,
    startedAt: null,
    finishedAt: null,
  },
  {
    id: "scrcpy",
    label: "打开 scrcpy 投屏窗口",
    status: "pending",
    detail: null,
    startedAt: null,
    finishedAt: null,
  },
  {
    id: "app",
    label: `启动应用 ${action.packageName}`,
    status: "pending",
    detail: null,
    startedAt: null,
    finishedAt: null,
  },
  {
    id: "login",
    label: "自动填入账号密码并登录",
    status: "pending",
    detail: null,
    startedAt: null,
    finishedAt: null,
  },
]

const dumpUiNodes = async (
  adbBin: string,
  serial: string
): Promise<UiNode[]> => {
  const xml = await tryExecText(
    adbBin,
    [
      "-s",
      serial,
      "shell",
      `uiautomator dump ${UI_DUMP_REMOTE_PATH} >/dev/null 2>&1 && cat ${UI_DUMP_REMOTE_PATH}`,
    ],
    { timeoutMs: 12_000, maxBuffer: 2 * 1024 * 1024 }
  )
  if (!xml?.includes("<hierarchy")) return []
  return parseUiDumpXml(xml)
}

const tapCenter = async (
  adbBin: string,
  serial: string,
  node: UiNode
): Promise<void> => {
  if (!node.center) return
  await execText(
    adbBin,
    [
      "-s",
      serial,
      "shell",
      "input",
      "tap",
      String(node.center.x),
      String(node.center.y),
    ],
    { timeoutMs: 8_000 }
  )
}

const fillField = async (
  adbBin: string,
  serial: string,
  node: UiNode,
  value: string
): Promise<void> => {
  await tapCenter(adbBin, serial, node)
  await sleep(300)
  // 若输入框内已有非空且非提示文字，先全选并删除（Android 12 支持 keycombination Ctrl+A）。
  if (node.text && node.text !== node.hint) {
    await tryExecText(
      adbBin,
      ["-s", serial, "shell", "input", "keycombination", "113", "29"],
      { timeoutMs: 5_000 }
    )
    await tryExecText(
      adbBin,
      ["-s", serial, "shell", "input", "keyevent", "67"],
      { timeoutMs: 5_000 }
    )
    await sleep(150)
  }
  await execText(
    adbBin,
    ["-s", serial, "shell", `input text ${escapeAndroidInputText(value)}`],
    { timeoutMs: 10_000 }
  )
  await sleep(250)
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const listQuickActions = () =>
  getAndroidQuickActionsStore().listActions()

export const createQuickAction = (body: AndroidQuickActionUpsertBody) =>
  getAndroidQuickActionsStore().createAction(body)

export const updateQuickAction = (
  id: string,
  body: AndroidQuickActionUpsertBody
): AndroidQuickAction => {
  const updated = getAndroidQuickActionsStore().updateAction(id, body)
  if (!updated) {
    throw new PublicOperationError(404, `未找到快捷动作 ${id}`)
  }
  return updated
}

export const deleteQuickAction = (id: string): { message: string } => {
  if (activeActionIds.has(id)) {
    throw new PublicOperationError(409, "该快捷动作正在执行中，请稍后再删除")
  }
  const deleted = getAndroidQuickActionsStore().deleteAction(id)
  if (!deleted) {
    throw new PublicOperationError(404, `未找到快捷动作 ${id}`)
  }
  return { message: "已删除快捷动作" }
}

export const listQuickActionRuns = (limit = 20) =>
  getAndroidQuickActionsStore().listRuns(limit)

export const triggerQuickAction = (id: string): AndroidQuickActionRun => {
  const store = getAndroidQuickActionsStore()
  const action = store.getAction(id)
  if (!action) {
    throw new PublicOperationError(404, `未找到快捷动作 ${id}`)
  }
  if (activeActionIds.has(id)) {
    throw new PublicOperationError(
      409,
      `「${action.name}」正在执行中，请勿重复点击`
    )
  }
  if (activeRedroidIds.has(action.redroidId)) {
    throw new PublicOperationError(
      409,
      `redroid-${action.redroidId} 正在执行其他快捷动作，请等待完成后重试`
    )
  }

  const adbAddress = `127.0.0.1:${5554 + action.redroidId}`
  const run = store.createRun({
    actionId: action.id,
    actionName: action.name,
    redroidId: action.redroidId,
    packageName: action.packageName,
    adbAddress,
    summary: "已开始执行…",
    steps: buildInitialSteps(action),
  })

  activeActionIds.add(action.id)
  activeRedroidIds.add(action.redroidId)

  void executeQuickActionRun(action, run).finally(() => {
    activeActionIds.delete(action.id)
    activeRedroidIds.delete(action.redroidId)
  })

  return run
}

const executeQuickActionRun = async (
  action: AndroidQuickAction,
  run: AndroidQuickActionRun
): Promise<void> => {
  const store = getAndroidQuickActionsStore()
  const serial = run.adbAddress

  const setStep = (
    stepId: string,
    status: AndroidQuickActionStepStatus,
    detail: string | null = null
  ) => {
    const step = run.steps.find((item) => item.id === stepId)
    if (!step) return
    const now = Date.now()
    if (status === "running" && step.startedAt === null) step.startedAt = now
    if (
      status === "succeeded" ||
      status === "skipped" ||
      status === "needs_attention" ||
      status === "failed"
    ) {
      step.startedAt ??= now
      step.finishedAt = now
    }
    step.status = status
    step.detail = detail
    store.updateRun(run)
  }

  const finishRun = (
    status: AndroidQuickActionRun["status"],
    summary: string
  ) => {
    run.status = status
    run.summary = summary
    run.finishedAt = Date.now()
    store.updateRun(run)
  }

  const skipRemaining = (fromIndex: number, reason: string) => {
    for (let i = fromIndex; i < run.steps.length; i += 1) {
      const step = run.steps[i]
      if (step && step.status === "pending") {
        setStep(step.id, "skipped", reason)
      }
    }
  }

  try {
    // 1. Lima VM 状态检查与自动启动
    setStep("vm", "running", "正在检测 Lima redroid 虚拟机状态…")
    const redroidStatus = await readRedroidStatus()
    if (!redroidStatus.vm.limaInstalled) {
      setStep("vm", "failed", "宿主机未安装 limactl")
      skipRemaining(1, "前置步骤失败")
      finishRun("failed", "宿主机未安装 limactl，无法启动 Redroid")
      return
    }
    if (!redroidStatus.vm.exists) {
      setStep("vm", "failed", `Lima VM「${redroidStatus.vm.vmName}」尚未创建`)
      skipRemaining(1, "前置步骤失败")
      finishRun("failed", "Lima redroid 虚拟机尚未创建")
      return
    }
    if (redroidStatus.vm.running) {
      setStep("vm", "succeeded", "虚拟机已在运行")
    } else {
      setStep("vm", "running", "虚拟机未启动，正在启动（约 10–30 秒）…")
      const vmRes = await performRedroidVmAction("start")
      setStep("vm", "succeeded", vmRes.message)
    }

    // 2. 启动或创建目标 Redroid 容器
    const existingContainer = redroidStatus.containers.find(
      (item) => item.id === action.redroidId
    )
    setStep(
      "container",
      "running",
      existingContainer?.running
        ? `redroid-${action.redroidId} 已在运行`
        : `正在启动 redroid-${action.redroidId}…`
    )
    if (existingContainer?.running) {
      setStep(
        "container",
        "succeeded",
        `容器 redroid-${action.redroidId} 已在运行`
      )
    } else {
      const res = await startRedroidContainer({
        id: action.redroidId,
        width: action.width,
        height: action.height,
        dpi: action.dpi,
      })
      setStep("container", "succeeded", res.message)
    }

    // 3. 连接 ADB 并等待 sys.boot_completed=1
    setStep("adb", "running", `正在连接 ${serial} 并等待开机完成…`)
    const adbBin = findAdbBin()
    if (!adbBin) {
      setStep("adb", "failed", "宿主机未找到 adb 命令")
      skipRemaining(3, "前置步骤失败")
      finishRun("failed", "宿主机未安装 adb")
      return
    }

    const deadline = Date.now() + BOOT_TIMEOUT_MS
    let booted = false
    let attempt = 0
    while (Date.now() < deadline) {
      attempt += 1
      await tryExecText(adbBin, ["connect", serial], { timeoutMs: 6_000 })
      if (await isAdbBootCompleted(serial)) {
        booted = true
        break
      }
      if (attempt % 3 === 0) {
        setStep("adb", "running", `等待系统开机完成…（已尝试 ${attempt} 次）`)
      }
      await sleep(2_000)
    }
    if (!booted) {
      setStep(
        "adb",
        "failed",
        `等待 ${BOOT_TIMEOUT_MS / 1000} 秒后仍未完成开机`
      )
      skipRemaining(3, "实例未就绪")
      finishRun(
        "failed",
        `redroid-${action.redroidId} 开机超时，请查看容器日志`
      )
      return
    }
    setStep("adb", "succeeded", `ADB 已连接，系统开机完成`)

    // 4. 可选启动 scrcpy 窗口
    if (!action.openScrcpy) {
      setStep("scrcpy", "skipped", "未启用自动打开投屏")
    } else {
      setStep("scrcpy", "running", "正在检查 / 启动 scrcpy 窗口…")
      const sessions = await listRunningScrcpySessions()
      const existingSession = sessions.find((item) => item.serial === serial)
      if (existingSession) {
        setStep(
          "scrcpy",
          "succeeded",
          `已有投屏窗口运行中（PID ${existingSession.pid}）`
        )
      } else {
        try {
          const res = await launchRedroidScrcpy(action.redroidId)
          setStep("scrcpy", "succeeded", res.message)
        } catch (error) {
          // 投屏失败不阻断应用启动与登录尝试，但如实标记需要关注。
          setStep(
            "scrcpy",
            "needs_attention",
            `启动 scrcpy 失败：${errorMessage(error)}`
          )
        }
      }
    }

    // 5. 校验应用是否安装并启动
    setStep("app", "running", `正在校验并启动 ${action.packageName}…`)
    const pkgCheck = await tryExecText(
      adbBin,
      ["-s", serial, "shell", "pm", "list", "packages", action.packageName],
      { timeoutMs: 10_000 }
    )
    const installed = (pkgCheck ?? "")
      .split(/\r?\n/)
      .some((line) => line.trim() === `package:${action.packageName}`)
    if (!installed) {
      setStep(
        "app",
        "failed",
        `redroid-${action.redroidId} 未安装 ${action.packageName}，请先在 ADB 标签安装 APK`
      )
      skipRemaining(5, "目标应用未安装")
      finishRun(
        "failed",
        `目标应用 ${action.packageName} 未安装在 redroid-${action.redroidId}`
      )
      return
    }

    if (action.activity.trim()) {
      const target = action.activity.includes("/")
        ? action.activity.trim()
        : `${action.packageName}/${action.activity.trim()}`
      const out = await execText(
        adbBin,
        ["-s", serial, "shell", "am", "start", "-n", target],
        { timeoutMs: 12_000 }
      )
      if (/Error type|does not exist|Exception/i.test(out)) {
        setStep("app", "failed", `启动失败：${out.trim()}`)
        skipRemaining(5, "应用启动失败")
        finishRun("failed", `启动 ${action.packageName} 失败`)
        return
      }
      setStep("app", "succeeded", `已通过 Activity 启动 ${target}`)
    } else {
      const out = await execText(
        adbBin,
        [
          "-s",
          serial,
          "shell",
          "monkey",
          "-p",
          action.packageName,
          "-c",
          "android.intent.category.LAUNCHER",
          "1",
        ],
        { timeoutMs: 12_000 }
      )
      if (/No activities found/i.test(out)) {
        setStep(
          "app",
          "failed",
          `未找到 ${action.packageName} 的可启动 Activity`
        )
        skipRemaining(5, "应用启动失败")
        finishRun("failed", `未找到 ${action.packageName} 的入口 Activity`)
        return
      }
      setStep("app", "succeeded", `已启动应用 ${action.packageName}`)
    }

    // 6. 可选自动登录
    if (!action.autoLogin) {
      setStep("login", "skipped", "未启用自动登录")
      finishRun(
        "completed",
        `已打开 redroid-${action.redroidId} 并启动 ${action.packageName}`
      )
      return
    }
    if (!action.username || !action.password) {
      setStep(
        "login",
        "needs_attention",
        "未配置用户名或密码，请在动作配置中填写（或从 QQ 账号库填入）后重试"
      )
      finishRun(
        "needs_attention",
        `已启动 ${action.packageName}，但尚未配置账号密码`
      )
      return
    }
    if (hasNonAscii(action.username) || hasNonAscii(action.password)) {
      setStep(
        "login",
        "needs_attention",
        "用户名或密码含非 ASCII 字符，adb input text 无法直接输入，请在 scrcpy 窗口手动输入"
      )
      finishRun(
        "needs_attention",
        `已启动 ${action.packageName}，请手动输入含非 ASCII 字符的凭据`
      )
      return
    }

    setStep("login", "running", "等待应用界面加载并识别登录表单…")
    await sleep(2_500)

    let clickedEntry = false
    let switchedToPassword = false
    let filled = false
    let agreed = false

    for (let i = 1; i <= LOGIN_POLL_ATTEMPTS; i += 1) {
      const nodes = await dumpUiNodes(adbBin, serial)
      if (nodes.length === 0) {
        setStep(
          "login",
          "running",
          `界面树为空，等待渲染（${i}/${LOGIN_POLL_ATTEMPTS}）…`
        )
        await sleep(2_000)
        continue
      }

      const match = findLoginElements(nodes, action.packageName)

      if (match.verificationPrompt) {
        setStep(
          "login",
          "needs_attention",
          `检测到「${match.verificationPrompt}」，请在 scrcpy 窗口中手动完成验证`
        )
        finishRun(
          "needs_attention",
          `${action.packageName} 需要人工完成「${match.verificationPrompt}」`
        )
        return
      }

      if (
        !match.passwordField &&
        match.passwordLoginSwitch &&
        !switchedToPassword
      ) {
        setStep(
          "login",
          "running",
          "检测到短信/其他登录页，正在切换为密码登录…"
        )
        await tapCenter(adbBin, serial, match.passwordLoginSwitch)
        switchedToPassword = true
        await sleep(1_500)
        continue
      }

      if (!match.hasEditText && match.entryLoginButton && !clickedEntry) {
        setStep(
          "login",
          "running",
          "检测到欢迎页，正在点击「登录」进入账号输入页…"
        )
        await tapCenter(adbBin, serial, match.entryLoginButton)
        clickedEntry = true
        await sleep(1_800)
        continue
      }

      if (match.usernameField && match.passwordField) {
        if (action.autoAgree && match.agreementCheckbox && !agreed) {
          setStep("login", "running", "正在勾选用户协议…")
          await tapCenter(adbBin, serial, match.agreementCheckbox)
          agreed = true
          await sleep(400)
        }

        setStep("login", "running", `正在填入账号 ${action.username} 与密码…`)
        await fillField(adbBin, serial, match.usernameField, action.username)
        await fillField(adbBin, serial, match.passwordField, action.password)
        filled = true

        if (!action.autoSubmit) {
          setStep(
            "login",
            "succeeded",
            `已填入账号 ${action.username} 与密码（已隐藏），未启用自动点击登录`
          )
          finishRun(
            "completed",
            `已在 ${action.packageName} 填入账号 ${action.username} 与密码，等待手动点击登录`
          )
          return
        }

        if (!match.loginButton) {
          setStep(
            "login",
            "needs_attention",
            `已填入账号 ${action.username} 与密码（已隐藏），但未识别到登录按钮，请在 scrcpy 窗口手动点击`
          )
          finishRun("needs_attention", `已填入账号密码，请手动点击登录按钮`)
          return
        }

        setStep("login", "running", "已填入账号密码，正在点击登录按钮…")
        await tapCenter(adbBin, serial, match.loginButton)
        await sleep(2_500)

        const afterNodes = await dumpUiNodes(adbBin, serial)
        const afterMatch = findLoginElements(afterNodes, action.packageName)
        if (afterMatch.verificationPrompt) {
          setStep(
            "login",
            "needs_attention",
            `已提交登录，检测到「${afterMatch.verificationPrompt}」，请在 scrcpy 窗口完成验证`
          )
          finishRun(
            "needs_attention",
            `已提交登录，需人工完成「${afterMatch.verificationPrompt}」`
          )
          return
        }
        if (afterMatch.passwordField) {
          setStep(
            "login",
            "needs_attention",
            `已点击登录（账号 ${action.username}，密码已隐藏），但仍停留在登录界面，请在 scrcpy 窗口核实是否需勾选协议、处理弹窗或核对密码`
          )
          finishRun(
            "needs_attention",
            `已提交登录，但仍停留在登录页，请在投屏窗口核实`
          )
          return
        }

        setStep(
          "login",
          "succeeded",
          `已填入账号 ${action.username} 与密码（已隐藏）并点击登录，登录界面已退出`
        )
        finishRun(
          "completed",
          `已启动 ${action.packageName} 并提交账号 ${action.username} 登录，请在投屏窗口确认结果`
        )
        return
      }

      setStep(
        "login",
        "running",
        `等待登录表单出现（${i}/${LOGIN_POLL_ATTEMPTS}）…`
      )
      await sleep(1_800)
    }

    if (!filled) {
      setStep(
        "login",
        "needs_attention",
        "未在超时时间内识别到用户名/密码输入框（可能已登录、正在弹窗或界面结构不匹配），请在 scrcpy 窗口查看"
      )
      finishRun(
        "needs_attention",
        `已启动 ${action.packageName}，但未识别到账号密码登录页`
      )
    }
  } catch (error) {
    const runningStep = run.steps.find((item) => item.status === "running")
    if (runningStep) {
      setStep(runningStep.id, "failed", errorMessage(error))
    }
    const idx = runningStep
      ? run.steps.findIndex((item) => item.id === runningStep.id)
      : 0
    skipRemaining(idx + 1, "前置步骤失败")
    finishRun("failed", `执行失败：${errorMessage(error)}`)
  }
}
