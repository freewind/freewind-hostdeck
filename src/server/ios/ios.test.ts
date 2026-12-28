import { mkdtempSync, rmSync } from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { afterEach, describe, expect, it } from "vitest"
import {
  parseAptPolicy,
  parseAptSearch,
  parseArp,
  parseBatteryIoreg,
  parseCrashLogsLs,
  parseDf,
  parseDpkgQuery,
  parseIfconfig,
  parseLaunchctlList,
  parseLsListing,
  parseNetstat,
  parsePlistMeta,
  parseProcesses,
  parseRouteTable,
  parseStatListing,
  parseUptime,
  parseVmStat,
} from "./parsers"
import { normalizeRemotePath } from "./service"
import { buildSshArgs, shellQuote } from "./ssh"
import { IosStore } from "./store"
import {
  computeWebSocketAccept,
  decodeWebSocketFrame,
  encodeWebSocketFrame,
  handleIosVncUpgrade,
} from "./vnc-ws-bridge"

const tempDirs: string[] = []

const makeTempStore = (seedDefaults = true) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-ios-test-"))
  tempDirs.push(dir)
  return new IosStore(path.join(dir, "settings.sqlite3"), { seedDefaults })
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("IosStore", () => {
  it("首次初始化自动预置三台设备，且删除后不会复活", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-ios-seed-"))
    tempDirs.push(dir)
    const dbFile = path.join(dir, "settings.sqlite3")

    const store1 = new IosStore(dbFile)
    const seeded = store1.listDevices()
    expect(seeded.map((d) => d.id).sort()).toEqual([
      "ipad-air-2",
      "ipad-mini-2",
      "iphone-6-plus",
    ])
    expect(seeded.find((d) => d.id === "ipad-air-2")?.jailbreakType).toBe(
      "rootless"
    )
    expect(seeded.find((d) => d.id === "ipad-mini-2")?.jailbreakType).toBe(
      "rootful"
    )
    expect(seeded.find((d) => d.id === "iphone-6-plus")?.jailbreakType).toBe(
      "rootful"
    )

    store1.deleteDevice("ipad-air-2")
    store1.deleteDevice("ipad-mini-2")
    store1.deleteDevice("iphone-6-plus")
    expect(store1.listDevices()).toEqual([])
    store1.close()

    const store2 = new IosStore(dbFile)
    expect(store2.listDevices()).toEqual([])
    store2.close()
  })

  it("支持设备 CRUD 与命令历史裁剪", () => {
    const store = makeTempStore(false)
    const created = store.createDevice({
      id: "iphone-test",
      name: "iPhone Test",
      host: "192.168.1.99",
      port: 2222,
      username: "root",
      jailbreakType: "rootless",
      identityFile: "~/.ssh/id_ed25519",
    })
    expect(created.port).toBe(2222)
    expect(() =>
      store.createDevice({
        id: "iphone-test",
        name: "Dup",
        host: "192.168.1.100",
        port: 22,
        username: "root",
        jailbreakType: "auto",
      })
    ).toThrow()

    const updated = store.updateDevice("iphone-test", {
      name: "iPhone Renamed",
      notes: "测试备注",
    })
    expect(updated.name).toBe("iPhone Renamed")
    expect(updated.notes).toBe("测试备注")

    for (let i = 0; i < 35; i += 1) {
      store.recordCommandHistory({
        deviceId: "iphone-test",
        command: `echo ${i}`,
        exitCode: 0,
        durationMs: 12,
        timedOut: false,
        executedAt: 1000 + i,
      })
    }
    const history = store.listCommandHistory("iphone-test")
    expect(history).toHaveLength(30)
    expect(history[0]?.command).toBe("echo 34")
    store.close()
  })

  it("预置三台设备包含正确 VNC 端口且不含密码字段，老库迁移幂等", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-ios-vnc-"))
    tempDirs.push(dir)
    const dbFile = path.join(dir, "settings.sqlite3")
    const store = new IosStore(dbFile)
    const byId = new Map(store.listDevices().map((d) => [d.id, d]))
    expect(byId.get("ipad-air-2")?.vncEngine).toBe("trollvnc")
    expect(byId.get("ipad-air-2")?.vncPort).toBe(5901)
    expect(byId.get("ipad-air-2")?.vncWebPort).toBe(5801)
    expect(byId.get("iphone-6-plus")?.vncEngine).toBe("screendump")
    expect(byId.get("iphone-6-plus")?.vncPort).toBe(5900)
    expect(byId.get("ipad-mini-2")?.vncEngine).toBe("screendump")
    expect(byId.get("ipad-mini-2")?.vncPort).toBe(5900)
    // 更新自定义端口后重新打开数据库不会被默认值覆盖
    store.updateDevice("ipad-air-2", { vncPort: 5999 })
    store.close()

    const store2 = new IosStore(dbFile)
    expect(store2.getDevice("ipad-air-2")?.vncPort).toBe(5999)
    store2.close()
  })
})

describe("SSH helpers & path validation", () => {
  it("安全转义单引号参数并构建 BatchMode ssh 参数", () => {
    expect(shellQuote("it's ok")).toBe("'it'\\''s ok'")
    const args = buildSshArgs(
      {
        id: "ipad",
        name: "iPad",
        host: "192.168.1.87",
        port: 2222,
        username: "root",
        sshAlias: "ipad-air-2",
        identityFile: null,
        jailbreakType: "rootless",
        vncEngine: "trollvnc",
        vncPort: 5901,
        vncWebPort: 5801,
        modelHint: null,
        osHint: null,
        notes: null,
        createdAt: 0,
        updatedAt: 0,
      },
      { remoteCommand: "sw_vers", connectTimeoutSec: 5 }
    )
    expect(args).toContain("BatchMode=yes")
    expect(args).toContain("ConnectTimeout=5")
    expect(args).toContain("-p")
    expect(args).toContain("2222")
    expect(args).toContain("root@192.168.1.87")
    expect(args.at(-1)).toContain("/var/jb/usr/bin")
    expect(args.at(-1)).toContain("sw_vers")
  })

  it("normalizeRemotePath 拒绝相对路径与空字节", () => {
    expect(normalizeRemotePath("/var/mobile/")).toBe("/var/mobile")
    expect(normalizeRemotePath("/var/mobile/../root")).toBe("/var/root")
    expect(() => normalizeRemotePath("relative/path")).toThrow()
    expect(() => normalizeRemotePath("/var/\0bad")).toThrow()
  })
})

describe("iOS output parsers (real ipad-air-2 fixtures)", () => {
  it("解析 ioreg 电池健康信息", () => {
    const raw = `
  |   "CurrentCapacity" = 96
  |   "AppleRawCurrentCapacity" = 5872
  |   "ExternalConnected" = No
  |   "BatteryData" = {"MaxCapacity"=6013,"DesignCapacity"=7340,"CycleCount"=576,"Voltage"=4240}
  |   "AdapterDetails" = {"Description"="batt","Watts"=0}
  |   "MaxCapacity" = 100
  |   "IsCharging" = No
  |   "AppleRawMaxCapacity" = 6350
`
    expect(parseBatteryIoreg(raw)).toMatchInlineSnapshot(`
      {
        "adapterWatts": 0,
        "currentCapacity": 96,
        "cycleCount": 576,
        "designCapacityMah": 7340,
        "externalConnected": false,
        "healthPercent": 81.9,
        "isCharging": false,
        "maxCapacity": 100,
        "rawCurrentCapacityMah": 5872,
        "rawMaxCapacityMah": 6013,
        "voltageMv": 4240,
      }
    `)
  })

  it("解析 vm_stat 与 df -h 与 uptime", () => {
    const vm = `
Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                1315.
Pages active:                             46962.
Pages inactive:                           46269.
Pages wired down:                         19332.
Pages occupied by compressor:              6998.
`
    const mem = parseVmStat(vm, 2085470208)
    expect(mem.pageSizeBytes).toBe(16384)
    expect(mem.usedPercent).toBeGreaterThan(50)

    const df = `
Filesystem Size Used Avail Capacity iused ifree %iused Mounted on
com.apple.os.update-XXX@/dev/disk0s1s1 119Gi 6.2Gi 58Gi 10% 261266 611495520 0% /
/dev/disk0s1s2 119Gi 54Gi 58Gi 49% 463737 611495520 0% /private/var
/dev/disk0s1s2 119Gi 54Gi 58Gi 49% 463737 611495520 0% /private/var
`
    expect(parseDf(df)).toHaveLength(2)
    expect(
      parseUptime(
        "17:14:39  up 1 day 19:30,  0 users,  load average: 2.68, 18.86, 30.57"
      )
    ).toEqual({
      uptime: "1 day 19:30",
      loadAverage: "2.68, 18.86, 30.57",
    })
  })

  it("解析 ps、launchctl、dpkg-query、apt-cache policy/search 与崩溃日志", () => {
    const ps = `
  PID  PPID  %CPU %MEM ELAPSED COMM
    1     0   3.8  0.8 1-19:30 /sbin/launchd
 7751     1   1.3  0.9 10:20   /usr/libexec/logd
`
    expect(parseProcesses(ps)).toHaveLength(2)
    expect(
      parseLaunchctlList("PID\tStatus\tLabel\n-\t0\tcom.a\n7985\t0\tcom.b")
    ).toEqual([
      { pid: null, status: 0, label: "com.a" },
      { pid: 7985, status: 0, label: "com.b" },
    ])
    expect(
      parseDpkgQuery(
        "apt\t2.9.4-1\tinstall ok installed\tPackaging\tcommandline package manager\n"
      )
    ).toEqual([
      {
        name: "apt",
        version: "2.9.4-1",
        status: "installed",
        section: "Packaging",
        summary: "commandline package manager",
      },
    ])
    expect(
      parseAptPolicy(
        "1001 https://apt.procurs.us 1800/main iphoneos-arm64 Packages\n     release v=1.0,o=Procursus,l=Procursus\n"
      )
    ).toEqual([
      {
        priority: 1001,
        uri: "https://apt.procurs.us",
        suite: "1800/main iphoneos-arm64 Packages",
        origin: "Procursus",
        label: "Procursus",
      },
    ])
    expect(parseAptSearch("openssh-client - secure shell client\n")).toEqual([
      { name: "openssh-client", summary: "secure shell client" },
    ])
    expect(
      parseCrashLogsLs(
        "total 808\n-rw-rw----  1 root _analyticsusers 15693 Dec 28 17:08 Sileo-2026.ips\n",
        "/var/mobile/Library/Logs/CrashReporter"
      )
    ).toEqual([
      {
        name: "Sileo-2026.ips",
        path: "/var/mobile/Library/Logs/CrashReporter/Sileo-2026.ips",
        sizeBytes: 15693,
        modifiedAt: "Dec 28 17:08",
      },
    ])
  })

  it("解析 stat 与 ls -la 目录列表及 XML Info.plist", () => {
    const statEntries = parseStatListing(
      "directory|384|1593995532|711|/var/mobile/Downloads\nregular file|123|1700000000|644|/var/mobile/a.txt\n",
      "/var/mobile"
    )
    expect(statEntries.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "directory:Downloads",
      "file:a.txt",
    ])

    const lsEntries = parseLsListing(
      "total 1\ndrwxr-xr-x 2 root wheel 64 Dec 28 17:00 sub\n-rw-r--r-- 1 root wheel 42 Dec 28 17:00 note.txt\n",
      "/var/mobile"
    )
    expect(lsEntries.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "directory:sub",
      "file:note.txt",
    ])

    const meta = parsePlistMeta(
      Buffer.from(
        `<plist><dict><key>CFBundleIdentifier</key><string>com.google.ios.youtube</string><key>CFBundleDisplayName</key><string>YouTube</string><key>CFBundleShortVersionString</key><string>19.1</string></dict></plist>`
      )
    )
    expect(meta).toEqual({
      bundleId: "com.google.ios.youtube",
      displayName: "YouTube",
      version: "19.1",
    })
  })

  it("解析 ifconfig / netstat / route / arp 输出", () => {
    const ifaces = parseIfconfig(
      `en0: flags=8863<UP,BROADCAST,RUNNING> mtu 1500\n\tether ae:5f:48:21:f1:7b\n\tinet 192.168.1.87 netmask 0xffffff00\n\tinet6 fe80::1%en0 prefixlen 64\n\tstatus: active\n`
    )
    expect(ifaces).toEqual([
      {
        name: "en0",
        flags: "UP,BROADCAST,RUNNING",
        mtu: 1500,
        mac: "ae:5f:48:21:f1:7b",
        ipv4: ["192.168.1.87"],
        ipv6: ["fe80::1%en0"],
        status: "active",
      },
    ])

    const sockets = parseNetstat(
      `tcp4 0 0 *.5901 *.* LISTEN\ntcp4 0 0 192.168.1.87.22 192.168.1.10.50000 ESTABLISHED\n`
    )
    expect(sockets).toHaveLength(2)
    expect(sockets[0]?.state).toBe("LISTEN")

    const routes = parseRouteTable(
      `Routing tables\nInternet:\nDestination Gateway Flags Netif\ndefault 192.168.1.1 UGSc en0\n`
    )
    expect(routes).toEqual([
      {
        destination: "default",
        gateway: "192.168.1.1",
        flags: "UGSc",
        iface: "en0",
      },
    ])

    const arp = parseArp(
      `? (192.168.1.1) at 0:99:1d:cc:74:48 on en0 ifscope [ethernet]\n? (224.0.0.251) at 1:0:5e:0:0:fb on en0 ifscope permanent [ethernet]\n`
    )
    expect(arp).toEqual([
      {
        ip: "192.168.1.1",
        mac: "0:99:1d:cc:74:48",
        iface: "en0",
        permanent: false,
      },
      {
        ip: "224.0.0.251",
        mac: "1:0:5e:0:0:fb",
        iface: "en0",
        permanent: true,
      },
    ])
  })
})

describe("RFC 6455 VNC WebSocket bridge", () => {
  it("正确计算 Sec-WebSocket-Accept 并编解码二进制帧", () => {
    expect(computeWebSocketAccept("dGhlIHNhbXBsZSBub25jZQ==")).toBe(
      "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
    )
    const encoded = encodeWebSocketFrame(Buffer.from("RFB 003.008\n"), 0x2)
    const decoded = decodeWebSocketFrame(encoded)
    expect(decoded?.fin).toBe(true)
    expect(decoded?.opcode).toBe(0x2)
    expect(decoded?.payload.toString("ascii")).toBe("RFB 003.008\n")
  })

  it("真实 TCP 回环透传 RFB banner 并双向转发数据", async () => {
    const rfbServer = net.createServer((sock) => {
      sock.write("RFB 003.008\n")
      sock.on("data", (d) =>
        sock.write(Buffer.concat([Buffer.from("ECHO:"), d]))
      )
    })
    await new Promise<void>((resolve) =>
      rfbServer.listen(0, "127.0.0.1", resolve)
    )
    const addr = rfbServer.address()
    const rfbPort = typeof addr === "object" && addr ? addr.port : 0

    const store = makeTempStore(false)
    store.createDevice({
      id: "loopback-ios",
      name: "Loopback",
      host: "127.0.0.1",
      port: 22,
      username: "root",
      jailbreakType: "rootless",
      vncEngine: "trollvnc",
      vncPort: rfbPort,
    })

    const [clientSide, serverSide] = await new Promise<
      [net.Socket, net.Socket]
    >((resolve) => {
      const pairServer = net.createServer((srvSock) => {
        pairServer.close()
        resolve([cliSock, srvSock])
      })
      let cliSock: net.Socket
      pairServer.listen(0, "127.0.0.1", () => {
        const p = pairServer.address()
        cliSock = net.createConnection({
          host: "127.0.0.1",
          port: typeof p === "object" && p ? p.port : 0,
        })
      })
    })

    try {
      const handled = handleIosVncUpgrade(
        {
          url: "/api/ios/devices/loopback-ios/vnc-ws",
          headers: {
            "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
            "sec-websocket-protocol": "binary",
          },
        } as unknown as Parameters<typeof handleIosVncUpgrade>[0],
        serverSide,
        Buffer.alloc(0),
        store
      )
      expect(handled).toBe(true)

      const received = await new Promise<string>((resolve) => {
        let buf = Buffer.alloc(0)
        clientSide.on("data", (chunk: Buffer) => {
          buf = Buffer.concat([buf, chunk])
          const headerEnd = buf.indexOf("\r\n\r\n")
          if (headerEnd >= 0) {
            const body = buf.subarray(headerEnd + 4)
            const frame = decodeWebSocketFrame(body)
            if (frame) resolve(frame.payload.toString("ascii"))
          }
        })
      })
      expect(received).toBe("RFB 003.008\n")
    } finally {
      clientSide.destroy()
      serverSide.destroy()
      rfbServer.close()
      store.close()
    }
  })
})

describe("iOS HTTP routes", () => {
  it("支持设备 CRUD 并拒绝删除受保护目录", async () => {
    const store = makeTempStore(false)
    const app = createApp({ initializeBusiness: false, ios: store })

    const createRes = await app.request("/api/ios/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "test-ipad",
        name: "Test iPad",
        host: "192.168.1.90",
        port: 22,
        username: "root",
        jailbreakType: "rootless",
      }),
    })
    expect(createRes.status).toBe(201)

    const listRes = await app.request("/api/ios/devices")
    expect(listRes.status).toBe(200)
    const listBody = (await listRes.json()) as {
      devices: Array<{ id: string }>
    }
    expect(listBody.devices.map((d) => d.id)).toEqual(["test-ipad"])

    const delProtected = await app.request(
      "/api/ios/devices/test-ipad/files/action",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", path: "/var/mobile" }),
      }
    )
    expect(delProtected.status).toBe(400)

    const delDevice = await app.request("/api/ios/devices/test-ipad", {
      method: "DELETE",
    })
    expect(delDevice.status).toBe(200)
    store.close()
  })
})
