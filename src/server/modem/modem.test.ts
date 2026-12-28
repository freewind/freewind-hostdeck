import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  decodeHuaweiJsString,
  parseDeviceInfo,
  parseOpticInfo,
  parseSecurityState,
  parseWanConnections,
} from "./huawei-client"
import { ModemStore, toModemConfigView } from "./store"

const tempDirs: string[] = []

const createTempStore = (): ModemStore => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-modem-test-"))
  tempDirs.push(dir)
  return new ModemStore(path.join(dir, "settings.sqlite3"))
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("Huawei optical modem parsers", () => {
  it("decodes escaped Huawei JS strings", () => {
    expect(decodeHuaweiJsString("V5\\x2e25\\x2eC00S223")).toBe("V5.25.C00S223")
    expect(decodeHuaweiJsString("\\x2d26\\x2e78")).toBe("-26.78")
  })

  it("parses device info", () => {
    const html = `
      new stDeviceInfo("InternetGatewayDevice.DeviceInfo","48575443CB17BEB5","V1\\x2e0\\x2e4339\\x5fA","V5\\x2e25\\x2eC00S223","HN8156XR\\x2d10","HWTC","2026\\x2d03\\x2d21\\x5f05\\x3a34\\x3a47\\x20","00\\x3a99\\x3a1D\\x3aCC\\x3a74\\x3a48","desc","00991D","spec","E8C","XGpon","mfg","Linux\\x205\\x2e10\\x2e0","512","256","2")
    `
    expect(parseDeviceInfo(html)).toMatchInlineSnapshot(`
      {
        "accessType": "XGpon",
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

  it("parses optic info and PON link stats", () => {
    const html = `
      var ontPonMode = 'gpon';
      var LinkStats = new Array(new stLinkStats("InternetGatewayDevice.WANDevice.1.X_HW_PonInterface.Stats","622960817816","4019075405187","1362863376","3471152289","1","0\\x2e000000\\x25"),null);
      var OpticInfoList = new Array(new OpticInfo("InternetGatewayDevice.X_HW_DEBUG.AMP.Optic","3\\x2e64\\x20","\\x2d26\\x2e78","3346","52","15","23121","21"),null);
    `
    expect(parseOpticInfo(html)).toMatchInlineSnapshot(`
      {
        "biasMa": "15",
        "bytesReceived": "4019075405187",
        "bytesSent": "622960817816",
        "lanOpticStatus": null,
        "ponMode": "gpon",
        "rxPowerDbm": "-26.78",
        "rxPowerUw": "21",
        "temperatureC": "52",
        "txPowerDbm": "3.64",
        "txPowerUw": "23121",
        "voltageMv": "3346",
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
    expect(toModemConfigView(initial).hasPassword).toBe(true)
    expect("password" in toModemConfigView(initial)).toBe(false)

    const updated = store.updateConfig({
      name: "客厅主光猫",
      baseUrl: "http://192.168.1.1:8080/",
      username: "telecomadmin",
      password: "",
    })
    expect(updated.name).toBe("客厅主光猫")
    expect(updated.baseUrl).toBe("http://192.168.1.1:8080")
    expect(updated.password).toBe(initial.password)

    const rotated = store.updateConfig({
      name: "客厅主光猫",
      baseUrl: "http://192.168.1.1:8080",
      username: "useradmin",
      password: "new-password",
    })
    expect(rotated.username).toBe("useradmin")
    expect(rotated.password).toBe("new-password")
    store.close()
  })
})
