import { execFile, spawn } from "node:child_process"
import { existsSync, mkdirSync, realpathSync, statSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type {
  ClearOutdatedPermissionsResponse,
  ClearOutdatedTarget,
  OpenPanelHelperMode,
  OpenPermissionPanelResponse,
} from "@shared/api-contract"
import {
  buildSystemPreferencesUrl,
  getPermDefinition,
  isValidBundleId,
  type PermId,
} from "@shared/permissions"
import { launchDragHelper } from "./helper"
import { assertMacOsPermissions, getAppScanRoots } from "./scanner"

const execFileAsync = promisify(execFile)

const ICON_CACHE_DIR = path.join(DATA_DIR, "permission-icons")

const copyToMacClipboard = async (text: string): Promise<boolean> => {
  if (!text) return false
  return new Promise((resolve) => {
    try {
      const child = spawn("/usr/bin/pbcopy", [], {
        stdio: ["pipe", "ignore", "ignore"],
      })
      child.on("error", () => resolve(false))
      child.on("close", (code) => resolve(code === 0))
      child.stdin.end(text)
    } catch {
      resolve(false)
    }
  })
}

const runTccutil = async (args: string[]): Promise<boolean> => {
  try {
    await execFileAsync("/usr/bin/tccutil", args, { timeout: 10_000 })
    return true
  } catch {
    return false
  }
}

export const openPermissionPanelAction = async (input: {
  perm: PermId
  path?: string
  displayPath?: string
  name?: string
  launchHelper: boolean
}): Promise<OpenPermissionPanelResponse> => {
  assertMacOsPermissions()
  const def = getPermDefinition(input.perm)
  const prefsUrl = buildSystemPreferencesUrl(input.perm)

  const clipText = (input.displayPath ?? input.path ?? "").trim()
  const clipboardCopied = clipText ? await copyToMacClipboard(clipText) : false

  try {
    await execFileAsync("/usr/bin/open", [prefsUrl], { timeout: 5_000 })
  } catch (error) {
    throw new PublicOperationError(
      500,
      `无法打开系统设置「${def.fullTitle}」面板：${error instanceof Error ? error.message : "未知错误"}`
    )
  }

  let helperMode: OpenPanelHelperMode = "panel-only"
  const targetPath = input.path?.trim() ?? ""
  if (input.launchHelper && targetPath && existsSync(targetPath)) {
    const launched = await launchDragHelper({
      path: targetPath,
      name:
        input.name?.trim() ||
        path.basename(targetPath).replace(/\.app$/i, "") ||
        targetPath,
      permTitle: def.fullTitle,
    })
    if (launched) {
      helperMode = "floating-panel"
    } else {
      try {
        await execFileAsync("/usr/bin/open", ["-R", targetPath], {
          timeout: 5_000,
        })
        helperMode = "finder-reveal"
      } catch {
        helperMode = "panel-only"
      }
    }
  }

  const message =
    helperMode === "floating-panel"
      ? `已打开系统设置「${def.fullTitle}」，并在旁弹出可拖拽小面板`
      : helperMode === "finder-reveal"
        ? `已打开系统设置「${def.fullTitle}」，并在 Finder 中定位应用（可拖入列表）`
        : `已打开系统设置「${def.fullTitle}」面板`

  return {
    opened: true,
    helperMode,
    clipboardCopied,
    anchor: def.anchor,
    message,
  }
}

export const revealPermissionTargetAction = async (
  targetPath: string
): Promise<{ message: string }> => {
  assertMacOsPermissions()
  const resolved = path.resolve(targetPath)
  if (!existsSync(resolved)) {
    throw new PublicOperationError(404, `目标路径不存在：${resolved}`)
  }
  await execFileAsync("/usr/bin/open", ["-R", resolved], { timeout: 5_000 })
  return { message: "已在 Finder 中显示" }
}

export const resetSinglePermissionAction = async (
  perm: PermId,
  bundleId: string
): Promise<{ message: string }> => {
  assertMacOsPermissions()
  if (!isValidBundleId(bundleId)) {
    throw new PublicOperationError(400, "非法的 Bundle ID 格式")
  }
  const def = getPermDefinition(perm)
  if (!def.canSelfRequest) {
    throw new PublicOperationError(
      400,
      `「${def.fullTitle}」清除后无法由应用自行重新申请，请到系统设置手动管理`
    )
  }
  const ok = await runTccutil(["reset", def.tccutilName, bundleId])
  if (!ok) {
    throw new PublicOperationError(
      500,
      "tccutil 清除失败，可能需要管理员权限或先退出该应用"
    )
  }
  return { message: `已清除 ${def.fullTitle} 记录，刷新前以黄色标出` }
}

export const resetAllPermissionsAction = async (
  bundleId: string
): Promise<{ message: string }> => {
  assertMacOsPermissions()
  if (!isValidBundleId(bundleId)) {
    throw new PublicOperationError(400, "非法的 Bundle ID 格式")
  }
  const ok = await runTccutil(["reset", "All", bundleId])
  if (!ok) {
    throw new PublicOperationError(
      500,
      "tccutil reset All 失败，可能需要管理员权限或先退出该应用"
    )
  }
  return { message: "已重置该应用全部 TCC 记录，刷新后核实最新状态" }
}

export const clearOutdatedBatchAction = async (
  targets: readonly ClearOutdatedTarget[]
): Promise<ClearOutdatedPermissionsResponse> => {
  assertMacOsPermissions()
  const cleared: ClearOutdatedTarget[] = []
  const failed: { perm: PermId; bundleId: string; reason: string }[] = []

  for (const target of targets) {
    const def = getPermDefinition(target.perm)
    if (!def.canSelfRequest) {
      failed.push({
        ...target,
        reason: "需手动在系统设置添加，已跳过",
      })
      continue
    }
    if (!isValidBundleId(target.bundleId)) {
      failed.push({ ...target, reason: "非法的 Bundle ID" })
      continue
    }
    const ok = await runTccutil(["reset", def.tccutilName, target.bundleId])
    if (ok) {
      cleared.push(target)
    } else {
      failed.push({ ...target, reason: "tccutil 执行失败" })
    }
  }

  return {
    cleared,
    failed,
    message:
      cleared.length > 0
        ? `已清除 ${cleared.length} 条失效记录，刷新前以黄色标出`
        : "没有可清除的失效记录",
  }
}

const findIcnsPath = async (appPath: string): Promise<string | null> => {
  const contentsDir = path.join(appPath, "Contents")
  const resourcesDir = path.join(contentsDir, "Resources")
  if (!existsSync(resourcesDir)) return null

  const plistPath = path.join(contentsDir, "Info.plist")
  if (existsSync(plistPath)) {
    try {
      const { stdout } = await execFileAsync(
        "/usr/bin/plutil",
        ["-convert", "json", "-o", "-", plistPath],
        { timeout: 2_000 }
      )
      const info = JSON.parse(stdout) as Record<string, unknown>
      const rawIcon =
        typeof info.CFBundleIconFile === "string" ? info.CFBundleIconFile : ""
      if (rawIcon) {
        const candidateName = rawIcon.endsWith(".icns")
          ? rawIcon
          : `${rawIcon}.icns`
        const candidate = path.join(resourcesDir, candidateName)
        if (existsSync(candidate)) return candidate
      }
    } catch {
      // 回落枚举 Resources/*.icns
    }
  }

  try {
    const { readdirSync } = await import("node:fs")
    const icns = readdirSync(resourcesDir).find((name) =>
      name.endsWith(".icns")
    )
    return icns ? path.join(resourcesDir, icns) : null
  } catch {
    return null
  }
}

/** 仅允许读取标准应用目录下的 .app 图标并转成缓存 PNG。 */
export const resolveAppIconPngPath = async (
  rawAppPath: string
): Promise<string | null> => {
  if (process.platform !== "darwin") return null
  const resolved = path.resolve(rawAppPath)
  if (!resolved.endsWith(".app") || !existsSync(resolved)) return null

  let realAppPath: string
  try {
    realAppPath = realpathSync(resolved)
  } catch {
    return null
  }

  const allowedRoots = getAppScanRoots().map((root) => {
    try {
      return realpathSync(root)
    } catch {
      return path.resolve(root)
    }
  })
  if (
    !allowedRoots.some(
      (root) =>
        realAppPath === root || realAppPath.startsWith(`${root}${path.sep}`)
    )
  ) {
    return null
  }

  const icnsPath = await findIcnsPath(realAppPath)
  if (!icnsPath) return null

  mkdirSync(ICON_CACHE_DIR, { recursive: true })
  const key = Buffer.from(realAppPath).toString("base64url")
  const outPng = path.join(ICON_CACHE_DIR, `${key}.png`)
  try {
    if (existsSync(outPng)) {
      if (statSync(outPng).mtimeMs >= statSync(icnsPath).mtimeMs) {
        return outPng
      }
    }
    await execFileAsync(
      "/usr/bin/sips",
      ["-s", "format", "png", "-z", "64", "64", icnsPath, "--out", outPng],
      { timeout: 5_000 }
    )
    return existsSync(outPng) ? outPng : null
  } catch {
    return null
  }
}
