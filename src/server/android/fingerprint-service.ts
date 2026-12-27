import { execText } from "@server/common/system-exec"
import type {
  AndroidAdbFingerprintResponse,
  AndroidFingerprintGroup,
  AndroidFingerprintItem,
  AndroidFingerprintRisk,
  AndroidFingerprintRiskSeverity,
} from "@shared/api-contract"
import { ensureDeviceOnline, parseIntOrNull, requireAdbBin } from "./shared"

const MAX_FINGERPRINT_OUTPUT_BYTES = 2 * 1024 * 1024

const FINGERPRINT_LIMITATIONS = [
  "IMEI / IMSI / ICCID 在 Android 10+ 上受系统权限限制，普通 adb shell 通常无法读取。",
  "settings get secure android_id 返回系统基础值；Android 8+ 中不同签名 App 实际看到的是各自独立的 SSAID。",
  "GSF ID 与 Google 广告 ID（GAID）受权限或隐私设置限制，无法保证免 root 一定可读。",
  "Play Integrity / SafetyNet 结论、WebView JS 指纹（Canvas / WebGL / Audio）、TLS 指纹及服务端风控评分需在 App 或浏览器进程内探测，adb shell 无法获取。",
]

const ROOT_HOOK_PKG_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Magisk", pattern: /magisk/i },
  { label: "KernelSU", pattern: /kernelsu|me\.weishu\.kernelsu/i },
  { label: "APatch", pattern: /apatch/i },
  {
    label: "LSPosed / Xposed",
    pattern: /lsposed|edxposed|xposed|riru|zygisk/i,
  },
  { label: "Shamiko", pattern: /shamiko/i },
  { label: "Frida", pattern: /frida/i },
]

const PROXY_CAPTURE_PKG_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Clash / Mihomo", pattern: /clash|flclash|mihomo/i },
  { label: "v2ray / Xray", pattern: /v2ray|xray|nekobox|singbox|hiddify/i },
  { label: "Shadowsocks", pattern: /shadowsocks/i },
  { label: "ProxyDroid", pattern: /proxydroid/i },
  { label: "抓包工具", pattern: /httpcanary|reqable|charles|burp|mitmproxy/i },
]

const GOOGLE_CORE_PACKAGES = [
  { pkg: "com.google.android.gms", label: "Google Play 服务 (GMS)" },
  { pkg: "com.android.vending", label: "Google Play 商店" },
  { pkg: "com.google.android.gsf", label: "Google 服务框架 (GSF)" },
  { pkg: "com.google.android.webview", label: "Android System WebView" },
  { pkg: "com.android.chrome", label: "Chrome 浏览器" },
] as const

const KEY_FEATURES = [
  { feature: "android.hardware.telephony", label: "蜂窝电话" },
  { feature: "android.hardware.bluetooth", label: "蓝牙" },
  { feature: "android.hardware.nfc", label: "NFC" },
  { feature: "android.hardware.camera", label: "摄像头" },
  { feature: "android.hardware.fingerprint", label: "指纹传感器" },
  { feature: "android.hardware.wifi", label: "Wi-Fi" },
  { feature: "android.hardware.location.gps", label: "GPS" },
  { feature: "android.hardware.usb.host", label: "USB Host" },
] as const

const KEY_SENSORS = [
  { label: "加速度计", pattern: /accel|accelerometer/i },
  { label: "陀螺仪", pattern: /gyro|gyroscope/i },
  { label: "磁力计", pattern: /magnet|magnetic_field/i },
  { label: "光线", pattern: /\blight\b|sensor\.light/i },
  { label: "距离", pattern: /prox|proximity/i },
] as const

const buildFingerprintShellScript = (): string =>
  [
    'echo "===FP_PROPS==="; getprop 2>/dev/null || true',
    'echo "===FP_ANDROID_ID==="; settings get secure android_id 2>&1 || true',
    'echo "===FP_HTTP_PROXY==="; settings get global http_proxy 2>&1 || true',
    'echo "===FP_DEV_ENABLED==="; settings get global development_settings_enabled 2>&1 || true',
    'echo "===FP_ADB_ENABLED==="; settings get global adb_enabled 2>&1 || true',
    'echo "===FP_MOCK_LOC==="; settings get secure mock_location 2>&1 || true',
    'echo "===FP_SCREEN_SIZE==="; wm size 2>/dev/null || true',
    'echo "===FP_SCREEN_DENSITY==="; wm density 2>/dev/null || true',
    'echo "===FP_IP==="; ip -f inet addr show 2>/dev/null || true',
    'echo "===FP_MAC_WLAN==="; (cat /sys/class/net/wlan0/address 2>&1 || true)',
    'echo "===FP_MAC_ETH==="; (cat /sys/class/net/eth0/address 2>&1 || true)',
    'echo "===FP_SU==="; which su 2>/dev/null || true; for p in /system/bin/su /system/xbin/su /sbin/su /debug_ramdisk/su /data/adb/magisk /data/adb/ksu /data/adb/ap; do if [ -e "$p" ]; then echo "FOUND:$p"; fi; done',
    'echo "===FP_PKGS==="; pm list packages 2>/dev/null || true',
    ...GOOGLE_CORE_PACKAGES.map(
      ({ pkg }) =>
        `echo "===FP_PKG_${pkg}==="; dumpsys package ${pkg} 2>/dev/null | grep -E "versionName=" | head -n 1 || true`
    ),
    'echo "===FP_GLES==="; dumpsys SurfaceFlinger 2>/dev/null | grep -iE "GLES:|OpenGL ES" | head -n 5 || true',
    'echo "===FP_DRM==="; dumpsys media.drm 2>&1 | head -n 50 || true',
    'echo "===FP_BATTERY==="; dumpsys battery 2>/dev/null | head -n 30 || true',
    'echo "===FP_CPU==="; cat /proc/cpuinfo 2>/dev/null | grep -E "^(processor|Hardware|model name|vendor_id)[[:space:]]*:" | head -n 60 || true',
    'echo "===FP_MEM==="; cat /proc/meminfo 2>/dev/null | grep -E "^(MemTotal|MemAvailable):" || true',
    'echo "===FP_SENSORS==="; dumpsys sensorservice 2>/dev/null | sed -n "/Sensor List:/,/^[[:space:]]*$/p" | head -n 120 || true',
    'echo "===FP_FEATURES==="; pm list features 2>/dev/null || true',
  ].join("\n")

const parseSections = (raw: string): Map<string, string[]> => {
  const sections = new Map<string, string[]>()
  let current = ""
  for (const line of raw.split(/\r?\n/)) {
    const marker = /^===FP_([A-Za-z0-9_.]+)===$/.exec(line.trim())
    if (marker) {
      current = marker[1] ?? ""
      sections.set(current, [])
      continue
    }
    if (current) {
      sections.get(current)?.push(line)
    }
  }
  return sections
}

const parseGetprop = (lines: string[]): Map<string, string> => {
  const props = new Map<string, string>()
  for (const line of lines) {
    const match = /^\[([^\]]+)\]:\s*\[(.*)\]\s*$/.exec(line.trim())
    if (!match) continue
    const key = match[1]?.trim()
    const value = match[2]?.trim() ?? ""
    if (key) props.set(key, value)
  }
  return props
}

const cleanSettingValue = (
  lines: string[]
): { value: string | null; restricted: boolean } => {
  const text = lines.join(" ").trim()
  if (!text) return { value: null, restricted: false }
  if (/permission denied|securityexception|not allowed/i.test(text)) {
    return { value: null, restricted: true }
  }
  if (text === "null") return { value: null, restricted: false }
  return { value: text, restricted: false }
}

const parseMacValue = (
  lines: string[]
): { value: string | null; restricted: boolean } => {
  const text = lines.join(" ").trim()
  if (!text) return { value: null, restricted: false }
  if (/permission denied|operation not permitted/i.test(text)) {
    return { value: null, restricted: true }
  }
  if (/no such file/i.test(text)) {
    return { value: null, restricted: false }
  }
  const macMatch = /([0-9a-f]{2}(?::[0-9a-f]{2}){5})/i.exec(text)
  if (!macMatch) return { value: null, restricted: false }
  return { value: macMatch[1].toLowerCase(), restricted: false }
}

const parseIpInterfaces = (
  lines: string[]
): Array<{ iface: string; ip: string }> => {
  const result: Array<{ iface: string; ip: string }> = []
  let currentIface = ""
  for (const line of lines) {
    const ifaceMatch = /^\d+:\s+([^:@\s]+)/.exec(line.trim())
    if (ifaceMatch) {
      currentIface = ifaceMatch[1] ?? ""
      continue
    }
    const ipMatch = /inet\s+([0-9.]+)\//.exec(line)
    if (currentIface && ipMatch?.[1] && currentIface !== "lo") {
      result.push({ iface: currentIface, ip: ipMatch[1] })
    }
  }
  return result
}

const parseBatterySummary = (
  lines: string[]
): {
  summary: string | null
  level: number | null
  temperatureTenths: number | null
  health: string | null
} => {
  const kv = new Map<string, string>()
  for (const line of lines) {
    const match = /^\s*([^:]+):\s*(.+?)\s*$/.exec(line)
    if (!match) continue
    kv.set((match[1] ?? "").trim().toLowerCase(), (match[2] ?? "").trim())
  }
  if (kv.size === 0) {
    return { summary: null, level: null, temperatureTenths: null, health: null }
  }
  const level = parseIntOrNull(kv.get("level"))
  const voltage = parseIntOrNull(kv.get("voltage"))
  const temp = parseIntOrNull(kv.get("temperature"))
  const status = kv.get("status") ?? null
  const health = kv.get("health") ?? null
  const ac = kv.get("ac powered") === "true"
  const usb = kv.get("usb powered") === "true"
  const parts: string[] = []
  if (level !== null) parts.push(`电量 ${level}%`)
  if (temp !== null) parts.push(`${(temp / 10).toFixed(1)}°C`)
  if (voltage !== null) parts.push(`${voltage} mV`)
  if (status) parts.push(`status=${status}`)
  if (health) parts.push(`health=${health}`)
  if (ac || usb) {
    parts.push(
      `供电=${[ac ? "AC" : null, usb ? "USB" : null].filter(Boolean).join("+")}`
    )
  }
  return {
    summary: parts.length > 0 ? parts.join(" · ") : null,
    level,
    temperatureTenths: temp,
    health,
  }
}

const parseCpuSummary = (lines: string[]): string | null => {
  let cores = 0
  let hardware: string | null = null
  let modelName: string | null = null
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^processor\s*:/i.test(trimmed)) {
      cores += 1
    } else if (/^Hardware\s*:/i.test(trimmed) && !hardware) {
      hardware = trimmed.split(":").slice(1).join(":").trim() || null
    } else if (/^model name\s*:/i.test(trimmed) && !modelName) {
      modelName = trimmed.split(":").slice(1).join(":").trim() || null
    }
  }
  const parts: string[] = []
  if (cores > 0) parts.push(`${cores} 核`)
  if (hardware) parts.push(hardware)
  else if (modelName) parts.push(modelName)
  return parts.length > 0 ? parts.join(" · ") : null
}

const parseMemSummary = (lines: string[]): string | null => {
  let totalKb: number | null = null
  let availKb: number | null = null
  for (const line of lines) {
    const totalMatch = /^MemTotal:\s*(\d+)/.exec(line.trim())
    if (totalMatch) totalKb = parseIntOrNull(totalMatch[1])
    const availMatch = /^MemAvailable:\s*(\d+)/.exec(line.trim())
    if (availMatch) availKb = parseIntOrNull(availMatch[1])
  }
  if (totalKb === null) return null
  const fmtGb = (kb: number) => `${(kb / (1024 * 1024)).toFixed(1)} GB`
  return availKb !== null
    ? `总 ${fmtGb(totalKb)} / 可用 ${fmtGb(availKb)}`
    : `总 ${fmtGb(totalKb)}`
}

const parseSensors = (
  lines: string[]
): {
  count: number
  names: string[]
  missingKey: string[]
} => {
  const names: string[] = []
  const rawSensorLines: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || /^Sensor List:/i.test(trimmed)) continue
    if (/^0x[0-9a-f]+\)/i.test(trimmed)) {
      rawSensorLines.push(trimmed)
      const cleaned = trimmed
        .replace(/^0x[0-9a-f]+\)\s*/i, "")
        .split("|")[0]
        ?.trim()
      if (cleaned) names.push(cleaned)
    }
  }
  const joined = rawSensorLines.join(" ")
  const missingKey = KEY_SENSORS.filter((s) => !s.pattern.test(joined)).map(
    (s) => s.label
  )
  return { count: names.length, names, missingKey }
}

const parseDrmSummary = (
  lines: string[]
): { value: string | null; note: string | null; restricted: boolean } => {
  const joined = lines.join("\n").trim()
  if (!joined) {
    return { value: null, note: "未读取到 media.drm 输出", restricted: false }
  }
  if (/permission denied|can't find service/i.test(joined)) {
    return {
      value: null,
      note: "无权限或设备未提供 media.drm 服务",
      restricted: /permission denied/i.test(joined),
    }
  }
  const hasWidevine = /widevine/i.test(joined)
  const levelMatch = /security\s*level[^L0-9]*(L[123])/i.exec(joined)
  const parts: string[] = []
  if (hasWidevine) parts.push("Widevine")
  if (levelMatch?.[1]) parts.push(`安全级别 ${levelMatch[1]}`)
  if (parts.length > 0) {
    return { value: parts.join(" · "), note: null, restricted: false }
  }
  const firstMeaningful =
    lines.map((l) => l.trim()).find((l) => l.length > 0) ?? null
  return {
    value: firstMeaningful ? firstMeaningful.slice(0, 120) : null,
    note: "未能从 dumpsys media.drm 解析出明确 Widevine 级别",
    restricted: false,
  }
}

const propItem = (
  props: Map<string, string>,
  key: string,
  label: string,
  options?: {
    risk?: AndroidFingerprintRiskSeverity | null
    note?: string | null
  }
): AndroidFingerprintItem => {
  const value = props.get(key)?.trim() || null
  return {
    key,
    label,
    value,
    source: `getprop ${key}`,
    status: value ? "ok" : "unavailable",
    risk: options?.risk ?? null,
    note: options?.note ?? null,
  }
}

const extractCountryFromLocale = (locale: string | null): string | null => {
  if (!locale) return null
  const match = /^[a-z]{2,3}[-_]([A-Z]{2})(?:[-_].*)?$/.exec(locale.trim())
  return match?.[1] ?? null
}

const isNonEmptyProxy = (proxy: string | null): boolean => {
  if (!proxy) return false
  const trimmed = proxy.trim().toLowerCase()
  return trimmed !== "" && trimmed !== "null" && trimmed !== ":0"
}

export const parseAdbFingerprintOutput = (
  serial: string,
  raw: string,
  sampledAt: number
): AndroidAdbFingerprintResponse => {
  const sections = parseSections(raw)
  const props = parseGetprop(sections.get("PROPS") ?? [])
  const risks: AndroidFingerprintRisk[] = []
  const addRisk = (
    id: string,
    severity: AndroidFingerprintRiskSeverity,
    title: string,
    detail: string
  ) => {
    risks.push({ id, severity, title, detail })
  }

  // 1. 构建与机型身份
  const buildTags = props.get("ro.build.tags") || null
  const buildType = props.get("ro.build.type") || null
  const hasTestKeys = Boolean(
    buildTags && /test-keys|dev-keys/i.test(buildTags)
  )
  const isDebugBuildType = Boolean(
    buildType && /^(userdebug|eng)$/i.test(buildType)
  )
  if (hasTestKeys) {
    addRisk(
      "build-test-keys",
      "high",
      "非正式签名镜像（test-keys / dev-keys）",
      `ro.build.tags=${buildTags}，正式量产机通常为 release-keys`
    )
  }
  if (isDebugBuildType) {
    addRisk(
      "build-type-debug",
      "high",
      "调试构建类型（userdebug / eng）",
      `ro.build.type=${buildType}，正式量产机通常为 user`
    )
  }

  const identityGroup: AndroidFingerprintGroup = {
    id: "identity",
    title: "构建与机型身份",
    description: "最常被注册与风控 SDK 采集的系统构建与硬件型号属性。",
    items: [
      propItem(props, "ro.build.fingerprint", "构建指纹 (fingerprint)"),
      propItem(props, "ro.build.tags", "构建签名标签", {
        risk: hasTestKeys ? "high" : null,
        note: hasTestKeys ? "期望 release-keys" : null,
      }),
      propItem(props, "ro.build.type", "构建类型", {
        risk: isDebugBuildType ? "high" : null,
        note: isDebugBuildType ? "期望 user" : null,
      }),
      propItem(props, "ro.build.version.release", "Android 版本"),
      propItem(props, "ro.build.version.sdk", "SDK / API 级别"),
      propItem(props, "ro.build.version.security_patch", "安全补丁日期"),
      propItem(props, "ro.build.version.incremental", "增量版本号"),
      propItem(props, "ro.build.id", "Build ID"),
      propItem(props, "ro.build.display.id", "Display ID"),
      propItem(props, "ro.build.description", "构建描述"),
      propItem(props, "ro.product.brand", "品牌 (brand)"),
      propItem(props, "ro.product.manufacturer", "制造商 (manufacturer)"),
      propItem(props, "ro.product.model", "型号 (model)"),
      propItem(props, "ro.product.device", "设备代号 (device)"),
      propItem(props, "ro.product.name", "产品名 (name)"),
      propItem(props, "ro.product.board", "主板 (board)"),
      propItem(props, "ro.hardware", "硬件平台 (hardware)"),
      propItem(props, "ro.product.cpu.abilist", "支持 ABI 列表"),
      propItem(props, "ro.boot.serialno", "启动序列号 (boot.serialno)"),
      propItem(props, "ro.bootloader", "Bootloader 版本"),
      propItem(props, "gsm.version.baseband", "基带版本 (baseband)"),
    ],
  }

  // 2. 模拟器、调试与完整性风控
  const qemuKernel = props.get("ro.kernel.qemu") || null
  const qemuBoot = props.get("ro.boot.qemu") || null
  const hardwareVal = (props.get("ro.hardware") ?? "").toLowerCase()
  const modelVal = (props.get("ro.product.model") ?? "").toLowerCase()
  const isEmulatorProp =
    qemuKernel === "1" ||
    qemuBoot === "1" ||
    /goldfish|ranchu|redroid|vbox|ttvm|nox|bluestacks/.test(hardwareVal) ||
    /sdk_gphone|emulator|redroid/.test(modelVal)
  if (isEmulatorProp) {
    addRisk(
      "emulator-prop",
      "high",
      "检测到模拟器 / 容器特征属性",
      [
        qemuKernel === "1" ? "ro.kernel.qemu=1" : null,
        qemuBoot === "1" ? "ro.boot.qemu=1" : null,
        props.get("ro.hardware")
          ? `ro.hardware=${props.get("ro.hardware")}`
          : null,
        props.get("ro.product.model")
          ? `ro.product.model=${props.get("ro.product.model")}`
          : null,
      ]
        .filter(Boolean)
        .join("，")
    )
  }

  const debuggable = props.get("ro.debuggable") || null
  if (debuggable === "1") {
    addRisk(
      "ro-debuggable",
      "high",
      "系统允许全局调试（ro.debuggable=1）",
      "正式量产机通常为 0"
    )
  }

  const verifiedBoot = props.get("ro.boot.verifiedbootstate") || null
  const verifiedBootRisk = Boolean(
    verifiedBoot && verifiedBoot.toLowerCase() !== "green"
  )
  if (verifiedBootRisk) {
    addRisk(
      "verified-boot",
      "high",
      "Verified Boot 状态异常",
      `ro.boot.verifiedbootstate=${verifiedBoot}，正常锁定设备通常为 green`
    )
  }

  const flashLocked = props.get("ro.boot.flash.locked") || null
  const vbmetaState = props.get("ro.boot.vbmeta.device_state") || null
  const bootloaderUnlocked =
    flashLocked === "0" || vbmetaState?.toLowerCase() === "unlocked"
  if (bootloaderUnlocked) {
    addRisk(
      "bootloader-unlocked",
      "high",
      "Bootloader 可能已解锁",
      [
        flashLocked ? `flash.locked=${flashLocked}` : null,
        vbmetaState ? `vbmeta.device_state=${vbmetaState}` : null,
      ]
        .filter(Boolean)
        .join("，")
    )
  }

  const adbSecure = props.get("ro.adb.secure") || null
  const adbEnabled = cleanSettingValue(sections.get("ADB_ENABLED") ?? [])
  const devEnabled = cleanSettingValue(sections.get("DEV_ENABLED") ?? [])
  const mockLoc = cleanSettingValue(sections.get("MOCK_LOC") ?? [])
  if (adbSecure === "0") {
    addRisk(
      "adb-insecure",
      "warn",
      "ADB 未启用安全校验（ro.adb.secure=0）",
      "连接无需弹窗授权，常见于调试镜像或容器"
    )
  }
  if (adbEnabled.value === "1") {
    addRisk(
      "adb-enabled",
      "warn",
      "USB / ADB 调试处于开启状态",
      "部分注册风控会检测 adb_enabled=1"
    )
  }
  if (mockLoc.value === "1") {
    addRisk(
      "mock-location",
      "warn",
      "已开启模拟位置（mock_location=1）",
      "注册或定位校验可能将其判定为异常环境"
    )
  }

  const suLines = (sections.get("SU") ?? [])
    .map((l) => l.trim())
    .filter(Boolean)
  const suFound = suLines.length > 0
  if (suFound) {
    addRisk(
      "su-detected",
      "high",
      "检测到 su 或 Root 框架路径",
      suLines.join("、")
    )
  }

  const allPackages = (sections.get("PKGS") ?? [])
    .map((l) => l.trim())
    .filter((l) => l.startsWith("package:"))
    .map((l) => l.slice("package:".length).trim())
    .filter(Boolean)

  const matchedRootPkgs: string[] = []
  const matchedProxyPkgs: string[] = []
  for (const pkg of allPackages) {
    for (const rule of ROOT_HOOK_PKG_PATTERNS) {
      if (rule.pattern.test(pkg)) {
        matchedRootPkgs.push(`${pkg} (${rule.label})`)
        break
      }
    }
    for (const rule of PROXY_CAPTURE_PKG_PATTERNS) {
      if (rule.pattern.test(pkg)) {
        matchedProxyPkgs.push(`${pkg} (${rule.label})`)
        break
      }
    }
  }
  if (matchedRootPkgs.length > 0) {
    addRisk(
      "root-hook-pkgs",
      "high",
      "检测到 Root / Hook 相关应用包",
      matchedRootPkgs.slice(0, 6).join("、")
    )
  }
  if (matchedProxyPkgs.length > 0) {
    addRisk(
      "proxy-pkgs",
      "warn",
      "检测到代理 / 抓包工具应用",
      matchedProxyPkgs.slice(0, 6).join("、")
    )
  }

  const glesText =
    (sections.get("GLES") ?? [])
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" | ") || null
  const isSoftwareGpu = Boolean(
    glesText &&
      /swiftshader|llvmpipe|android emulator|bluestacks/i.test(glesText)
  )
  if (isSoftwareGpu) {
    addRisk(
      "software-gpu",
      "high",
      "检测到软件渲染 / 模拟器 GPU",
      glesText ?? "SwiftShader / 虚拟渲染器"
    )
  }

  const riskGroup: AndroidFingerprintGroup = {
    id: "risk",
    title: "模拟器、调试与完整性",
    description: "账号注册与反作弊系统最关注的环境异常信号。",
    items: [
      propItem(props, "ro.kernel.qemu", "内核 QEMU 标记", {
        risk: qemuKernel === "1" ? "high" : null,
      }),
      propItem(props, "ro.boot.qemu", "启动 QEMU 标记", {
        risk: qemuBoot === "1" ? "high" : null,
      }),
      propItem(props, "ro.debuggable", "系统可调试 (ro.debuggable)", {
        risk: debuggable === "1" ? "high" : null,
        note: debuggable === "1" ? "期望 0" : null,
      }),
      propItem(props, "ro.secure", "安全模式 (ro.secure)", {
        risk: props.get("ro.secure") === "0" ? "high" : null,
      }),
      propItem(props, "ro.adb.secure", "ADB 鉴权 (ro.adb.secure)", {
        risk: adbSecure === "0" ? "warn" : null,
      }),
      propItem(props, "ro.boot.verifiedbootstate", "Verified Boot 状态", {
        risk: verifiedBootRisk ? "high" : null,
        note: verifiedBootRisk ? "期望 green" : null,
      }),
      propItem(props, "ro.boot.flash.locked", "Bootloader 锁定", {
        risk: flashLocked === "0" ? "high" : null,
        note: flashLocked === "0" ? "期望 1" : null,
      }),
      propItem(props, "ro.boot.vbmeta.device_state", "vbmeta 设备状态", {
        risk: vbmetaState?.toLowerCase() === "unlocked" ? "high" : null,
      }),
      {
        key: "settings.global.adb_enabled",
        label: "ADB 调试开关",
        value: adbEnabled.value,
        source: "settings get global adb_enabled",
        status: adbEnabled.restricted
          ? "restricted"
          : adbEnabled.value
            ? "ok"
            : "unavailable",
        risk: adbEnabled.value === "1" ? "warn" : null,
        note: adbEnabled.value === "1" ? "当前已开启" : null,
      },
      {
        key: "settings.global.development_settings_enabled",
        label: "开发者选项开关",
        value: devEnabled.value,
        source: "settings get global development_settings_enabled",
        status: devEnabled.restricted
          ? "restricted"
          : devEnabled.value
            ? "ok"
            : "unavailable",
        risk: devEnabled.value === "1" ? "info" : null,
        note: null,
      },
      {
        key: "settings.secure.mock_location",
        label: "模拟位置开关",
        value: mockLoc.value,
        source: "settings get secure mock_location",
        status: mockLoc.restricted
          ? "restricted"
          : mockLoc.value
            ? "ok"
            : "unavailable",
        risk: mockLoc.value === "1" ? "warn" : null,
        note: null,
      },
      {
        key: "root.su",
        label: "su / Root 目录检测",
        value: suFound ? suLines.join(", ") : "未发现",
        source: "which su / 常见路径检测",
        status: "ok",
        risk: suFound ? "high" : null,
        note: suFound ? "存在 Root 痕迹" : null,
      },
      {
        key: "packages.root_hook",
        label: "Root / Hook 应用包",
        value:
          matchedRootPkgs.length > 0 ? matchedRootPkgs.join(", ") : "未发现",
        source: "pm list packages",
        status: allPackages.length > 0 ? "ok" : "unavailable",
        risk: matchedRootPkgs.length > 0 ? "high" : null,
        note: null,
      },
      {
        key: "packages.proxy_capture",
        label: "代理 / 抓包工具包",
        value:
          matchedProxyPkgs.length > 0 ? matchedProxyPkgs.join(", ") : "未发现",
        source: "pm list packages",
        status: allPackages.length > 0 ? "ok" : "unavailable",
        risk: matchedProxyPkgs.length > 0 ? "warn" : null,
        note: null,
      },
      {
        key: "surfaceflinger.gles",
        label: "GPU / GLES 渲染器",
        value: glesText,
        source: "dumpsys SurfaceFlinger",
        status: glesText ? "ok" : "unavailable",
        risk: isSoftwareGpu ? "high" : null,
        note: isSoftwareGpu ? "软件渲染特征明显" : null,
      },
    ],
  }

  // 3. 系统标识与 Google 组件
  const androidId = cleanSettingValue(sections.get("ANDROID_ID") ?? [])
  const drmInfo = parseDrmSummary(sections.get("DRM") ?? [])
  const googleItems: AndroidFingerprintItem[] = []
  let missingGmsCount = 0
  for (const { pkg, label } of GOOGLE_CORE_PACKAGES) {
    const installed = allPackages.includes(pkg)
    const verRaw = (sections.get(`PKG_${pkg}`) ?? []).join(" ").trim()
    const verMatch = /versionName=([^\s]+)/.exec(verRaw)
    if (!installed && pkg !== "com.android.chrome") {
      missingGmsCount += 1
    }
    googleItems.push({
      key: `pkg.${pkg}`,
      label,
      value: installed
        ? verMatch?.[1]
          ? `已安装 (${verMatch[1]})`
          : "已安装"
        : "未安装",
      source: `pm list packages / dumpsys package ${pkg}`,
      status: allPackages.length > 0 ? "ok" : "unavailable",
      risk: null,
      note: null,
    })
  }
  if (allPackages.length > 0 && missingGmsCount > 0) {
    addRisk(
      "gms-missing",
      "info",
      "缺少部分 Google 核心组件",
      `有 ${missingGmsCount} 项 GMS/Play/GSF/WebView 组件未安装，注册 Google 等账号可能受影响`
    )
  }

  const identifierGroup: AndroidFingerprintGroup = {
    id: "identifiers",
    title: "系统标识与 Google 组件",
    description: "跨应用关联与生态完整性常用的标识与基础组件。",
    items: [
      {
        key: "settings.secure.android_id",
        label: "ANDROID_ID（系统值）",
        value: androidId.value,
        source: "settings get secure android_id",
        status: androidId.restricted
          ? "restricted"
          : androidId.value
            ? "ok"
            : "unavailable",
        risk: null,
        note: "Android 8+ 各应用实际读取独立 SSAID",
      },
      {
        key: "drm.widevine",
        label: "DRM / Widevine 信息",
        value: drmInfo.value,
        source: "dumpsys media.drm",
        status: drmInfo.restricted
          ? "restricted"
          : drmInfo.value
            ? "ok"
            : "unavailable",
        risk: null,
        note: drmInfo.note,
      },
      ...googleItems,
    ],
  }

  // 4. 网络、地区与一致性
  const sysLocale = props.get("persist.sys.locale") || null
  const prodLocale = props.get("ro.product.locale") || null
  const simCountry = props.get("gsm.sim.operator.iso-country") || null
  const simState = props.get("gsm.sim.state") || null
  const httpProxy = cleanSettingValue(sections.get("HTTP_PROXY") ?? [])
  const proxyActive = isNonEmptyProxy(httpProxy.value)
  if (proxyActive) {
    addRisk(
      "http-proxy",
      "warn",
      "系统已配置 HTTP 代理",
      `http_proxy=${httpProxy.value}`
    )
  }

  const ipIfaces = parseIpInterfaces(sections.get("IP") ?? [])
  const vpnIfaces = ipIfaces.filter((item) =>
    /^(tun|ppp|wg|tap)\d*/i.test(item.iface)
  )
  if (vpnIfaces.length > 0) {
    addRisk(
      "vpn-active",
      "warn",
      "检测到 VPN / 隧道网卡",
      vpnIfaces.map((i) => `${i.iface}: ${i.ip}`).join("、")
    )
  }

  const simMissing =
    !simState ||
    simState
      .split(",")
      .every((s) => /^(ABSENT|UNKNOWN|NOT_READY|)$/i.test(s.trim()))
  if (simMissing) {
    addRisk(
      "sim-absent",
      "warn",
      "未检测到有效 SIM 卡",
      `gsm.sim.state=${simState ?? "空"}，真机注册场景通常带有可用 SIM`
    )
  }

  const localeCountry =
    extractCountryFromLocale(sysLocale) ?? extractCountryFromLocale(prodLocale)
  const simCountryCode = simCountry
    ?.split(",")
    .map((s) => s.trim().toUpperCase())
    .find(Boolean)
  if (localeCountry && simCountryCode && localeCountry !== simCountryCode) {
    addRisk(
      "locale-sim-mismatch",
      "info",
      "系统区域与 SIM 国家码不一致",
      `语言区域=${localeCountry}，SIM 国家=${simCountryCode}`
    )
  }

  const wlanMac = parseMacValue(sections.get("MAC_WLAN") ?? [])
  const ethMac = parseMacValue(sections.get("MAC_ETH") ?? [])

  const networkGroup: AndroidFingerprintGroup = {
    id: "network",
    title: "网络、地区与运营商",
    description: "风控会比对 IP、代理/VPN、时区、语言与 SIM 国家码是否一致。",
    items: [
      propItem(props, "persist.sys.timezone", "系统时区"),
      propItem(
        props,
        "persist.sys.locale",
        "当前语言区域 (persist.sys.locale)"
      ),
      propItem(props, "ro.product.locale", "出厂语言区域 (ro.product.locale)"),
      propItem(props, "gsm.sim.state", "SIM 状态", {
        risk: simMissing ? "warn" : null,
      }),
      propItem(props, "gsm.operator.alpha", "运营商名称"),
      propItem(props, "gsm.operator.numeric", "运营商 MCC+MNC"),
      propItem(props, "gsm.sim.operator.iso-country", "SIM 国家码"),
      {
        key: "net.ip_interfaces",
        label: "IPv4 网络接口",
        value:
          ipIfaces.length > 0
            ? ipIfaces.map((i) => `${i.iface}: ${i.ip}`).join(" · ")
            : null,
        source: "ip -f inet addr show",
        status: ipIfaces.length > 0 ? "ok" : "unavailable",
        risk: vpnIfaces.length > 0 ? "warn" : null,
        note:
          vpnIfaces.length > 0
            ? `含 VPN 接口：${vpnIfaces.map((i) => i.iface).join(", ")}`
            : null,
      },
      {
        key: "settings.global.http_proxy",
        label: "系统 HTTP 代理",
        value: httpProxy.value,
        source: "settings get global http_proxy",
        status: httpProxy.restricted
          ? "restricted"
          : httpProxy.value
            ? "ok"
            : "unavailable",
        risk: proxyActive ? "warn" : null,
        note: proxyActive ? "已启用代理" : null,
      },
      {
        key: "net.mac.wlan0",
        label: "wlan0 MAC 地址",
        value: wlanMac.value,
        source: "/sys/class/net/wlan0/address",
        status: wlanMac.restricted
          ? "restricted"
          : wlanMac.value
            ? "ok"
            : "unavailable",
        risk: null,
        note: wlanMac.restricted ? "被 SELinux/权限限制" : null,
      },
      {
        key: "net.mac.eth0",
        label: "eth0 MAC 地址",
        value: ethMac.value,
        source: "/sys/class/net/eth0/address",
        status: ethMac.restricted
          ? "restricted"
          : ethMac.value
            ? "ok"
            : "unavailable",
        risk: null,
        note: ethMac.restricted ? "被 SELinux/权限限制" : null,
      },
    ],
  }

  // 5. 硬件、传感器与电池
  const screenSizeRaw = (sections.get("SCREEN_SIZE") ?? [])
    .join(" ")
    .replace(/^Physical size:\s*/i, "")
    .trim()
  const screenDensityRaw = (sections.get("SCREEN_DENSITY") ?? [])
    .join(" ")
    .replace(/^Physical density:\s*/i, "")
    .trim()
  const cpuSummary = parseCpuSummary(sections.get("CPU") ?? [])
  const memSummary = parseMemSummary(sections.get("MEM") ?? [])
  const battery = parseBatterySummary(sections.get("BATTERY") ?? [])
  const sensors = parseSensors(sections.get("SENSORS") ?? [])
  if (sensors.count > 0 && sensors.count < 5) {
    addRisk(
      "few-sensors",
      "warn",
      "传感器数量偏少",
      `仅检测到 ${sensors.count} 个传感器${sensors.missingKey.length > 0 ? `，缺少：${sensors.missingKey.join("、")}` : ""}`
    )
  } else if (sensors.count === 0) {
    addRisk(
      "no-sensors",
      "warn",
      "未读取到任何传感器",
      "模拟器或容器常缺少真实硬件传感器，易被风控识别"
    )
  }

  if (battery.level === 100 && battery.temperatureTenths === 0) {
    addRisk(
      "static-battery",
      "warn",
      "电池读数疑似模拟值",
      "电量 100% 且温度 0.0°C，典型于容器或模拟器环境"
    )
  }

  const featureSet = new Set(
    (sections.get("FEATURES") ?? [])
      .map((l) => l.trim())
      .filter((l) => l.startsWith("feature:"))
      .map((l) => l.slice("feature:".length).split("=")[0]?.trim() ?? "")
      .filter(Boolean)
  )
  const presentFeatures = KEY_FEATURES.filter((f) =>
    featureSet.has(f.feature)
  ).map((f) => f.label)
  const missingFeatures = KEY_FEATURES.filter(
    (f) => !featureSet.has(f.feature)
  ).map((f) => f.label)
  if (
    featureSet.size > 0 &&
    (!featureSet.has("android.hardware.telephony") ||
      !featureSet.has("android.hardware.bluetooth"))
  ) {
    addRisk(
      "missing-hardware-features",
      "warn",
      "缺少常见手机硬件特性",
      `未声明：${missingFeatures.join("、")}`
    )
  }

  const hardwareGroup: AndroidFingerprintGroup = {
    id: "hardware",
    title: "硬件、传感器与电池",
    description: "用于辅助判断是否为真机以及设备规模是否符合宣称机型。",
    items: [
      {
        key: "screen",
        label: "屏幕分辨率与密度",
        value:
          screenSizeRaw || screenDensityRaw
            ? [
                screenSizeRaw || null,
                screenDensityRaw ? `${screenDensityRaw} dpi` : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : null,
        source: "wm size / wm density",
        status: screenSizeRaw || screenDensityRaw ? "ok" : "unavailable",
        risk: null,
        note: null,
      },
      {
        key: "cpu",
        label: "CPU 摘要",
        value: cpuSummary,
        source: "/proc/cpuinfo",
        status: cpuSummary ? "ok" : "unavailable",
        risk: null,
        note: null,
      },
      {
        key: "memory",
        label: "内存容量",
        value: memSummary,
        source: "/proc/meminfo",
        status: memSummary ? "ok" : "unavailable",
        risk: null,
        note: null,
      },
      {
        key: "battery",
        label: "电池状态",
        value: battery.summary,
        source: "dumpsys battery",
        status: battery.summary ? "ok" : "unavailable",
        risk:
          battery.level === 100 && battery.temperatureTenths === 0
            ? "warn"
            : null,
        note: null,
      },
      {
        key: "sensors",
        label: "传感器清单",
        value:
          sensors.count > 0
            ? `${sensors.count} 个${sensors.missingKey.length > 0 ? `（缺少：${sensors.missingKey.join("、")}）` : "（关键传感器齐全）"}`
            : "0 个",
        source: "dumpsys sensorservice",
        status: sensors.count > 0 ? "ok" : "unavailable",
        risk: sensors.count < 5 ? "warn" : null,
        note:
          sensors.names.length > 0
            ? sensors.names.slice(0, 8).join(" / ")
            : null,
      },
      {
        key: "features",
        label: "关键硬件特性",
        value:
          featureSet.size > 0
            ? `具备：${presentFeatures.join("、") || "无"}`
            : null,
        source: "pm list features",
        status: featureSet.size > 0 ? "ok" : "unavailable",
        risk:
          featureSet.size > 0 &&
          (!featureSet.has("android.hardware.telephony") ||
            !featureSet.has("android.hardware.bluetooth"))
            ? "warn"
            : null,
        note:
          featureSet.size > 0 && missingFeatures.length > 0
            ? `缺少：${missingFeatures.join("、")}`
            : null,
      },
    ],
  }

  const groups = [
    riskGroup,
    identityGroup,
    identifierGroup,
    networkGroup,
    hardwareGroup,
  ]
  const allItems = groups.flatMap((g) => g.items)

  return {
    serial,
    sampledAt,
    summary: {
      highRiskCount: risks.filter((r) => r.severity === "high").length,
      warnCount: risks.filter((r) => r.severity === "warn").length,
      infoCount: risks.filter((r) => r.severity === "info").length,
      readableCount: allItems.filter((i) => i.status === "ok").length,
      unavailableCount: allItems.filter((i) => i.status === "unavailable")
        .length,
      restrictedCount: allItems.filter((i) => i.status === "restricted").length,
    },
    risks,
    groups,
    limitations: FINGERPRINT_LIMITATIONS,
  }
}

export const readAdbDeviceFingerprint = async (
  serial: string
): Promise<AndroidAdbFingerprintResponse> => {
  const adbBin = requireAdbBin()
  await ensureDeviceOnline(serial)

  const raw = await execText(
    adbBin,
    ["-s", serial, "shell", buildFingerprintShellScript()],
    { timeoutMs: 15_000, maxBuffer: MAX_FINGERPRINT_OUTPUT_BYTES }
  )
  return parseAdbFingerprintOutput(serial, raw, Date.now())
}
