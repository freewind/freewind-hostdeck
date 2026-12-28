import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { resolveSoftwareRepoFilePath, scanSoftwareRepo } from "./service"

const tempDirs: string[] = []

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-soft-repo-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe("software-repo service", () => {
  it("目录不存在时返回 available=false", () => {
    const missing = path.join(os.tmpdir(), "hostdeck-soft-repo-missing-dir")
    const result = scanSoftwareRepo(missing)
    expect(result.available).toBe(false)
    expect(result.platforms).toEqual([])
    expect(result.totalFiles).toBe(0)
  })

  it("按平台顺序汇总文件、支持嵌套分组并忽略隐藏/临时文件", () => {
    const root = makeTempDir()
    fs.mkdirSync(path.join(root, "android", "google-suite"), {
      recursive: true,
    })
    fs.mkdirSync(path.join(root, "macos"), { recursive: true })
    fs.writeFileSync(path.join(root, "SHA256SUMS"), "abc  macos/a.dmg\n")
    fs.writeFileSync(path.join(root, "macos", "Chrome.dmg"), "1234")
    fs.writeFileSync(path.join(root, "macos", "temp.dmg.part"), "partial")
    fs.writeFileSync(path.join(root, "macos", ".DS_Store"), "junk")
    fs.writeFileSync(path.join(root, "android", "Shizuku.apk"), "123456")
    fs.writeFileSync(
      path.join(root, "android", "google-suite", "AuroraStore.apk"),
      "12"
    )

    const result = scanSoftwareRepo(root)
    expect(result.available).toBe(true)
    expect(result.hasSha256Sums).toBe(true)
    expect(result.totalFiles).toBe(3)
    expect(result.totalBytes).toBe(12)
    expect(result.platforms.map((p) => p.key)).toEqual(["macos", "android"])
    expect(result.platforms[1]?.items).toMatchObject([
      {
        name: "Shizuku.apk",
        relativePath: "android/Shizuku.apk",
        group: "",
        sizeBytes: 6,
      },
      {
        name: "AuroraStore.apk",
        relativePath: "android/google-suite/AuroraStore.apk",
        group: "google-suite",
        sizeBytes: 2,
      },
    ])
  })

  it("拦截路径穿越并允许仓库内合法文件", () => {
    const root = makeTempDir()
    fs.mkdirSync(path.join(root, "android"), { recursive: true })
    const file = path.join(root, "android", "app.apk")
    fs.writeFileSync(file, "apkdata")

    expect(resolveSoftwareRepoFilePath("android/app.apk", root)).toMatchObject({
      filename: "app.apk",
      sizeBytes: 7,
    })
    expect(() => resolveSoftwareRepoFilePath("../secret", root)).toThrow()
    expect(() => resolveSoftwareRepoFilePath("/etc/passwd", root)).toThrow()
    expect(() =>
      resolveSoftwareRepoFilePath("android/../android/app.apk", root)
    ).toThrow()
  })
})
