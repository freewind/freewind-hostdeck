import { describe, expect, it } from "vitest"
import { findToolDefinition, TOOL_CATALOG } from "./catalog"
import {
  buildInstallSpec,
  detectPackageManager,
  extractVersionLine,
} from "./service"

describe("tools catalog & helpers", () => {
  it("工具清单 ID 唯一且包含常用与项目依赖工具", () => {
    const ids = TOOL_CATALOG.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(findToolDefinition("fd")?.usedByProject).toBe(false)
    expect(findToolDefinition("rg")?.usedByProject).toBe(false)
    expect(findToolDefinition("freewind-fs-index")?.usedByProject).toBe(true)
    expect(findToolDefinition("ffmpeg")?.usedByProject).toBe(true)
    expect(findToolDefinition("ffprobe")?.usedByProject).toBe(true)
  })

  it("按平台探测包管理器", () => {
    expect(
      detectPackageManager("darwin", (cmd) =>
        cmd === "brew" ? "/opt/homebrew/bin/brew" : null
      )
    ).toBe("brew")
    expect(detectPackageManager("darwin", () => null)).toBe("none")
    expect(
      detectPackageManager("linux", (cmd) =>
        cmd === "apt-get" ? "/usr/bin/apt-get" : null
      )
    ).toBe("apt")
    expect(
      detectPackageManager("linux", (cmd) =>
        cmd === "pacman" ? "/usr/bin/pacman" : null
      )
    ).toBe("pacman")
    expect(detectPackageManager("linux", () => null)).toBe("none")
  })

  it("生成安全的安装命令参数数组", () => {
    const rg = findToolDefinition("rg")
    expect(rg).toBeDefined()
    if (!rg) return

    const brewSpec = buildInstallSpec(rg, "brew", { isRoot: false })
    expect(brewSpec?.args).toEqual(["install", "ripgrep"])
    expect(brewSpec?.displayCommand).toBe("brew install ripgrep")

    const aptNonRoot = buildInstallSpec(rg, "apt", { isRoot: false })
    expect(aptNonRoot?.args.slice(-3)).toEqual(["install", "-y", "ripgrep"])
    expect(aptNonRoot?.args[0]).toBe("-n")
    expect(aptNonRoot?.displayCommand).toBe("sudo apt-get install -y ripgrep")

    const aptRoot = buildInstallSpec(rg, "apt", { isRoot: true })
    expect(aptRoot?.args).toEqual(["install", "-y", "ripgrep"])
    expect(aptRoot?.displayCommand).toBe("apt-get install -y ripgrep")

    const fsIndex = findToolDefinition("freewind-fs-index")
    expect(fsIndex).toBeDefined()
    if (fsIndex) {
      expect(buildInstallSpec(fsIndex, "brew", { isRoot: false })).toBeNull()
    }
  })

  it("从命令输出中提取简洁版本号", () => {
    expect(extractVersionLine("ripgrep 14.1.1\n-SIMD", "")).toBe("14.1.1")
    expect(extractVersionLine("fd 10.2.0", "")).toBe("10.2.0")
    expect(
      extractVersionLine("ffmpeg version 7.1 Copyright (c) 2000-2024", "")
    ).toBe("7.1")
    expect(
      extractVersionLine(
        "ffmpeg version N-122320-g38e89fe502-https://www.johnvansickle.com",
        ""
      )
    ).toBe("N-122320-g38e89fe502")
    expect(
      extractVersionLine("", "lsof version information:\n    revision: 4.91")
    ).toBe("4.91")
    expect(
      extractVersionLine(
        "eza - A modern, maintained replacement for ls\nv0.23.4 [+git]\nhttps://github.com/eza-community/eza",
        ""
      )
    ).toBe("0.23.4")
    expect(extractVersionLine("tmux 3.7a", "")).toBe("3.7a")
    expect(extractVersionLine("", "OpenSSH_9.9p1, OpenSSL 3.3.2")).toBe("3.3.2")
    expect(extractVersionLine("", "")).toBeNull()
  })
})
