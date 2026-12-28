import fs from "node:fs"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import type {
  SoftwareRepoItem,
  SoftwareRepoOverview,
  SoftwareRepoPlatform,
} from "@shared/api-contract"

export const DEFAULT_SOFTWARE_REPO_DIR = "/mnt/1T-soft/software"

export const resolveSoftwareRepoRoot = (overrideDir?: string): string => {
  const configured =
    overrideDir?.trim() || process.env.SOFTWARE_REPO_DIR?.trim()
  return configured || DEFAULT_SOFTWARE_REPO_DIR
}

type PlatformMeta = {
  key: string
  label: string
  description: string
}

const KNOWN_PLATFORMS: readonly PlatformMeta[] = [
  {
    key: "macos",
    label: "macOS 通用",
    description:
      "Universal 安装包，适用于所有 Mac（mac-air、9700x、mac-mini-2018）",
  },
  {
    key: "macos-arm64",
    label: "macOS arm64",
    description: "Apple Silicon（M 系列，如 mac-air）",
  },
  {
    key: "macos-x64",
    label: "macOS x64",
    description: "Intel / x86_64（如 9700x、mac-mini-2018）",
  },
  {
    key: "linux-x64",
    label: "Linux x64",
    description: "Debian / Ubuntu / Linux 桌面（如 debian-e3）",
  },
  {
    key: "windows-x64",
    label: "Windows x64",
    description: "64 位 Windows PC",
  },
  {
    key: "android",
    label: "Android",
    description: "安卓手机 APK（含 Shizuku 与 google-suite）",
  },
]

const PLATFORM_META_BY_KEY = new Map(
  KNOWN_PLATFORMS.map((meta, index) => [meta.key, { meta, order: index }])
)

const isSkippedFile = (name: string): boolean =>
  name.startsWith(".") || name.endsWith(".part")

const collectPlatformItems = (
  platformDir: string,
  platformKey: string,
  subGroup = ""
): SoftwareRepoItem[] => {
  const entries = fs.readdirSync(platformDir, { withFileTypes: true })
  const items: SoftwareRepoItem[] = []
  const subDirs: string[] = []

  for (const entry of entries) {
    if (isSkippedFile(entry.name)) continue
    const absPath = path.join(platformDir, entry.name)
    if (entry.isDirectory()) {
      subDirs.push(entry.name)
      continue
    }
    if (!entry.isFile()) continue
    const stat = fs.statSync(absPath)
    const relativePath = subGroup
      ? `${platformKey}/${subGroup}/${entry.name}`
      : `${platformKey}/${entry.name}`
    items.push({
      name: entry.name,
      relativePath,
      group: subGroup,
      sizeBytes: stat.size,
      modifiedAt: Math.floor(stat.mtimeMs),
    })
  }

  items.sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  )

  for (const dirName of subDirs.sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" })
  )) {
    const nextGroup = subGroup ? `${subGroup}/${dirName}` : dirName
    items.push(
      ...collectPlatformItems(
        path.join(platformDir, dirName),
        platformKey,
        nextGroup
      )
    )
  }

  return items
}

/** 扫描软件仓库根目录，按平台目录汇总安装包清单；目录未挂载时如实返回 available=false。 */
export const scanSoftwareRepo = (
  overrideDir?: string
): SoftwareRepoOverview => {
  const rootDir = resolveSoftwareRepoRoot(overrideDir)
  if (!fs.existsSync(rootDir)) {
    return {
      rootDir,
      available: false,
      message: `当前主机未找到软件仓库目录 ${rootDir}，请切换到已挂载 1T-A 的主机（如 router）查看`,
      totalFiles: 0,
      totalBytes: 0,
      hasSha256Sums: false,
      platforms: [],
    }
  }

  let rootEntries: fs.Dirent[]
  try {
    rootEntries = fs.readdirSync(rootDir, { withFileTypes: true })
  } catch (error) {
    return {
      rootDir,
      available: false,
      message: `无法读取软件仓库目录 ${rootDir}：${error instanceof Error ? error.message : String(error)}`,
      totalFiles: 0,
      totalBytes: 0,
      hasSha256Sums: false,
      platforms: [],
    }
  }

  const hasSha256Sums = rootEntries.some(
    (entry) => entry.isFile() && entry.name === "SHA256SUMS"
  )

  const dirNames = rootEntries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)

  dirNames.sort((a, b) => {
    const oa = PLATFORM_META_BY_KEY.get(a)?.order ?? Number.MAX_SAFE_INTEGER
    const ob = PLATFORM_META_BY_KEY.get(b)?.order ?? Number.MAX_SAFE_INTEGER
    if (oa !== ob) return oa - ob
    return a.localeCompare(b, "en", { sensitivity: "base" })
  })

  const platforms: SoftwareRepoPlatform[] = dirNames.map((key) => {
    const meta = PLATFORM_META_BY_KEY.get(key)?.meta
    const items = collectPlatformItems(path.join(rootDir, key), key)
    const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0)
    return {
      key,
      label: meta?.label ?? key,
      description: meta?.description ?? key,
      fileCount: items.length,
      totalBytes,
      items,
    }
  })

  return {
    rootDir,
    available: true,
    message: null,
    totalFiles: platforms.reduce((sum, p) => sum + p.fileCount, 0),
    totalBytes: platforms.reduce((sum, p) => sum + p.totalBytes, 0),
    hasSha256Sums,
    platforms,
  }
}

/** 校验并解析软件仓库下载目标绝对路径，防止路径穿越和符号链接逃逸。 */
export const resolveSoftwareRepoFilePath = (
  relativePath: string,
  overrideDir?: string
): { absPath: string; filename: string; sizeBytes: number } => {
  const rootDir = resolveSoftwareRepoRoot(overrideDir)
  if (!fs.existsSync(rootDir)) {
    throw new PublicOperationError(404, `软件仓库目录不存在：${rootDir}`)
  }

  const normalizedRel = relativePath.trim().replaceAll("\\", "/")
  if (
    !normalizedRel ||
    normalizedRel.startsWith("/") ||
    normalizedRel.includes("\0")
  ) {
    throw new PublicOperationError(400, "非法的软件仓库文件路径")
  }

  const segments = normalizedRel.split("/")
  if (segments.some((seg) => !seg || seg === "." || seg === "..")) {
    throw new PublicOperationError(400, "非法的软件仓库文件路径")
  }

  const rootReal = fs.realpathSync(rootDir)
  const candidate = path.resolve(rootReal, normalizedRel)
  if (!candidate.startsWith(`${rootReal}${path.sep}`)) {
    throw new PublicOperationError(400, "禁止访问仓库目录以外的文件")
  }
  if (!fs.existsSync(candidate)) {
    throw new PublicOperationError(404, "文件不存在")
  }
  const targetReal = fs.realpathSync(candidate)
  if (!targetReal.startsWith(`${rootReal}${path.sep}`)) {
    throw new PublicOperationError(
      400,
      "禁止通过符号链接访问仓库目录以外的文件"
    )
  }
  const stat = fs.statSync(targetReal)
  if (!stat.isFile()) {
    throw new PublicOperationError(400, "目标不是可下载文件")
  }

  return {
    absPath: targetReal,
    filename: path.basename(targetReal),
    sizeBytes: stat.size,
  }
}
