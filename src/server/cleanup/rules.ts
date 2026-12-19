import { existsSync, lstatSync } from "node:fs"
import path from "node:path"
import type { CleanupCategory, CleanupRiskLevel } from "@shared/api-contract"

export type CleanupCategorySpec = {
  id: CleanupCategory
  label: string
  description: string
  riskLevel: CleanupRiskLevel
}

export const CLEANUP_CATEGORY_SPECS: readonly CleanupCategorySpec[] = [
  {
    id: "rust",
    label: "Rust 构建产物",
    description: "Cargo 项目的 target/ 编译缓存，删除后可重新 cargo build",
    riskLevel: "low",
  },
  {
    id: "node",
    label: "Node / 前端产物",
    description: "node_modules、dist、.next、.turbo 等依赖与构建目录",
    riskLevel: "low",
  },
  {
    id: "jvm",
    label: "Java / Gradle",
    description: "Gradle build/、.gradle/ 与 Maven target/ 构建产物",
    riskLevel: "low",
  },
  {
    id: "apple",
    label: "Swift / Xcode / Flutter",
    description: "Swift .build、DerivedData、Archives 与 CocoaPods 产物",
    riskLevel: "low",
  },
  {
    id: "python",
    label: "Python 环境与缓存",
    description: ".venv、venv、__pycache__、pytest/mypy/ruff 缓存",
    riskLevel: "low",
  },
  {
    id: "package-caches",
    label: "包管理与工具链缓存",
    description: "Cargo、pnpm、Yarn、npm、uv、Homebrew、Go、Playwright 等缓存",
    riskLevel: "low",
  },
  {
    id: "updaters",
    label: "更新器与迁移残留",
    description: "*-updater、ShipIt、BundleMigration 与旧版本安装包",
    riskLevel: "low",
  },
  {
    id: "app-caches",
    label: "应用与 IDE 缓存",
    description: "JetBrains、浏览器与桌面应用缓存（清理后可能需重建索引）",
    riskLevel: "medium",
  },
  {
    id: "logs-temp",
    label: "日志与临时目录",
    description: "应用日志、用户临时目录与废纸篓内容",
    riskLevel: "low",
  },
] as const

export const CLEANUP_CATEGORY_MAP = new Map<
  CleanupCategory,
  CleanupCategorySpec
>(CLEANUP_CATEGORY_SPECS.map((spec) => [spec.id, spec]))

export type ProjectArtifactRule = {
  manifest: string
  category: CleanupCategory
  dirName: string
  reason: string
  hint: string
  /** 若同级出现任一排除文件则跳过（避免把 Cargo 与 Maven target 混淆）。 */
  excludeSiblings?: readonly string[]
  /** 是否默认属于低风险可再生推荐项。 */
  recommended: boolean
}

export const PROJECT_ARTIFACT_RULES: readonly ProjectArtifactRule[] = [
  // Rust
  {
    manifest: "Cargo.toml",
    category: "rust",
    dirName: "target",
    reason: "同级存在 Cargo.toml",
    hint: "可随时重新 cargo build 生成",
    excludeSiblings: ["pom.xml"],
    recommended: true,
  },
  // Node / 前端
  {
    manifest: "package.json",
    category: "node",
    dirName: "node_modules",
    reason: "同级存在 package.json",
    hint: "可通过 pnpm/npm/yarn install 恢复",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".next",
    reason: "同级存在 package.json（Next.js 构建缓存）",
    hint: "下次 dev/build 自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".nuxt",
    reason: "同级存在 package.json（Nuxt 构建缓存）",
    hint: "下次 dev/build 自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".turbo",
    reason: "同级存在 package.json（Turborepo 缓存）",
    hint: "下次构建自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".vite",
    reason: "同级存在 package.json（Vite 缓存）",
    hint: "下次 dev/build 自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".svelte-kit",
    reason: "同级存在 package.json（SvelteKit 产物）",
    hint: "下次构建自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".astro",
    reason: "同级存在 package.json（Astro 缓存）",
    hint: "下次构建自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: ".output",
    reason: "同级存在 package.json（Nitro 输出目录）",
    hint: "下次构建自动重建",
    recommended: true,
  },
  {
    manifest: "package.json",
    category: "node",
    dirName: "dist",
    reason: "同级存在 package.json（构建输出目录）",
    hint: "下次构建自动生成（确认非手工交付产物）",
    recommended: false,
  },
  // JVM / Gradle / Maven
  {
    manifest: "build.gradle",
    category: "jvm",
    dirName: "build",
    reason: "同级存在 build.gradle",
    hint: "可重新 gradle build 生成",
    recommended: true,
  },
  {
    manifest: "build.gradle",
    category: "jvm",
    dirName: ".gradle",
    reason: "同级存在 build.gradle（项目级缓存）",
    hint: "下次 Gradle 构建自动重建",
    recommended: true,
  },
  {
    manifest: "build.gradle.kts",
    category: "jvm",
    dirName: "build",
    reason: "同级存在 build.gradle.kts",
    hint: "可重新 gradle build 生成",
    recommended: true,
  },
  {
    manifest: "build.gradle.kts",
    category: "jvm",
    dirName: ".gradle",
    reason: "同级存在 build.gradle.kts（项目级缓存）",
    hint: "下次 Gradle 构建自动重建",
    recommended: true,
  },
  {
    manifest: "pom.xml",
    category: "jvm",
    dirName: "target",
    reason: "同级存在 pom.xml（Maven 构建产物）",
    hint: "可重新 mvn package 生成",
    recommended: true,
  },
  // Apple / Swift / Flutter
  {
    manifest: "Package.swift",
    category: "apple",
    dirName: ".build",
    reason: "同级存在 Package.swift（SwiftPM 构建产物）",
    hint: "可重新 swift build 生成",
    recommended: true,
  },
  {
    manifest: "Podfile",
    category: "apple",
    dirName: "Pods",
    reason: "同级存在 Podfile（CocoaPods 依赖）",
    hint: "可通过 pod install 恢复",
    recommended: false,
  },
  {
    manifest: "pubspec.yaml",
    category: "apple",
    dirName: ".dart_tool",
    reason: "同级存在 pubspec.yaml（Dart/Flutter 工具缓存）",
    hint: "可通过 flutter pub get 恢复",
    recommended: true,
  },
  {
    manifest: "pubspec.yaml",
    category: "apple",
    dirName: "build",
    reason: "同级存在 pubspec.yaml（Flutter 构建产物）",
    hint: "可重新 flutter build 生成",
    recommended: true,
  },
  // Python
  {
    manifest: "pyproject.toml",
    category: "python",
    dirName: ".venv",
    reason: "同级存在 pyproject.toml（虚拟环境）",
    hint: "可通过 uv sync / python -m venv 恢复",
    recommended: false,
  },
  {
    manifest: "pyproject.toml",
    category: "python",
    dirName: "venv",
    reason: "同级存在 pyproject.toml（虚拟环境）",
    hint: "可重新创建虚拟环境恢复",
    recommended: false,
  },
  {
    manifest: "pyproject.toml",
    category: "python",
    dirName: ".pytest_cache",
    reason: "同级存在 pyproject.toml（pytest 缓存）",
    hint: "下次运行测试自动重建",
    recommended: true,
  },
  {
    manifest: "pyproject.toml",
    category: "python",
    dirName: ".mypy_cache",
    reason: "同级存在 pyproject.toml（mypy 缓存）",
    hint: "下次类型检查自动重建",
    recommended: true,
  },
  {
    manifest: "pyproject.toml",
    category: "python",
    dirName: ".ruff_cache",
    reason: "同级存在 pyproject.toml（ruff 缓存）",
    hint: "下次 lint 自动重建",
    recommended: true,
  },
  {
    manifest: "requirements.txt",
    category: "python",
    dirName: ".venv",
    reason: "同级存在 requirements.txt（虚拟环境）",
    hint: "可通过 pip install -r requirements.txt 恢复",
    recommended: false,
  },
  {
    manifest: "requirements.txt",
    category: "python",
    dirName: "__pycache__",
    reason: "同级存在 requirements.txt（字节码缓存）",
    hint: "下次运行 Python 自动重建",
    recommended: true,
  },
] as const

export type FixedCacheSpec = {
  /** 相对于 homeDir 的路径。 */
  relPath: string
  label: string
  category: CleanupCategory
  reason: string
  hint: string
  recommended: boolean
}

export const FIXED_CACHE_SPECS: readonly FixedCacheSpec[] = [
  // Cargo & Rust
  {
    relPath: ".cargo/registry/cache",
    label: "Cargo Crate 下载缓存",
    category: "package-caches",
    reason: "Rust 包压缩包缓存",
    hint: "再次编译时会自动按需下载",
    recommended: true,
  },
  {
    relPath: ".cargo/registry/src",
    label: "Cargo Crate 解压源码",
    category: "package-caches",
    reason: "Rust 依赖解压源码缓存",
    hint: "再次编译时会自动从索引解压",
    recommended: true,
  },
  {
    relPath: ".cargo/git/checkouts",
    label: "Cargo Git 检出缓存",
    category: "package-caches",
    reason: "Rust Git 依赖检出副本",
    hint: "再次编译时会自动重新检出",
    recommended: true,
  },
  {
    relPath: ".cargo/git/db",
    label: "Cargo Git 裸库缓存",
    category: "package-caches",
    reason: "Rust Git 依赖对象库缓存",
    hint: "再次编译时会自动重新拉取",
    recommended: true,
  },
  {
    relPath: ".rustup/downloads",
    label: "Rustup 下载临时文件",
    category: "package-caches",
    reason: "rustup 工具链下载缓存",
    hint: "安全可删",
    recommended: true,
  },
  {
    relPath: ".rustup/tmp",
    label: "Rustup 临时目录",
    category: "package-caches",
    reason: "rustup 解压临时目录",
    hint: "安全可删",
    recommended: true,
  },
  // Node / pnpm / Yarn / Bun
  {
    relPath: ".npm",
    label: "npm 全局缓存",
    category: "package-caches",
    reason: "npm 下载与元数据缓存",
    hint: "下次 npm install 自动重建",
    recommended: true,
  },
  {
    relPath: "Library/pnpm/store",
    label: "pnpm 全局内容存储",
    category: "package-caches",
    reason: "pnpm 硬链接内容寻址仓库",
    hint: "删除后已装项目仍可运行，后续安装会重新下载",
    recommended: false,
  },
  {
    relPath: ".bun/install/cache",
    label: "Bun 安装缓存",
    category: "package-caches",
    reason: "Bun 包下载缓存",
    hint: "下次 bun install 自动重建",
    recommended: true,
  },
  // Go / Gradle / Maven
  {
    relPath: "go/pkg/mod/cache",
    label: "Go 模块下载缓存",
    category: "package-caches",
    reason: "Go module 下载 zip 缓存",
    hint: "下次 go build/mod download 自动拉取",
    recommended: true,
  },
  {
    relPath: ".gradle/caches",
    label: "Gradle 全局缓存",
    category: "package-caches",
    reason: "Gradle 依赖与构建转换缓存",
    hint: "下次构建会自动重新下载",
    recommended: true,
  },
  {
    relPath: ".m2/repository",
    label: "Maven 本地仓库",
    category: "package-caches",
    reason: "Maven 依赖 jar 缓存",
    hint: "下次构建会自动重新下载",
    recommended: false,
  },
  // ~/.cache 下常见工具链缓存
  {
    relPath: ".cache/android-gradle-wrapper",
    label: "Android Gradle Wrapper 缓存",
    category: "package-caches",
    reason: "Gradle 分发包缓存",
    hint: "下次构建会自动按需下载",
    recommended: true,
  },
  {
    relPath: ".cache/uv",
    label: "uv Python 包缓存",
    category: "package-caches",
    reason: "uv wheel/源码缓存",
    hint: "下次 uv sync 自动按需下载",
    recommended: true,
  },
  {
    relPath: ".cache/zig",
    label: "Zig 编译缓存",
    category: "package-caches",
    reason: "Zig 全局编译产物缓存",
    hint: "下次 zig build 自动重建",
    recommended: true,
  },
  {
    relPath: ".cache/puppeteer",
    label: "Puppeteer 浏览器缓存",
    category: "package-caches",
    reason: "Puppeteer 下载的 Chromium 内核",
    hint: "需要时可重新安装",
    recommended: true,
  },
  {
    relPath: ".cache/nim",
    label: "Nim 缓存",
    category: "package-caches",
    reason: "Nim 编译缓存目录",
    hint: "下次编译自动重建",
    recommended: true,
  },
  {
    relPath: ".cache/chrome-devtools-mcp",
    label: "Chrome DevTools MCP 缓存",
    category: "package-caches",
    reason: "MCP 调试缓存",
    hint: "可重新生成",
    recommended: true,
  },
  {
    relPath: ".cache/pkg",
    label: "pkg 打包缓存",
    category: "package-caches",
    reason: "Node pkg 预编译二进制缓存",
    hint: "下次打包自动重新下载",
    recommended: true,
  },
  {
    relPath: ".cache/tmp",
    label: "~/.cache/tmp 临时缓存",
    category: "logs-temp",
    reason: "用户缓存临时文件",
    hint: "安全可删",
    recommended: true,
  },
  // Apple / Xcode
  {
    relPath: "Library/Developer/Xcode/DerivedData",
    label: "Xcode DerivedData",
    category: "apple",
    reason: "Xcode 编译中间产物与索引",
    hint: "下次构建会自动重建",
    recommended: true,
  },
  {
    relPath: "Library/Developer/Xcode/Archives",
    label: "Xcode Archives 历史归档",
    category: "apple",
    reason: "历史打包归档（若不再需要符号表可删）",
    hint: "删除后无法用于旧版本崩溃符号化",
    recommended: false,
  },
  {
    relPath: "Library/Developer/CoreSimulator/Caches",
    label: "CoreSimulator 缓存",
    category: "apple",
    reason: "iOS 模拟器运行时缓存",
    hint: "可重新生成",
    recommended: true,
  },
  // 日志与临时
  {
    relPath: "Library/Logs",
    label: "用户应用日志（全部）",
    category: "logs-temp",
    reason: "macOS 用户级日志目录",
    hint: "安全可删，应用会自动新建日志文件",
    recommended: true,
  },
  {
    relPath: "tmp",
    label: "~/tmp 用户临时目录",
    category: "logs-temp",
    reason: "个人临时文件目录",
    hint: "请确认其中无未保存文件",
    recommended: false,
  },
] as const

/** ~/Library/Caches 下应归入「包管理与工具链缓存」的一级目录名。 */
export const LIBRARY_CACHE_PACKAGE_NAMES = new Set([
  "pnpm",
  "Yarn",
  "Homebrew",
  "go-build",
  "org.swift.swiftpm",
  "ms-playwright",
  "electron",
  "pip",
  "uv",
  "puccinialin",
  "node-gyp",
  "deno",
  "composer",
  "CocoaPods",
  "Carthage",
  "JetBrains-Toolbox",
])

/** ~/Library/Caches 下属于更新器/迁移备份/临时崩溃报告的匹配规则。 */
export const isUpdaterCacheName = (name: string): boolean => {
  const lower = name.toLowerCase()
  return (
    lower.endsWith("-updater") ||
    lower.endsWith(".shipit") ||
    lower.includes("bundlemigration") ||
    lower === "temporaryitems" ||
    lower === "sentrycrash" ||
    lower === "quarkinstaller"
  )
}

/** 必须跳过的系统/受保护缓存目录名（避免触发 macOS TCC 或破坏系统服务）。 */
export const SKIP_LIBRARY_CACHE_NAMES = new Set([
  "CloudKit",
  "GameKit",
  "PassKit",
  "GeoServices",
  "Animoji",
  "INSTALLATION",
])

const isSubPathOrSame = (target: string, base: string): boolean => {
  const cleanTarget = path.resolve(target)
  const cleanBase = path.resolve(base)
  return (
    cleanTarget === cleanBase ||
    cleanTarget.startsWith(`${cleanBase}${path.sep}`)
  )
}

const isStrictSubPath = (target: string, base: string): boolean => {
  const cleanTarget = path.resolve(target)
  const cleanBase = path.resolve(base)
  return cleanTarget.startsWith(`${cleanBase}${path.sep}`)
}

const getProtectedRoots = (homeDir: string): string[] => [
  path.resolve("/"),
  path.resolve("/System"),
  path.resolve("/usr"),
  path.resolve("/bin"),
  path.resolve("/sbin"),
  path.resolve("/Applications"),
  path.resolve("/Library"),
  path.resolve("/private"),
  path.resolve(homeDir),
  path.resolve(homeDir, "Desktop"),
  path.resolve(homeDir, "Documents"),
  path.resolve(homeDir, "Downloads"),
  path.resolve(homeDir, "Pictures"),
  path.resolve(homeDir, "Movies"),
  path.resolve(homeDir, "Music"),
  path.resolve(homeDir, "Library"),
  path.resolve(homeDir, "Library/Keychains"),
  path.resolve(homeDir, "Library/Mail"),
  path.resolve(homeDir, "Library/Messages"),
  path.resolve(homeDir, ".ssh"),
  path.resolve(homeDir, ".gnupg"),
  path.resolve(homeDir, ".freewind-fs-index"),
]

export const ALLOWED_ARCHIVE_EXTS = new Set([
  ".zip",
  ".dmg",
  ".pkg",
  ".xip",
  ".tar",
  ".gz",
  ".tgz",
])

/**
 * 后端执行删除前的二次安全校验：绝不信任客户端传来的分类或大小。
 * 只有命中已知固定缓存、Library/Caches 子项、updater/versions 安装包，
 * 或满足「同级存在特征文件」的项目产物目录，才允许清理。
 */
export const isAllowedCleanupTarget = (
  rawPath: string,
  homeDir: string
):
  | { allowed: true; normalized: string }
  | { allowed: false; reason: string } => {
  if (!rawPath || rawPath.includes("\0") || !path.isAbsolute(rawPath)) {
    return { allowed: false, reason: "路径非法或不是绝对路径" }
  }
  const normalized = path.resolve(rawPath)
  const resolvedHome = path.resolve(homeDir)

  // 禁止删除保护目录本身及其上级；同时禁止碰 .ssh / .gnupg / Keychains / freewind-fs-index 内部。
  for (const root of getProtectedRoots(resolvedHome)) {
    if (normalized === root) {
      return { allowed: false, reason: "禁止清理受保护目录" }
    }
    if (
      (root.includes(".ssh") ||
        root.includes(".gnupg") ||
        root.includes("Keychains") ||
        root.includes(".freewind-fs-index") ||
        root.endsWith("Library/Mail") ||
        root.endsWith("Library/Messages")) &&
      isSubPathOrSame(normalized, root)
    ) {
      return { allowed: false, reason: "禁止清理受保护目录内的内容" }
    }
  }

  // 不允许在用户主目录之外清理项目/缓存（防止客户端误传系统路径）。
  if (!isStrictSubPath(normalized, resolvedHome)) {
    return { allowed: false, reason: "仅允许清理当前用户主目录下的目标" }
  }

  // 1. 精确命中固定缓存白名单
  for (const spec of FIXED_CACHE_SPECS) {
    if (normalized === path.resolve(resolvedHome, spec.relPath)) {
      return { allowed: true, normalized }
    }
  }

  // 2. ~/Library/Caches 下的一级子项（排除受保护名）
  const cachesRoot = path.resolve(resolvedHome, "Library/Caches")
  if (
    path.dirname(normalized) === cachesRoot &&
    !SKIP_LIBRARY_CACHE_NAMES.has(path.basename(normalized))
  ) {
    return { allowed: true, normalized }
  }

  // 3. ~/Library/pnpm 下的孤立 _tmp_* 目录
  const pnpmRoot = path.resolve(resolvedHome, "Library/pnpm")
  if (
    path.dirname(normalized) === pnpmRoot &&
    path.basename(normalized).startsWith("_tmp_")
  ) {
    return { allowed: true, normalized }
  }

  // 4. updater / versions 目录下的旧安装包文件
  const ext = path.extname(normalized).toLowerCase()
  const lower = normalized.toLowerCase()
  if (
    ALLOWED_ARCHIVE_EXTS.has(ext) &&
    (lower.includes("updater/pending/") ||
      lower.includes("-updater/") ||
      lower.includes("/qq/versions/"))
  ) {
    return { allowed: true, normalized }
  }

  // 5. 项目可再生产物目录：校验同级特征文件真实存在
  const baseName = path.basename(normalized)
  const parentDir = path.dirname(normalized)
  for (const rule of PROJECT_ARTIFACT_RULES) {
    if (rule.dirName !== baseName) continue
    if (!existsSync(path.join(parentDir, rule.manifest))) continue
    if (
      rule.excludeSiblings?.some((sib) => existsSync(path.join(parentDir, sib)))
    ) {
      continue
    }
    try {
      const st = lstatSync(normalized)
      if (st.isDirectory()) {
        return { allowed: true, normalized }
      }
    } catch {
      return { allowed: false, reason: "目标不存在或无法读取状态" }
    }
  }

  return { allowed: false, reason: "目标不在允许清理的规则范围内" }
}
