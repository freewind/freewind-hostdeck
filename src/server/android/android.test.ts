import {
  AndroidAdbConnectionBodySchema,
  AndroidAdbPackageActionBodySchema,
  AndroidScrcpyStartBodySchema,
} from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import {
  buildScrcpyArgs,
  formatScrcpyCommand,
  parseScrcpyProcesses,
} from "./scrcpy-service"
import { parseAdbDevicesOutput } from "./shared"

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
  })
})
