import { execFile } from "node:child_process"
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  renameSync,
  rmSync,
} from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { resolveCliBin } from "./cli"

const defaultTrashDir = (): string =>
  process.platform === "linux"
    ? path.join(homedir(), ".local", "share", "Trash", "files")
    : path.join(homedir(), ".Trash")

export const resolveTrashDir = (override?: string): string => {
  const candidate = override?.trim() || process.env.HOSTDECK_TRASH_DIR?.trim()
  return candidate ? path.resolve(candidate) : defaultTrashDir()
}

const run = (command: string, args: string[]): Promise<void> =>
  new Promise((resolve, reject) => {
    execFile(resolveCliBin(command), args, { timeout: 10_000 }, (error) => {
      if (error) {
        reject(error)
        return
      }
      resolve()
    })
  })

const assertExists = (target: string): void => {
  if (!path.isAbsolute(target)) {
    throw new Error("路径必须是绝对路径")
  }
  if (!existsSync(target)) {
    throw new Error(`路径不存在：${target}`)
  }
}

/** 在访达中定位该文件或目录。 */
export const revealInFinder = async (target: string): Promise<string> => {
  assertExists(target)
  if (process.platform !== "darwin") {
    throw new Error("当前系统不是 macOS，不支持在访达中显示")
  }
  await run("/usr/bin/open", ["-R", target])
  return `已在访达中显示：${target}`
}

/** 移到废纸篓并返回废纸篓目标路径（同名时追加时间戳，避免覆盖；跨卷移动时自动复制后移除源路径）。 */
export const moveToTrashWithDest = async (
  target: string,
  options?: { trashDir?: string }
): Promise<{ dest: string; message: string }> => {
  assertExists(target)
  const trashDir = resolveTrashDir(options?.trashDir)
  if (target.startsWith(`${trashDir}${path.sep}`) || target === trashDir) {
    throw new Error("该路径已在废纸篓中")
  }
  mkdirSync(trashDir, { recursive: true })
  const baseName = path.basename(target)
  let destination = path.join(trashDir, baseName)
  if (existsSync(destination)) {
    const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)
    const suffix = Math.random().toString(16).slice(2, 6)
    destination = path.join(trashDir, `${stamp}-${suffix}-${baseName}`)
  }
  const info = lstatSync(target)
  const isDirectory = info.isDirectory()
  try {
    renameSync(target, destination)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code !== "EXDEV") throw error
    cpSync(target, destination, {
      recursive: isDirectory,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    })
    rmSync(target, { recursive: isDirectory, force: false })
  }
  return {
    dest: destination,
    message: `已移到废纸篓：${target}${isDirectory ? "（目录）" : ""}`,
  }
}

/** 移到废纸篓（同名时追加时间戳，避免覆盖；跨卷移动时自动复制后移除源路径）。 */
export const moveToTrash = async (
  target: string,
  options?: { trashDir?: string }
): Promise<string> => (await moveToTrashWithDest(target, options)).message

/** 从废纸篓恢复到原始路径。 */
export const restoreFromTrash = async (
  trashPath: string,
  sourcePath: string,
  options?: { trashDir?: string }
): Promise<void> => {
  if (!path.isAbsolute(trashPath) || !path.isAbsolute(sourcePath)) {
    throw new Error("路径必须是绝对路径")
  }
  const trashDir = resolveTrashDir(options?.trashDir)
  const cleanTrash = path.resolve(trashPath)
  const cleanSource = path.resolve(sourcePath)
  if (!cleanTrash.startsWith(`${trashDir}${path.sep}`)) {
    throw new Error("源路径不在废纸篓中")
  }
  if (
    cleanSource === trashDir ||
    cleanSource.startsWith(`${trashDir}${path.sep}`)
  ) {
    throw new Error("目标路径不能位于废纸篓中")
  }
  if (!existsSync(cleanTrash)) {
    throw new Error(`废纸篓中未找到文件：${cleanTrash}`)
  }
  if (existsSync(cleanSource)) {
    throw new Error(`目标路径已存在：${cleanSource}`)
  }
  mkdirSync(path.dirname(cleanSource), { recursive: true })
  const info = lstatSync(cleanTrash)
  const isDirectory = info.isDirectory()
  try {
    renameSync(cleanTrash, cleanSource)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code !== "EXDEV") throw error
    cpSync(cleanTrash, cleanSource, {
      recursive: isDirectory,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    })
    rmSync(cleanTrash, { recursive: isDirectory, force: false })
  }
}
