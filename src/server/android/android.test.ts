import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  AndroidAdbBatchUninstallBodySchema,
  AndroidAdbConnectionBodySchema,
  AndroidAdbPackageActionBodySchema,
  AndroidImeInputBodySchema,
  AndroidQuickActionUpsertBodySchema,
  AndroidScrcpyStartBodySchema,
} from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import { AndroidQuickActionsStore } from "./actions-store"
import { formatAdbUninstallOutcome } from "./adb-service"
import { parseAdbFingerprintOutput } from "./fingerprint-service"
import { deriveAndroidAgentUrl, resolveAndroidAgentUrl } from "./ime-service"
import {
  buildScrcpyArgs,
  formatScrcpyCommand,
  parseKernelSupportsUhidCreate2,
  parseScrcpyProcesses,
} from "./scrcpy-service"
import { parseRedroidDockerSections } from "./service"
import { parseAdbDevicesOutput } from "./shared"
import {
  findLoginElements,
  parseBoundsCenter,
  parseUiDumpXml,
} from "./ui-login-parser"

describe("parseAdbDevicesOutput", () => {
  it("解析 USB、TCP/IP、模拟器和未授权设备", () => {
    const raw = [
      "List of devices attached",
      "2df5e8b4               device usb:128-1 product:lineage_sagit model:MI_6 device:sagit transport_id:5",
      "127.0.0.1:15555        unauthorized transport_id:2",
      "emulator-5554          device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64x transport_id:9",
      "* daemon started successfully",
    ].join("\n")

    expect(parseAdbDevicesOutput(raw)).toMatchInlineSnapshot(`
      [
        {
          "device": "sagit",
          "model": "MI_6",
          "product": "lineage_sagit",
          "rawState": "device",
          "serial": "2df5e8b4",
          "state": "device",
          "transport": "usb",
          "transportId": "5",
          "usb": "128-1",
        },
        {
          "device": null,
          "model": null,
          "product": null,
          "rawState": "unauthorized",
          "serial": "127.0.0.1:15555",
          "state": "unauthorized",
          "transport": "tcp",
          "transportId": "2",
          "usb": null,
        },
        {
          "device": "emu64x",
          "model": "sdk_gphone64_x86_64",
          "product": "sdk_gphone64_x86_64",
          "rawState": "device",
          "serial": "emulator-5554",
          "state": "device",
          "transport": "emulator",
          "transportId": "9",
          "usb": null,
        },
      ]
    `)
  })
})

describe("scrcpy 参数与进程解析", () => {
  it("按配置构建 scrcpy 参数并生成可读命令", () => {
    const body = AndroidScrcpyStartBodySchema.parse({
      serial: "2df5e8b4",
      stayAwake: true,
      turnScreenOff: true,
      noAudio: true,
      maxSize: 1024,
      maxFps: 60,
      videoBitRate: "8M",
      videoCodec: "h264",
      keyboard: "uhid",
      windowTitle: "MI 6",
      extraArgs: "--print-fps",
    })
    const args = buildScrcpyArgs(body)
    expect(args).toEqual([
      "-s",
      "2df5e8b4",
      "--stay-awake",
      "--turn-screen-off",
      "--no-audio",
      "--max-size=1024",
      "--max-fps=60",
      "--video-bit-rate=8M",
      "--video-codec=h264",
      "--keyboard=uhid",
      "--window-title=MI 6",
      "--print-fps",
    ])
    expect(formatScrcpyCommand(args)).toBe(
      'scrcpy -s 2df5e8b4 --stay-awake --turn-screen-off --no-audio --max-size=1024 --max-fps=60 --video-bit-rate=8M --video-codec=h264 --keyboard=uhid "--window-title=MI 6" --print-fps'
    )
  })

  it("未指定 keyboard 时默认使用 uhid，并允许显式覆盖为 sdk", () => {
    const defaultBody = AndroidScrcpyStartBodySchema.parse({})
    expect(defaultBody.keyboard).toBe("uhid")
    expect(buildScrcpyArgs(defaultBody)).toEqual([
      "--stay-awake",
      "--keyboard=uhid",
    ])

    const sdkBody = AndroidScrcpyStartBodySchema.parse({ keyboard: "sdk" })
    expect(buildScrcpyArgs(sdkBody)).toEqual(["--stay-awake", "--keyboard=sdk"])
  })

  it("准确判断内核是否支持 UHID_CREATE2（Linux >= 3.15）", () => {
    expect(
      parseKernelSupportsUhidCreate2("3.10.108-lineageos-g89ba54e990b0")
    ).toBe(false)
    expect(parseKernelSupportsUhidCreate2("3.14.99")).toBe(false)
    expect(parseKernelSupportsUhidCreate2("3.15.0")).toBe(true)
    expect(parseKernelSupportsUhidCreate2("4.4.302-perf+")).toBe(true)
    expect(parseKernelSupportsUhidCreate2("5.10.101")).toBe(true)
  })

  it("仅识别真实 scrcpy 进程并提取序列号", () => {
    const psRaw = [
      "12345 00:42 98304 /Users/test/.local/share/scrcpy/scrcpy -s 2df5e8b4 --stay-awake",
      "12346 01:05 65536 scrcpy --serial=127.0.0.1:5555 --no-audio",
      "12347 00:10 16384 node /tmp/scrcpy-helper.js",
      "12348 00:01 1024 /usr/bin/grep scrcpy",
      "12349 00:30 32768 env SCRCPY_SERVER_PATH=/x/scrcpy-server /x/scrcpy --no-audio",
    ].join("\n")

    expect(parseScrcpyProcesses(psRaw)).toEqual([
      {
        pid: 12345,
        serial: "2df5e8b4",
        elapsed: "00:42",
        rssBytes: 98304 * 1024,
        command:
          "/Users/test/.local/share/scrcpy/scrcpy -s 2df5e8b4 --stay-awake",
        logTarget: "scrcpy-2df5e8b4",
      },
      {
        pid: 12346,
        serial: "127.0.0.1:5555",
        elapsed: "01:05",
        rssBytes: 65536 * 1024,
        command: "scrcpy --serial=127.0.0.1:5555 --no-audio",
        logTarget: "scrcpy-127.0.0.1_5555",
      },
      {
        pid: 12349,
        serial: null,
        elapsed: "00:30",
        rssBytes: 32768 * 1024,
        command: "env SCRCPY_SERVER_PATH=/x/scrcpy-server /x/scrcpy --no-audio",
        logTarget: null,
      },
    ])
  })
})

describe("ADB 契约校验", () => {
  it("拒绝非法包名与连接地址", () => {
    expect(
      AndroidAdbConnectionBodySchema.safeParse({
        action: "connect",
        address: "127.0.0.1:5555; rm -rf /",
      }).success
    ).toBe(false)
    expect(
      AndroidAdbPackageActionBodySchema.safeParse({
        serial: "2df5e8b4",
        packageName: "com.example.app;id",
        action: "uninstall",
      }).success
    ).toBe(false)
    expect(
      AndroidAdbPackageActionBodySchema.safeParse({
        serial: "2df5e8b4",
        packageName: "com.example.app",
        action: "launch",
      }).success
    ).toBe(true)
    expect(
      AndroidAdbBatchUninstallBodySchema.safeParse({
        serial: "2df5e8b4",
        packageNames: [],
      }).success
    ).toBe(false)
    expect(
      AndroidAdbBatchUninstallBodySchema.safeParse({
        serial: "2df5e8b4",
        packageNames: ["com.example.a", "com.example.b;id"],
      }).success
    ).toBe(false)
    expect(
      AndroidAdbBatchUninstallBodySchema.safeParse({
        serial: "2df5e8b4",
        packageNames: ["com.example.a", "com.example.b"],
      }).success
    ).toBe(true)
  })
})

describe("formatAdbUninstallOutcome", () => {
  it("区分成功、Failure 输出、非零退出与超时", () => {
    expect(
      formatAdbUninstallOutcome({
        exitCode: 0,
        stdout: "Success\n",
        stderr: "",
      })
    ).toEqual({ succeeded: true, message: "已卸载" })

    expect(
      formatAdbUninstallOutcome({
        exitCode: 0,
        stdout: "Failure [DELETE_FAILED_INTERNAL_ERROR]\n",
        stderr: "",
      })
    ).toEqual({
      succeeded: false,
      message: "Failure [DELETE_FAILED_INTERNAL_ERROR]",
    })

    expect(
      formatAdbUninstallOutcome({
        exitCode: 1,
        stdout: "",
        stderr: "error: device '2df5e8b4' not found",
      })
    ).toEqual({
      succeeded: false,
      message: "error: device '2df5e8b4' not found",
    })

    expect(
      formatAdbUninstallOutcome({
        exitCode: null,
        stdout: "",
        stderr: "Command failed",
        timedOut: true,
      })
    ).toEqual({
      succeeded: false,
      message: "卸载超时，请刷新应用列表核实是否已卸载",
    })
  })
})

describe("parseAdbFingerprintOutput", () => {
  it("识别模拟器、test-keys、Root、软件渲染、VPN 与权限受限项", () => {
    const raw = [
      "===FP_PROPS===",
      "[ro.build.fingerprint]: [Android/redroid_x86_64/redroid_x86_64:12/SP1A.210812.016/eng.user:userdebug/test-keys]",
      "[ro.build.tags]: [test-keys]",
      "[ro.build.type]: [userdebug]",
      "[ro.build.version.release]: [12]",
      "[ro.build.version.sdk]: [31]",
      "[ro.product.model]: [redroid12_x86_64]",
      "[ro.hardware]: [redroid]",
      "[ro.kernel.qemu]: [1]",
      "[ro.debuggable]: [1]",
      "[ro.adb.secure]: [0]",
      "[ro.boot.verifiedbootstate]: [orange]",
      "[ro.boot.flash.locked]: [0]",
      "[persist.sys.timezone]: [Asia/Shanghai]",
      "[persist.sys.locale]: [zh-CN]",
      "[gsm.sim.state]: [ABSENT]",
      "===FP_ANDROID_ID===",
      "1234567890abcdef",
      "===FP_HTTP_PROXY===",
      "127.0.0.1:7890",
      "===FP_DEV_ENABLED===",
      "1",
      "===FP_ADB_ENABLED===",
      "1",
      "===FP_MOCK_LOC===",
      "1",
      "===FP_SCREEN_SIZE===",
      "Physical size: 720x1280",
      "===FP_SCREEN_DENSITY===",
      "Physical density: 320",
      "===FP_IP===",
      "2: eth0: <BROADCAST,MULTICAST,UP> mtu 1500",
      "    inet 172.17.0.2/16 brd 172.17.255.255 scope global eth0",
      "5: tun0: <POINTOPOINT,UP> mtu 1500",
      "    inet 198.18.0.1/16 scope global tun0",
      "===FP_MAC_WLAN===",
      "cat: /sys/class/net/wlan0/address: Permission denied",
      "===FP_MAC_ETH===",
      "02:42:AC:11:00:02",
      "===FP_SU===",
      "/system/xbin/su",
      "FOUND:/system/xbin/su",
      "===FP_PKGS===",
      "package:com.topjohnwu.magisk",
      "package:com.github.kr328.clash",
      "package:com.google.android.webview",
      "===FP_PKG_com.google.android.webview===",
      "    versionName=120.0.6099.144",
      "===FP_GLES===",
      "GLES: Google Inc. (Google), Android Emulator OpenGL ES Translator (SwiftShader)",
      "===FP_DRM===",
      "Widevine CDM securityLevel: L3",
      "===FP_BATTERY===",
      "  level: 100",
      "  temperature: 0",
      "  voltage: 5000",
      "  AC powered: true",
      "===FP_CPU===",
      "processor\t: 0",
      "processor\t: 1",
      "Hardware\t: redroid",
      "===FP_MEM===",
      "MemTotal:        4096000 kB",
      "MemAvailable:    2048000 kB",
      "===FP_SENSORS===",
      "Sensor List:",
      "0x00000001) Goldfish 3-axis Accelerometer | The Android Open Source Project",
      "===FP_FEATURES===",
      "feature:android.hardware.wifi",
    ].join("\n")

    const result = parseAdbFingerprintOutput(
      "127.0.0.1:5555",
      raw,
      1700000000000
    )
    expect(result.serial).toBe("127.0.0.1:5555")
    expect(result.summary.highRiskCount).toBeGreaterThanOrEqual(8)
    expect(result.summary.restrictedCount).toBe(1)

    const riskIds = result.risks.map((r) => r.id)
    expect(riskIds).toEqual(
      expect.arrayContaining([
        "build-test-keys",
        "build-type-debug",
        "emulator-prop",
        "ro-debuggable",
        "verified-boot",
        "bootloader-unlocked",
        "su-detected",
        "root-hook-pkgs",
        "proxy-pkgs",
        "software-gpu",
        "http-proxy",
        "vpn-active",
        "sim-absent",
        "few-sensors",
        "static-battery",
        "missing-hardware-features",
        "gms-missing",
      ])
    )

    const netGroup = result.groups.find((g) => g.id === "network")
    const wlanMac = netGroup?.items.find((i) => i.key === "net.mac.wlan0")
    expect(wlanMac).toMatchObject({
      status: "restricted",
      value: null,
    })
    const ethMac = netGroup?.items.find((i) => i.key === "net.mac.eth0")
    expect(ethMac).toMatchObject({
      status: "ok",
      value: "02:42:ac:11:00:02",
    })
    const idGroup = result.groups.find((g) => g.id === "identifiers")
    expect(idGroup?.items.find((i) => i.key === "drm.widevine")?.value).toBe(
      "Widevine · 安全级别 L3"
    )
    expect(
      idGroup?.items.find((i) => i.key === "pkg.com.google.android.webview")
        ?.value
    ).toBe("已安装 (120.0.6099.144)")
  })

  it("正式量产真机不误报高风险，并标记区域与 SIM 国家差异", () => {
    const raw = [
      "===FP_PROPS===",
      "[ro.build.fingerprint]: [google/husky/husky:15/AP3A.241005.015/12366759:user/release-keys]",
      "[ro.build.tags]: [release-keys]",
      "[ro.build.type]: [user]",
      "[ro.debuggable]: [0]",
      "[ro.secure]: [1]",
      "[ro.adb.secure]: [1]",
      "[ro.boot.verifiedbootstate]: [green]",
      "[ro.boot.flash.locked]: [1]",
      "[ro.hardware]: [husky]",
      "[ro.product.model]: [Pixel 8 Pro]",
      "[persist.sys.locale]: [zh-CN]",
      "[gsm.sim.state]: [READY]",
      "[gsm.sim.operator.iso-country]: [us]",
      "===FP_ANDROID_ID===",
      "abcdef1234567890",
      "===FP_HTTP_PROXY===",
      "null",
      "===FP_ADB_ENABLED===",
      "0",
      "===FP_PKGS===",
      "package:com.google.android.gms",
      "package:com.android.vending",
      "package:com.google.android.gsf",
      "package:com.google.android.webview",
      "===FP_GLES===",
      "GLES: ARM, Mali-G715, OpenGL ES 3.2",
      "===FP_BATTERY===",
      "  level: 78",
      "  temperature: 295",
      "===FP_SENSORS===",
      "Sensor List:",
      "0x01) Accelerometer | Bosch",
      "0x02) Gyroscope | Bosch",
      "0x03) Magnetometer | AKM",
      "0x04) Light | AMS",
      "0x05) Proximity | AMS",
      "===FP_FEATURES===",
      "feature:android.hardware.telephony",
      "feature:android.hardware.bluetooth",
      "feature:android.hardware.camera",
    ].join("\n")

    const result = parseAdbFingerprintOutput("2df5e8b4", raw, 1700000000000)
    expect(result.summary.highRiskCount).toBe(0)
    expect(result.summary.warnCount).toBe(0)
    expect(result.risks.map((r) => r.id)).toEqual(["locale-sim-mismatch"])
  })
})

describe("ui-login-parser", () => {
  it("解析 bounds 中心点并拒绝非法坐标", () => {
    expect(parseBoundsCenter("[40,420][680,500]")).toEqual({ x: 360, y: 460 })
    expect(parseBoundsCenter("[100,200][100,300]")).toBeNull()
    expect(parseBoundsCenter("invalid")).toBeNull()
  })

  it("识别 QQ 账号密码登录页的输入框、未勾选协议与登录按钮", () => {
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<hierarchy rotation="0">',
      '  <node class="android.widget.EditText" package="com.tencent.mobileqq" text="" hint="输入QQ号" resource-id="com.tencent.mobileqq:id/account" password="false" clickable="true" enabled="true" bounds="[48,300][672,390]" />',
      '  <node class="android.widget.EditText" package="com.tencent.mobileqq" text="" hint="输入QQ密码" resource-id="com.tencent.mobileqq:id/password" password="true" clickable="true" enabled="true" bounds="[48,420][672,510]" />',
      '  <node class="android.widget.CheckBox" package="com.tencent.mobileqq" text="" content-desc="同意用户协议" resource-id="com.tencent.mobileqq:id/protocol_check" checkable="true" checked="false" clickable="true" enabled="true" bounds="[48,540][96,588]" />',
      '  <node class="android.widget.TextView" package="com.tencent.mobileqq" text="已阅读并同意服务协议和隐私保护指引" bounds="[104,540][640,588]" />',
      '  <node class="android.widget.Button" package="com.tencent.mobileqq" text="登录" resource-id="com.tencent.mobileqq:id/login_btn" clickable="true" enabled="true" bounds="[48,620][672,710]" />',
      "</hierarchy>",
    ].join("\n")

    const match = findLoginElements(parseUiDumpXml(xml), "com.tencent.mobileqq")
    expect(match.usernameField?.center).toEqual({ x: 360, y: 345 })
    expect(match.passwordField?.center).toEqual({ x: 360, y: 465 })
    expect(match.agreementCheckbox?.center).toEqual({ x: 72, y: 564 })
    expect(match.loginButton?.center).toEqual({ x: 360, y: 665 })
    expect(match.verificationPrompt).toBeNull()
  })

  it("识别欢迎页入口登录按钮与安全验证提示", () => {
    const splashXml = [
      "<hierarchy>",
      '  <node class="android.widget.Button" package="com.tencent.mobileqq" text="登录" clickable="true" enabled="true" bounds="[48,1000][672,1090]" />',
      "</hierarchy>",
    ].join("\n")
    const splash = findLoginElements(
      parseUiDumpXml(splashXml),
      "com.tencent.mobileqq"
    )
    expect(splash.hasEditText).toBe(false)
    expect(splash.entryLoginButton?.center).toEqual({ x: 360, y: 1045 })

    const captchaXml = [
      "<hierarchy>",
      '  <node class="android.widget.TextView" package="com.tencent.mobileqq" text="请拖动下方滑块完成拼图" bounds="[40,300][680,360]" />',
      "</hierarchy>",
    ].join("\n")
    const captcha = findLoginElements(
      parseUiDumpXml(captchaXml),
      "com.tencent.mobileqq"
    )
    expect(captcha.verificationPrompt).toBe("拖动下方滑块")
  })
})

describe("AndroidQuickActionsStore", () => {
  it("首次初始化写入默认 QQ 预设，支持增删改查并把遗留 running 标记为 unknown", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-android-actions-"))
    const dbFile = path.join(dir, "settings.sqlite3")
    try {
      const store = new AndroidQuickActionsStore(dbFile)
      const seeded = store.listActions()
      expect(seeded.map((item) => item.id)).toEqual(["open-qq"])
      expect(seeded[0]?.packageName).toBe("com.tencent.mobileqq")

      const created = store.createAction(
        AndroidQuickActionUpsertBodySchema.parse({
          name: "打开设置",
          redroidId: 2,
          packageName: "com.android.settings",
          openScrcpy: false,
          autoLogin: false,
        })
      )
      expect(created.redroidId).toBe(2)

      const updated = store.updateAction(
        created.id,
        AndroidQuickActionUpsertBodySchema.parse({
          name: "打开系统设置",
          redroidId: 2,
          packageName: "com.android.settings",
          openScrcpy: true,
          autoLogin: false,
        })
      )
      expect(updated?.name).toBe("打开系统设置")

      const run = store.createRun({
        actionId: created.id,
        actionName: "打开系统设置",
        redroidId: 2,
        packageName: "com.android.settings",
        adbAddress: "127.0.0.1:5556",
        summary: "执行中",
        steps: [],
      })
      expect(run.status).toBe("running")

      // 删除默认 QQ 后重开库不应重新生成。
      expect(store.deleteAction("open-qq")).toBe(true)
      store.close()

      const reopened = new AndroidQuickActionsStore(dbFile)
      expect(reopened.listActions().map((item) => item.id)).toEqual([
        created.id,
      ])
      expect(reopened.getRun(run.id)?.status).toBe("unknown")
      reopened.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("Android 远程输入法地址解析与契约", () => {
  it("从 IP:端口 推导 Agent 地址并拒绝非 IP 或非法协议", () => {
    expect(deriveAndroidAgentUrl("192.168.1.89:5555")).toBe(
      "http://192.168.1.89:51510"
    )
    expect(deriveAndroidAgentUrl("2df5e8b4")).toBeNull()

    expect(
      resolveAndroidAgentUrl({
        serial: "2df5e8b4",
        agentUrl: "http://192.168.1.89:51510/",
      })
    ).toBe("http://192.168.1.89:51510")

    expect(() => resolveAndroidAgentUrl({ serial: "2df5e8b4" })).toThrowError(
      /不是局域网 IP 连接/
    )
    expect(() =>
      resolveAndroidAgentUrl({ agentUrl: "ftp://192.168.1.89:51510" })
    ).toThrowError(/http\/https/)
  })

  it("AndroidImeInputBodySchema 应用默认值并支持中文与按键码", () => {
    const parsed = AndroidImeInputBodySchema.parse({
      serial: "192.168.1.89:5555",
      text: "你好 HostDeck 🚀",
      editorAction: "send",
    })
    expect(parsed).toMatchInlineSnapshot(`
      {
        "autoSwitch": true,
        "clearFirst": false,
        "deleteCount": 0,
        "editorAction": "send",
        "metaState": 0,
        "restoreAfter": false,
        "serial": "192.168.1.89:5555",
        "text": "你好 HostDeck 🚀",
      }
    `)
  })
})

describe("parseRedroidDockerSections", () => {
  it("从 docker ps / inspect / stats 的 JSON 输出解析 redroid 状态", () => {
    const parsed = parseRedroidDockerSections({
      PS: [
        JSON.stringify({
          Names: "redroid-1",
          State: "running",
          Status: "Up 2 hours",
        }),
      ],
      RESTART: [
        JSON.stringify([
          {
            Name: "/redroid-1",
            HostConfig: { RestartPolicy: { Name: "unless-stopped" } },
          },
        ]),
      ],
      STATS: [
        JSON.stringify({
          Name: "redroid-1",
          MemUsage: "1.2GiB / 8GiB",
          CPUPerc: "12.5%",
        }),
      ],
    })
    expect(parsed.psContainers).toEqual([
      { name: "redroid-1", state: "running", status: "Up 2 hours" },
    ])
    expect(parsed.restartMap.get("redroid-1")).toBe("unless-stopped")
    expect(parsed.statsMap.get("redroid-1")).toEqual({
      mem: "1.2GiB / 8GiB",
      cpu: "12.5%",
    })
  })
})
