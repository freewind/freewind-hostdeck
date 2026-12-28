import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  decodeHuaweiJsString,
  HuaweiModemSession,
  isRandomMacAddress,
  parseDeviceInfo,
  parseDhcpStatic,
  parseFttrInfo,
  parseLanDevices,
  parseLanPorts,
  parseLoginFailureMessage,
  parseOpticInfo,
  parseSecurityState,
  parseTemperatureInfo,
  parseWanConnections,
  uw01ToDbm,
} from "./huawei-client"
import { ModemStore, toModemConfigView } from "./store"

const tempDirs: string[] = []

const createTempStore = (): ModemStore => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-modem-test-"))
  tempDirs.push(dir)
  return new ModemStore(path.join(dir, "settings.sqlite3"))
}

afterEach(() => {
  vi.unstubAllGlobals()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("Huawei optical modem parsers", () => {
  it("decodes escaped Huawei JS strings", () => {
    expect(decodeHuaweiJsString("V5\\x2e25\\x2eC00S223")).toBe("V5.25.C00S223")
    expect(decodeHuaweiJsString("\\x2d26\\x2e78")).toBe("-26.78")
    expect(decodeHuaweiJsString("\\u534e\\u4e3a@M6")).toBe("华为@M6")
  })

  it("detects locally administered random MAC addresses", () => {
    expect(isRandomMacAddress("76:b4:1d:94:f1:cc")).toBe(true)
    expect(isRandomMacAddress("4e:28:95:49:9e:98")).toBe(true)
    expect(isRandomMacAddress("30:56:0f:09:38:2d")).toBe(false)
    expect(isRandomMacAddress("00:0a:f5:11:11:b2")).toBe(false)
  })

  it("converts 0.1 uW to dBm", () => {
    expect(uw01ToDbm("21")).toBe("-26.78")
    expect(uw01ToDbm("7662")).toBe("-1.16")
    expect(uw01ToDbm("5173")).toBe("-2.86")
    expect(uw01ToDbm("0")).toBeNull()
  })

  it("parses device info including CPU cores and frequency", () => {
    const html = `
      var deviceCpuFrequence = 667;
      new stDeviceInfo("InternetGatewayDevice.DeviceInfo","48575443CB17BEB5","V1\\x2e0\\x2e4339\\x5fA","V5\\x2e25\\x2eC00S223","HN8156XR\\x2d10","HWTC","2026\\x2d03\\x2d21\\x5f05\\x3a34\\x3a47\\x20","00\\x3a99\\x3a1D\\x3aCC\\x3a74\\x3a48","desc","00991D","spec","E8C","XGpon","mfg","Linux\\x205\\x2e10\\x2e0","512","256","2")
    `
    expect(parseDeviceInfo(html)).toMatchInlineSnapshot(`
      {
        "accessType": "XGpon",
        "cpuCores": 2,
        "cpuFreqMhz": 667,
        "flashTotalMb": 256,
        "hardwareVersion": "V1.0.4339_A",
        "mac": "00:99:1D:CC:74:48",
        "memTotalMb": 512,
        "modelName": "HN8156XR-10",
        "releaseTime": "2026-03-21_05:34:47",
        "serialNumber": "48575443CB17BEB5",
        "softwareVersion": "V5.25.C00S223",
        "sysVersion": "Linux 5.10.0",
        "vendorId": "HWTC",
      }
    `)
  })

  it("parses temperatures and alarm log", () => {
    const js = `
      function getTemperatureData() {
        let temperatureData = 'soc\\x3a56\\x2coneThd\\x3a112\\x2ctwo\\x3a120\\x2cwifi2g\\x3a66\\x2coneThd\\x3a120\\x2ctwoThd\\x3a125\\x2cwifi5g\\x3a63\\x2coneThd\\x3a115\\x2ctwoThd\\x3a120\\x2coptic\\x3a52\\x2coneThd\\x3a87\\x2ctwoThd\\x3a93';
        let temperatureAlarmLog = '';
        return { realTimeData: temperatureData, temperatureAlarmLog: temperatureAlarmLog };
      }
    `
    expect(parseTemperatureInfo(js)).toMatchInlineSnapshot(`
      {
        "alarmLog": "",
        "optic": {
          "alarmThresholdC": 93,
          "currentC": 52,
          "warnThresholdC": 87,
        },
        "soc": {
          "alarmThresholdC": 120,
          "currentC": 56,
          "warnThresholdC": 112,
        },
        "wifi2g": {
          "alarmThresholdC": 125,
          "currentC": 66,
          "warnThresholdC": 120,
        },
        "wifi5g": {
          "alarmThresholdC": 120,
          "currentC": 63,
          "warnThresholdC": 115,
        },
      }
    `)
  })

  it("parses optic info, error rate, and OLT budget class", () => {
    const html = `
      var ontPonMode = 'gpon';
      var LinkStats = new Array(new stLinkStats("InternetGatewayDevice.WANDevice.1.X_HW_PonInterface.Stats","622960817816","4019075405187","1362863376","3471152289","1","0\\x2e000000\\x25"),null);
      var OpticInfoList = new Array(new OpticInfo("InternetGatewayDevice.X_HW_DEBUG.AMP.Optic","3\\x2e64\\x20","\\x2d26\\x2e78","3346","52","15","23121","21"),null);
      var OltOptics = new Array(new stOLTOpticInfo("InternetGatewayDevice.X_HW_DEBUG.AMP.OltOptic","N1","--","00000000"),null);
    `
    expect(parseOpticInfo(html)).toMatchInlineSnapshot(`
      {
        "biasMa": "15",
        "bytesReceived": "4019075405187",
        "bytesSent": "622960817816",
        "lanOpticStatus": null,
        "oltBudgetClass": "N1",
        "packetsReceived": "3471152289",
        "packetsSent": "1362863376",
        "ponMode": "gpon",
        "receivedErrNum": "1",
        "receivedErrRate": "0.000000%",
        "rxPowerDbm": "-26.78",
        "rxPowerUw": "21",
        "temperatureC": "52",
        "txPowerDbm": "3.64",
        "txPowerUw": "23121",
        "voltageMv": "3346",
      }
    `)
  })

  it("parses FTTR downlink optic and sub-gateway list", () => {
    const userOpticHtml = `
      var opticStatus = 'Up';
      var opticInfos = new Array(new UserOpticInfo("InternetGatewayDevice.LANDevice.1.X_HW_LANOpticInterfaceConfig.1.","7662","33100","14080","11000"),null);
      var allApAuth = '{ "List": [ { "ontId": "0", "authResult": "1", "sn": "48575443c01752b5", "lanMac": "C0:06:0C:CC:34:10", "dnOptRxPowerDbm": "5173" } ] }';
    `
    const coverHtml = `
      apDeviceList = new Array(new stApDevice("InternetGatewayDevice.X_HW_APDevice.1","HR8125XN-10","48575443C01752B5","V1.0.4408_A","V5.25.C00S223","1368:24:53","1","100","1","2.4G,5G","PON","C2:06:0C:CC:34:1C","C0:06:0C:CC:34:11","3","0","1","4","C0:06:0C:CC:34:10"),null);
    `
    expect(parseFttrInfo(userOpticHtml, coverHtml)).toMatchInlineSnapshot(`
      {
        "devices": [
          {
            "authResult": "1",
            "bands": "2.4G,5G",
            "hardwareVersion": "V1.0.4408_A",
            "mac": "C0:06:0C:CC:34:11",
            "modelName": "HR8125XN-10",
            "online": true,
            "rxPowerDbm": "-2.86",
            "serialNumber": "48575443C01752B5",
            "softwareVersion": "V5.25.C00S223",
            "uplinkType": "PON",
            "uptime": "1368:24:53",
          },
        ],
        "mainBiasMa": "22",
        "mainTempC": "55",
        "mainTxDbm": "-1.16",
        "mainVoltageMv": "3310",
        "status": "Up",
      }
    `)
  })

  it("parses LAN ports", () => {
    const html = `
      var geInfos = new Array(new GEInfo("InternetGatewayDevice.X_HW_DEBUG.AMP.LANPort.1.CommonConfig","1","2","1","1"),new GEInfo("InternetGatewayDevice.X_HW_DEBUG.AMP.LANPort.2.CommonConfig","0","0","0","1"),null);
      var userEthInfos = new Array(new LANStats("InternetGatewayDevice.X_HW_DEBUG.AMP.LANPort.1.Statistics","10","0","100","1","0","0","20","0","200","0","0","0"),new LANStats("InternetGatewayDevice.X_HW_DEBUG.AMP.LANPort.2.Statistics","0","0","0","0","0","0","0","0","0","0","0","0"),null);
    `
    expect(parseLanPorts(html)).toMatchInlineSnapshot(`
      [
        {
          "linked": true,
          "mode": "全双工",
          "port": 1,
          "rxBytes": "200",
          "speed": "1000 Mbps",
          "txBytes": "4294967396",
        },
        {
          "linked": false,
          "mode": "—",
          "port": 2,
          "rxBytes": "0",
          "speed": "未连接",
          "txBytes": "0",
        },
      ]
    `)
  })

  it("parses LAN devices and enriches DHCP static bindings", () => {
    const devHtml = `
      new USERDevice("d1","192.168.1.59","30:56:0f:09:38:2d","ONU1","DHCP","PC","Online","ETH","1:00","9700x-9","1","1","PC","","","0","","Win11","","2026-12-28T05:17:07Z");
      new USERDevice("d2","192.168.1.20","76:b4:1d:94:f1:cc","ONU1","DHCP","Phone","Offline","WIFI","1:00","iQOO-Z9x","1","0","Phone","","","0","","vivo","","2026-12-28T11:43:25Z");
    `
    const devices = parseLanDevices(devHtml)
    expect(devices).toHaveLength(2)
    expect(devices[0]?.isRandomMac).toBe(false)
    expect(devices[1]?.isRandomMac).toBe(true)

    const dhcpHtml = `
      var maxBindSize = 16;
      var Dhcps = new Array(new stDhcp("InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.DHCPStaticAddress.9","1","192.168.1.59","30:56:0f:09:38:2d"),null);
    `
    expect(parseDhcpStatic(dhcpHtml, devices)).toMatchInlineSnapshot(`
      {
        "bindings": [
          {
            "brand": "Win11",
            "domain": "InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.DHCPStaticAddress.9",
            "enabled": true,
            "hostName": "9700x-9",
            "ipAddress": "192.168.1.59",
            "isRandomMac": false,
            "macAddress": "30:56:0f:09:38:2d",
            "online": true,
          },
        ],
        "maxCount": 16,
      }
    `)
  })

  it("parses WAN IPv4 and IPv6 connections", () => {
    const wanHtml = `
      obj.IPWanList = new Array(new WanIP("InternetGatewayDevice.WANDevice.1.WANConnectionDevice.3.WANIPConnection.1","0","0","","","Connected","","","wan3","1","0","","Connected","IP_Bridged","DHCP","","","","0","","","43","50","4","","","OTHER","","0","3","1","0","50","Specified","0","1500","0","","","","","","0","1936145","0","","","***","0","","","","","","0","0","0","0","0","","0","0","","0"),null);
      obj.PPPWanList = new Array(new WanPPP("InternetGatewayDevice.WANDevice.1.WANConnectionDevice.2.WANPPPConnection.1","0","0","AlwaysOn","00:99:1D:CC:74:4A","Connected","ERROR_NONE","","wan2","1","1","","Connected","IP_Routed","100.64.58.137","100.64.0.1","1","","218.30.19.40\\x2c61.134.1.4","029017231148","***","AlwaysOn","4294967295","0","4294967295","0","","INTERNET","","0","180","2","1","1","\\x2d1","Specified","0","1492","BAS","DetectBidirectionally","60760","0","","37723","0","","","","","0","0","0","0","0","","0","0",""),null);
    `
    const wanV6Html = `
      obj.IPv6AddressList = new Array(new IPv6AddressInfo("InternetGatewayDevice.WANDevice.1.X_HW_ShowInterface.2.IPv6Address.1","Preferred","AutoConfigured","240e:358:407:f920::1","172800","259200","258245"),new IPv6AddressInfo("InternetGatewayDevice.WANDevice.1.X_HW_ShowInterface.2.IPv6Address.2","Preferred","LinkLocal","fe80::1","0","0","0"),null);
      obj.IPv6PrefixList = new Array(new IPv6PrefixInfo("InternetGatewayDevice.WANDevice.1.X_HW_ShowInterface.2.IPv6Prefix.1","PrefixDelegation","240e:35c:449:9100::/56","172800","259200","198444"),null);
      obj.IPv6WanInfoList = new Array(new IPv6WanInfo("InternetGatewayDevice.WANDevice.1.X_HW_ShowInterface.2","WAN","Connected","PPPoE","00:99:1D:CC:74:4A","65535","0","240e:f:a::6\\x2c240e:f:a00b::6","","","fe80::99","60761"),null);
    `
    const list = parseWanConnections(wanHtml, wanV6Html)
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({
      name: "wan2",
      protocol: "PPPoE",
      serviceList: "INTERNET",
      ipAddress: "100.64.58.137",
      dns: ["218.30.19.40", "61.134.1.4"],
      pppoeUsername: "029017231148",
      ipv6: {
        status: "Connected",
        addresses: ["240e:358:407:f920::1"],
        prefixes: ["240e:35c:449:9100::/56"],
        dns: ["240e:f:a::6", "240e:f:a00b::6"],
        gateway: "fe80::99",
      },
    })
    expect(list[1]).toMatchObject({
      name: "wan3",
      protocol: "IPoE",
      mode: "IP_Bridged",
      serviceList: "OTHER",
      vlanId: "43",
    })
  })

  it("parses security, LED and TR-069 state", () => {
    const state = parseSecurityState(
      "var FltsecLevel = '2';",
      "var IPv6Firewall = '1';",
      "var EnableLedSwitch = '0';",
      'new stCWMP("InternetGatewayDevice.ManagementServer","1","43200","t","http\\x3a\\x2f\\x2fdevacs.edatahome.com\\x3a9090/ACS","u","p","0")'
    )
    expect(state).toMatchInlineSnapshot(`
      {
        "ipv4FirewallLevel": "on",
        "ipv4FirewallRaw": "2",
        "ipv6FirewallEnabled": true,
        "ledMode": "on",
        "tr069Enabled": true,
        "tr069Interval": 43200,
        "tr069Url": "http://devacs.edatahome.com:9090/ACS",
      }
    `)
  })
})

describe("ModemStore", () => {
  it("seeds default config and preserves password when update leaves it empty", () => {
    const store = createTempStore()
    const initial = store.getConfig()
    expect(initial.baseUrl).toBe("http://192.168.1.1:8080")
    expect(initial.username).toBe("telecomadmin")
    expect(initial.pppoeUsername).toBe("029017231148")
    expect(initial.pppoePassword).toBe("")
    expect(toModemConfigView(initial).hasPassword).toBe(true)
    expect("password" in toModemConfigView(initial)).toBe(false)

    const updated = store.updateConfig({
      name: "客厅主光猫",
      baseUrl: "http://192.168.1.1:8080/",
      username: "telecomadmin",
      password: "",
      pppoeUsername: "029017231148",
      pppoePassword: "real-pppoe-password",
      pppoeNote: "电信客服确认",
    })
    expect(updated.name).toBe("客厅主光猫")
    expect(updated.baseUrl).toBe("http://192.168.1.1:8080")
    expect(updated.password).toBe(initial.password)
    expect(updated.pppoePassword).toBe("real-pppoe-password")
    expect(updated.pppoeNote).toBe("电信客服确认")

    const rotated = store.updateConfig({
      name: "客厅主光猫",
      baseUrl: "http://192.168.1.1:8080",
      username: "useradmin",
      password: "new-password",
    })
    expect(rotated.username).toBe("useradmin")
    expect(rotated.password).toBe("new-password")
    expect(rotated.pppoePassword).toBe("real-pppoe-password")
    store.close()
  })
})

describe("Huawei login failure classification & token logout", () => {
  it("distinguishes s1321 concurrent login conflict from wrong password", () => {
    expect(
      parseLoginFailureMessage(
        `<script>document.write(PrompterDes['s1321']);</script>`,
        { loginTimes: 0, lockLeftSeconds: 0, errLoginLockNum: 3 }
      )
    ).toEqual({
      status: 409,
      message:
        "光猫提示：已达最大用户数或当前账号已在其他设备/浏览器登录，请稍后或退出另一端后重试",
    })

    expect(
      parseLoginFailureMessage("<html></html>", {
        loginTimes: 1,
        lockLeftSeconds: 0,
        errLoginLockNum: 3,
      })
    ).toEqual({
      status: 403,
      message: "账号或密码错误（已失败 1/3 次）",
    })

    expect(
      parseLoginFailureMessage("<html></html>", {
        loginTimes: 3,
        lockLeftSeconds: 60,
        errLoginLockNum: 3,
      })
    ).toEqual({
      status: 403,
      message: "账号或密码错误，光猫已触发锁定（剩余 60 秒）",
    })

    expect(
      parseLoginFailureMessage("<html></html>", {
        loginTimes: 0,
        lockLeftSeconds: 0,
        errLoginLockNum: 3,
      })
    ).toEqual({
      status: 409,
      message:
        "光猫未返回登录会话（失败计数 0/3，可能是并发会话冲突或光猫页面异常）",
    })
  })

  it("fetches GetRandToken.asp and posts logout.cgi with x.X_HW_Token", async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = []
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({
        url,
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
      })
      if (url.endsWith("/html/ssmp/common/GetRandToken.asp")) {
        return new Response("\uFEFFabc123token\n", { status: 200 })
      }
      return new Response("ok", { status: 200 })
    })
    vi.stubGlobal("fetch", fetchMock)

    const session = new HuaweiModemSession(
      "http://192.168.1.1:8080",
      "CookieHttp=sid=test",
      "telecomadmin",
      "SHXCT",
      "029",
      "HN8156XR-10"
    )
    await session.logout()

    expect(calls).toEqual([
      {
        url: "http://192.168.1.1:8080/html/ssmp/common/GetRandToken.asp",
        method: "POST",
        body: "",
      },
      {
        url: "http://192.168.1.1:8080/logout.cgi?RequestFile=html/logout.html",
        method: "POST",
        body: "x.X_HW_Token=abc123token",
      },
    ])
  })
})
