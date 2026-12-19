import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import type {
  CliSearchResponse,
  FreewindFsIndexClient,
} from "@server/fs-index/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { isAllowedCleanupTarget } from "./rules"
import {
  clearCleanupSizeCache,
  executeCleanup,
  measureCleanupSizes,
  scanCleanup,
} from "./service"

const makeFakeFsIndex = (
  itemsByKeyword: Record<string, string[]>
): FreewindFsIndexClient =>
  ({
    status: async () => ({
      ready: true,
      data_dir: "/tmp/idx",
      index_path: "/tmp/idx/index.fsidx",
      config_path: "/tmp/idx/config.toml",
      platform: "macos",
      built_at_ms: 1700000000000,
      updated_at_ms: 1700000001000,
      roots: ["/"],
      dir_count: 10,
      file_count: 20,
      total_size: 1024,
      total_allocated_size: 4096,
      index_size_bytes: 512,
      incremental_capable: true,
      incremental_reason: null,
      skipped_count: 0,
      skipped_paths: [],
    }),
    search: async (options: {
      keyword?: string
    }): Promise<CliSearchResponse> => {
      const paths = options.keyword
        ? (itemsByKeyword[options.keyword] ?? [])
        : []
      return {
        roots: ["/"],
        keyword: options.keyword ?? null,
        mode: "exact",
        items: paths.map((p) => ({
          path: p,
          name: path.basename(p),
          kind: "file" as const,
          size: 100,
          allocated_size: 4096,
          mtime_ms: 1700000000000,
          hidden: false,
        })),
        total_matches: paths.length,
        limit: 0,
        offset: 0,
        truncated: false,
        indexed_at_ms: 1700000001000,
        elapsed_ms: 1,
      }
    },
  }) as unknown as FreewindFsIndexClient

describe("cleanup rules & service", () => {
  let homeDir: string

  beforeEach(() => {
    homeDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-cleanup-test-"))
    clearCleanupSizeCache()
  })

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true })
    clearCleanupSizeCache()
  })

  it("refuses protected directories and unverified target directories", () => {
    const plainTarget = path.join(homeDir, "workspace", "notes", "target")
    mkdirSync(plainTarget, { recursive: true })
    mkdirSync(path.join(homeDir, ".ssh"), { recursive: true })

    expect(isAllowedCleanupTarget("/", homeDir).allowed).toBe(false)
    expect(isAllowedCleanupTarget(homeDir, homeDir).allowed).toBe(false)
    expect(
      isAllowedCleanupTarget(path.join(homeDir, "Downloads"), homeDir).allowed
    ).toBe(false)
    expect(
      isAllowedCleanupTarget(path.join(homeDir, ".ssh", "id_rsa"), homeDir)
        .allowed
    ).toBe(false)
    expect(
      isAllowedCleanupTarget(
        path.join(homeDir, ".freewind-fs-index", "index.fsidx"),
        homeDir
      ).allowed
    ).toBe(false)
    expect(isAllowedCleanupTarget(plainTarget, homeDir).allowed).toBe(false)

    // 同级存在 Cargo.toml 后才允许清理 target
    writeFileSync(path.join(homeDir, "workspace", "notes", "Cargo.toml"), "")
    expect(isAllowedCleanupTarget(plainTarget, homeDir).allowed).toBe(true)
  })

  it("scans and categorizes project artifacts and Library/Caches via fs-index", async () => {
    const rustProj = path.join(homeDir, "workspace", "demo-rs")
    mkdirSync(path.join(rustProj, "target"), { recursive: true })
    writeFileSync(path.join(rustProj, "Cargo.toml"), "[package]\nname='demo'")

    const mvnProj = path.join(homeDir, "workspace", "demo-java")
    mkdirSync(path.join(mvnProj, "target"), { recursive: true })
    writeFileSync(path.join(mvnProj, "pom.xml"), "<project/>")

    const nodeProj = path.join(homeDir, "workspace", "demo-web")
    mkdirSync(path.join(nodeProj, "node_modules"), { recursive: true })
    mkdirSync(path.join(nodeProj, "dist"), { recursive: true })
    writeFileSync(path.join(nodeProj, "package.json"), "{}")

    const cachesRoot = path.join(homeDir, "Library", "Caches")
    mkdirSync(path.join(cachesRoot, "pnpm"), { recursive: true })
    mkdirSync(path.join(cachesRoot, "foo-updater"), { recursive: true })
    mkdirSync(path.join(cachesRoot, "JetBrains"), { recursive: true })
    mkdirSync(path.join(cachesRoot, "CloudKit"), { recursive: true })

    const fakeFsIndex = makeFakeFsIndex({
      "Cargo.toml": [path.join(rustProj, "Cargo.toml")],
      "pom.xml": [path.join(mvnProj, "pom.xml")],
      "package.json": [path.join(nodeProj, "package.json")],
    })

    // 默认 index 模式：只返回 fs-index 找到的项目产物，不扫描 Library/Caches
    const indexOnly = await scanCleanup({ fsIndex: fakeFsIndex, homeDir })
    const indexByPath = new Map(
      indexOnly.items.map((item) => [item.path, item])
    )
    expect(indexOnly.mode).toBe("index")
    expect(indexByPath.get(path.join(rustProj, "target"))?.category).toBe(
      "rust"
    )
    expect(indexByPath.has(path.join(cachesRoot, "pnpm"))).toBe(false)
    expect(indexByPath.has(path.join(cachesRoot, "JetBrains"))).toBe(false)
    expect(
      indexOnly.categories.find((c) => c.id === "app-caches")?.discovered
    ).toBe(false)
    expect(indexOnly.categories.find((c) => c.id === "rust")?.discovered).toBe(
      true
    )

    // full 模式：在 fs-index 基础上补充扫描 Library/Caches 一级目录
    const res = await scanCleanup({
      mode: "full",
      fsIndex: fakeFsIndex,
      homeDir,
    })
    const byPath = new Map(res.items.map((item) => [item.path, item]))
    expect(res.mode).toBe("full")

    expect(byPath.get(path.join(rustProj, "target"))?.category).toBe("rust")
    expect(byPath.get(path.join(mvnProj, "target"))?.category).toBe("jvm")
    expect(byPath.get(path.join(nodeProj, "node_modules"))?.category).toBe(
      "node"
    )
    expect(byPath.get(path.join(nodeProj, "dist"))?.recommended).toBe(false)
    expect(byPath.get(path.join(cachesRoot, "pnpm"))?.category).toBe(
      "package-caches"
    )
    expect(byPath.get(path.join(cachesRoot, "foo-updater"))?.category).toBe(
      "updaters"
    )
    expect(byPath.get(path.join(cachesRoot, "JetBrains"))?.category).toBe(
      "app-caches"
    )
    expect(byPath.get(path.join(cachesRoot, "JetBrains"))?.riskLevel).toBe(
      "medium"
    )
    expect(byPath.has(path.join(cachesRoot, "CloudKit"))).toBe(false)
  })

  it("measures allowed targets and refuses invalid paths", async () => {
    const rustProj = path.join(homeDir, "workspace", "sized-rs")
    const targetDir = path.join(rustProj, "target")
    mkdirSync(targetDir, { recursive: true })
    writeFileSync(path.join(rustProj, "Cargo.toml"), "")
    writeFileSync(path.join(targetDir, "artifact.bin"), "x".repeat(4096))

    const invalidPath = path.join(homeDir, "random-dir")
    mkdirSync(invalidPath, { recursive: true })

    const entries = await measureCleanupSizes([targetDir, invalidPath], {
      homeDir,
      force: true,
    })
    const byPath = new Map(entries.map((entry) => [entry.path, entry]))

    expect(byPath.get(targetDir)?.status).toBe("ok")
    expect(byPath.get(targetDir)?.sizeBytes ?? 0).toBeGreaterThan(0)
    expect(byPath.get(invalidPath)?.status).toBe("error")
  })

  it("permanently deletes allowed directories and refuses symlinks and all-failure runs", async () => {
    const rustProj = path.join(homeDir, "workspace", "clean-rs")
    const targetDir = path.join(rustProj, "target")
    mkdirSync(targetDir, { recursive: true })
    writeFileSync(path.join(rustProj, "Cargo.toml"), "")
    writeFileSync(path.join(targetDir, "blob"), "data")

    const realOutside = path.join(homeDir, "keep-me")
    mkdirSync(realOutside, { recursive: true })
    const linkProj = path.join(homeDir, "workspace", "link-rs")
    const linkTarget = path.join(linkProj, "target")
    mkdirSync(linkProj, { recursive: true })
    writeFileSync(path.join(linkProj, "Cargo.toml"), "")
    symlinkSync(realOutside, linkTarget)

    // 混合：合法目录成功 + 符号链接拒绝 -> partial
    const partial = await executeCleanup({
      paths: [targetDir, linkTarget],
      mode: "permanent",
      homeDir,
    })
    expect(partial.partial).toBe(true)
    expect(partial.result.completed).toEqual([targetDir])
    expect(partial.result.failed).toHaveLength(1)
    expect(existsSync(targetDir)).toBe(false)
    expect(existsSync(realOutside)).toBe(true)

    // 全部失败时必须抛错，不能把任务误报成 done
    await expect(
      executeCleanup({
        paths: [path.join(homeDir, "Downloads")],
        mode: "permanent",
        homeDir,
      })
    ).rejects.toThrow()
  })
})
