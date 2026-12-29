import { describe, expect, it } from "vitest"
import { buildUnifiedAndroidDevices } from "./device-list"

describe("buildUnifiedAndroidDevices", () => {
  it("合并真机、AVD 与 Redroid，去重并按可操作性排序", () => {
    const items = buildUnifiedAndroidDevices({
      adbDevices: [
        {
          serial: "2df5e8b4",
          state: "device",
          rawState: "device",
          transport: "usb",
          model: "MI_6",
          product: "lineage_sagit",
          device: "sagit",
          usb: "128-1",
          transportId: "5",
        },
        {
          serial: "127.0.0.1:15555",
          state: "unauthorized",
          rawState: "unauthorized",
          transport: "tcp",
          model: null,
          product: null,
          device: null,
          usb: null,
          transportId: "2",
        },
        {
          serial: "emulator-5554",
          state: "device",
          rawState: "device",
          transport: "emulator",
          model: "sdk_gphone",
          product: "sdk_gphone",
          device: "emu64x",
          usb: null,
          transportId: "9",
        },
        {
          serial: "127.0.0.1:5555",
          state: "device",
          rawState: "device",
          transport: "tcp",
          model: "redroid",
          product: "redroid",
          device: "redroid",
          usb: null,
          transportId: "11",
        },
      ],
      scrcpySessions: [
        {
          pid: 999,
          serial: "127.0.0.1:5555",
          elapsed: "00:10",
          rssBytes: 50_000_000,
          command: "scrcpy -s 127.0.0.1:5555 --no-audio",
          logTarget: "scrcpy-127.0.0.1_5555",
        },
      ],
      avds: [
        {
          name: "Light_1",
          displayName: "Light_1",
          apiLevel: "35",
          abi: "x86_64",
          systemImage: null,
          cores: 2,
          ramMb: 1536,
          width: 720,
          height: 1280,
          dpi: 320,
          gpuMode: "auto",
          running: true,
          serial: "emulator-5554",
          port: 5554,
          bootCompleted: true,
          pid: 123,
          rssBytes: 1_000_000_000,
        },
        {
          name: "Light_2",
          displayName: "Light_2",
          apiLevel: "35",
          abi: "x86_64",
          systemImage: null,
          cores: 2,
          ramMb: 1536,
          width: 720,
          height: 1280,
          dpi: 320,
          gpuMode: "auto",
          running: false,
          serial: null,
          port: null,
          bootCompleted: false,
          pid: null,
          rssBytes: null,
        },
      ],
      redroidVm: {
        limaInstalled: true,
        vmName: "redroid",
        exists: true,
        running: true,
        status: "Running",
        vmType: "vz",
        cpus: 4,
        memoryTotalBytes: 4_000_000_000,
        memoryUsedBytes: 1_000_000_000,
        memoryAvailableBytes: 3_000_000_000,
        diskBytes: 20_000_000_000,
        dockerReady: true,
        binderReady: true,
        binderDevices: ["/dev/binderfs/binder"],
        imageInstalled: true,
        imageName: "redroid/redroid:12.0.0_mindthegapps_magisk",
        autoStart: false,
      },
      redroidContainers: [
        {
          id: 1,
          name: "redroid-1",
          status: "Up 2 minutes",
          state: "running",
          running: true,
          port: 5555,
          adbAddress: "127.0.0.1:5555",
          adbConnected: true,
          bootCompleted: true,
          memoryUsageText: "420MiB / 4GiB",
          cpuPercent: "5%",
          resolution: null,
          restartPolicy: "no",
          scrcpyCommand: "scrcpy -s 127.0.0.1:5555 --no-audio",
          adbCommand: "adb connect 127.0.0.1:5555",
        },
      ],
    })

    // emulator-5554 与 127.0.0.1:5555 已合并到 AVD / Redroid，总数应为 5 而非 7
    expect(items.map((item) => item.key)).toEqual([
      "redroid:1", // 投屏中最靠前
      "avd:Light_1", // 在线
      "adb:2df5e8b4", // 在线
      "adb:127.0.0.1:15555", // 未授权
      "avd:Light_2", // 已停止可启动
    ])
    expect(items[0]?.scrcpySession?.pid).toBe(999)
    expect(items[2]?.title).toBe("MI 6")
  })

  it("Lima VM 已创建但停止时展示可启动的 redroid-1 占位项", () => {
    const items = buildUnifiedAndroidDevices({
      adbDevices: [],
      scrcpySessions: [],
      avds: [],
      redroidVm: {
        limaInstalled: true,
        vmName: "redroid",
        exists: true,
        running: false,
        status: "Stopped",
        vmType: "vz",
        cpus: 4,
        memoryTotalBytes: 4_000_000_000,
        memoryUsedBytes: null,
        memoryAvailableBytes: null,
        diskBytes: 20_000_000_000,
        dockerReady: false,
        binderReady: false,
        binderDevices: [],
        imageInstalled: false,
        imageName: "redroid/redroid:12.0.0_mindthegapps_magisk",
        autoStart: false,
      },
      redroidContainers: [],
    })

    expect(items).toHaveLength(1)
    expect(items[0]?.isRedroidPlaceholder).toBe(true)
    expect(items[0]?.statusLabel).toBe("VM 已停止")
  })
})
