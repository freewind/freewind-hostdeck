import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type { StoreStorageStatus } from "@shared/api-contract"

const FREE_SPACE_HEADROOM_BYTES = 64 * 1024 * 1024

/** 把路径片段规整为 vfat 兼容的安全 ASCII 名称（无空格/冒号/特殊字符）。 */
export const sanitizePathSegment = (raw: string): string => {
  const cleaned = raw
    .trim()
    .replaceAll(/[^A-Za-z0-9._-]+/g, "-")
    .replaceAll(/\.{2,}/g, ".")
    .replace(/^[.-]+|[.-]+$/g, "")
  return cleaned || "item"
}

/** 构造相对仓库根目录的制品路径：<appId>/<platform>-<arch>/<build>-<version>-<filename> */
export const buildArtifactRelativePath = (input: {
  appId: string
  platform: string
  arch: string
  version: string
  buildCode: number
  filename: string
}): string => {
  const appDir = sanitizePathSegment(input.appId)
  const targetDir = `${sanitizePathSegment(input.platform)}-${sanitizePathSegment(input.arch)}`
  const ext = path.extname(input.filename)
  const base = sanitizePathSegment(path.basename(input.filename, ext))
  const safeExt = ext.replaceAll(/[^A-Za-z0-9.]+/g, "").toLowerCase()
  const ver = sanitizePathSegment(input.version)
  const fileName = `${input.buildCode}-${ver}-${base}${safeExt}`
  return path.posix.join(appDir, targetDir, fileName)
}

/** 防路径穿越：解析制品绝对路径并确保落在 storageDir 内。 */
export const resolveArtifactAbsPath = (
  storageDir: string,
  relativePath: string
): string => {
  const root = path.resolve(storageDir)
  const abs = path.resolve(root, relativePath)
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
  if (!abs.startsWith(prefix)) {
    throw new PublicOperationError(400, "制品路径越界，已拒绝访问")
  }
  return abs
}

const readLinuxMountPoints = (): Set<string> | null => {
  if (process.platform !== "linux") return null
  const content = fs.readFileSync("/proc/mounts", "utf8")
  const points = new Set<string>()
  for (const line of content.split("\n")) {
    const cols = line.trim().split(/\s+/)
    if (cols.length >= 2 && cols[1]) {
      points.add(cols[1].replaceAll("\\040", " "))
    }
  }
  return points
}

/**
 * 若目标路径位于 /mnt/<vol> 或 /media/<vol> 下，核实对应挂载点确实在 /proc/mounts 中，
 * 防止外接盘未挂载（fstab nofail）时把大安装包误写爆根分区。
 */
const checkExpectedMount = (
  targetDir: string
): {
  mounted: boolean
  mountPoint: string | null
} => {
  const normalized = path.resolve(targetDir)
  const match = /^\/(mnt|media)\/([^/]+)(?:\/|$)/.exec(normalized)
  if (!match) return { mounted: true, mountPoint: null }
  const mountPoint = `/${match[1]}/${match[2]}`
  const mountPoints = readLinuxMountPoints()
  if (!mountPoints) return { mounted: true, mountPoint }
  return { mounted: mountPoints.has(mountPoint), mountPoint }
}

const findExistingAncestor = (targetDir: string): string => {
  let cursor = path.resolve(targetDir)
  for (;;) {
    if (fs.existsSync(cursor)) return cursor
    const parent = path.dirname(cursor)
    if (parent === cursor) return cursor
    cursor = parent
  }
}

export const inspectStorageStatus = (
  storageDir: string
): StoreStorageStatus => {
  const trimmed = storageDir.trim()
  if (!trimmed) {
    return {
      storageDir: "",
      exists: false,
      writable: false,
      mounted: false,
      freeBytes: null,
      totalBytes: null,
      message: "尚未配置制品存储目录",
    }
  }
  const absDir = path.resolve(trimmed)
  const { mounted, mountPoint } = checkExpectedMount(absDir)
  if (!mounted) {
    return {
      storageDir: absDir,
      exists: false,
      writable: false,
      mounted: false,
      freeBytes: null,
      totalBytes: null,
      message: `挂载点 ${mountPoint ?? absDir} 当前未挂载，已拒绝写入以防撑爆根分区`,
    }
  }
  const exists = fs.existsSync(absDir)
  const probeDir = exists ? absDir : findExistingAncestor(absDir)
  let writable = false
  try {
    fs.accessSync(probeDir, fs.constants.W_OK)
    writable = true
  } catch {
    writable = false
  }
  let freeBytes: number | null = null
  let totalBytes: number | null = null
  try {
    const stat = fs.statfsSync(probeDir)
    freeBytes = Number(stat.bavail) * Number(stat.bsize)
    totalBytes = Number(stat.blocks) * Number(stat.bsize)
  } catch {
    // 忽略 statfs 不支持的极端文件系统
  }
  const message = !writable
    ? `目录不可写：${probeDir}`
    : freeBytes !== null && freeBytes < FREE_SPACE_HEADROOM_BYTES
      ? "磁盘剩余空间不足 64 MB"
      : null
  return {
    storageDir: absDir,
    exists,
    writable,
    mounted: true,
    freeBytes,
    totalBytes,
    message,
  }
}

export const assertStorageWritable = (
  storageDir: string
): StoreStorageStatus => {
  const status = inspectStorageStatus(storageDir)
  if (!status.storageDir) {
    throw new PublicOperationError(400, "尚未配置制品存储目录")
  }
  if (!status.mounted) {
    throw new PublicOperationError(
      409,
      status.message ?? "目标磁盘未挂载，已拒绝写入"
    )
  }
  if (!status.writable) {
    throw new PublicOperationError(
      409,
      status.message ?? `存储目录不可写：${status.storageDir}`
    )
  }
  if (
    status.freeBytes !== null &&
    status.freeBytes < FREE_SPACE_HEADROOM_BYTES
  ) {
    throw new PublicOperationError(409, "目标磁盘剩余空间不足 64 MB")
  }
  return status
}

export const writeArtifactStreamAtomically = async (input: {
  storageDir: string
  relativePath: string
  body: ReadableStream<Uint8Array>
  expectedSha256?: string
}): Promise<{ absPath: string; sizeBytes: number; sha256: string }> => {
  assertStorageWritable(input.storageDir)
  const absPath = resolveArtifactAbsPath(input.storageDir, input.relativePath)
  const dir = path.dirname(absPath)
  await fsp.mkdir(dir, { recursive: true })
  const tempPath = path.join(dir, `.upload-${randomUUID()}.tmp`)
  const hash = createHash("sha256")
  let sizeBytes = 0

  try {
    const writable = fs.createWriteStream(tempPath)
    const readable = Readable.fromWeb(
      input.body as Parameters<typeof Readable.fromWeb>[0]
    )
    readable.on("data", (chunk: Buffer) => {
      sizeBytes += chunk.length
      hash.update(chunk)
    })
    await pipeline(readable, writable)
    if (sizeBytes === 0) {
      throw new PublicOperationError(400, "上传的制品内容为空")
    }
    const sha256 = hash.digest("hex")
    const expected = input.expectedSha256?.trim().toLowerCase()
    if (expected && sha256 !== expected) {
      throw new PublicOperationError(
        400,
        `SHA-256 校验失败（期望 ${expected.slice(0, 12)}…，实得 ${sha256.slice(0, 12)}…）`
      )
    }
    await fsp.rename(tempPath, absPath)
    return { absPath, sizeBytes, sha256 }
  } catch (error) {
    await fsp.rm(tempPath, { force: true }).catch(() => {})
    throw error
  }
}

export const removeArtifactFile = async (
  storageDir: string,
  relativePath: string
): Promise<void> => {
  if (!storageDir.trim() || !relativePath.trim()) return
  const absPath = resolveArtifactAbsPath(storageDir, relativePath)
  try {
    await fsp.rm(absPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`清理安装包文件失败（${absPath}）：${detail}`, {
      tag: "store",
    })
    throw error
  }
}
