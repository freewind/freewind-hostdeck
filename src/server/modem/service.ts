import { PublicOperationError } from "@server/common/public-error"
import type {
  ActionResponse,
  ModemOverview,
  ModemTestResult,
  SetModemLedBody,
  SetModemSecurityBody,
  TestModemConnectionBody,
} from "@shared/api-contract"
import {
  parseDeviceInfo,
  parseDmzRules,
  parseOpticInfo,
  parsePortMappings,
  parseSecurityState,
  parseWanConnections,
  testModemCredentials,
  withModemSession,
} from "./huawei-client"
import { type ModemStore, toModemConfigView } from "./store"

const FIREWALL_LEVEL_TO_RAW = {
  off: "1",
  on: "2",
  dos: "3",
} as const

export const fetchModemOverviewFromDevice = async (
  store: ModemStore
): Promise<ModemOverview> => {
  const config = store.getConfig()
  return withModemSession(
    {
      baseUrl: config.baseUrl,
      username: config.username,
      password: config.password,
    },
    async (session) => {
      const optionalGet = async (pagePath: string): Promise<string> => {
        try {
          return await session.getText(pagePath)
        } catch {
          return ""
        }
      }

      const [
        deviceHtml,
        opticHtml,
        wanHtml,
        wanV6Html,
        v4FwHtml,
        v6FwHtml,
        ledHtml,
        tr069Html,
        dmzHtml,
        pmHtml,
      ] = await Promise.all([
        session.getText("/html/ssmp/deviceinfo/e8cdeviceinfo.asp"),
        optionalGet("/html/amp/opticinfo/e8ceponlink.asp"),
        optionalGet("/html/bbsp/common/wan_list_cache_wan.asp"),
        optionalGet("/html/bbsp/common/wan_list_cache_wanipv6.asp"),
        optionalGet("/html/bbsp/firewalllevel/firewalle8c.asp"),
        optionalGet("/html/bbsp/ipv6firewall/firewall.asp"),
        optionalGet("/html/ssmp/ledcfg/ledcfg.asp"),
        optionalGet("/html/ssmp/tr069/tr069e8c.asp"),
        optionalGet("/html/bbsp/dmz/dmze8c.asp"),
        optionalGet("/html/bbsp/portmapping/portmappingolde8c.asp"),
      ])

      const wanConnections = parseWanConnections(wanHtml, wanV6Html)
      const wanByDomain = new Map(
        wanConnections.map((item) => [item.domain, item.name])
      )

      return {
        sampledAt: Date.now(),
        role: session.role,
        cfgMode: session.cfgMode,
        area: session.area,
        config: toModemConfigView(config),
        device: parseDeviceInfo(deviceHtml),
        optic: parseOpticInfo(opticHtml),
        wanConnections,
        security: parseSecurityState(v4FwHtml, v6FwHtml, ledHtml, tr069Html),
        dmzRules: parseDmzRules(dmzHtml, wanByDomain),
        portMappings: parsePortMappings(pmHtml, wanByDomain),
      }
    }
  )
}

export const testModemConnectionService = async (
  store: ModemStore,
  input: TestModemConnectionBody
): Promise<ModemTestResult> => {
  const current = store.getConfig()
  return testModemCredentials({
    baseUrl: input.baseUrl ?? current.baseUrl,
    username: input.username ?? current.username,
    password:
      input.password !== undefined && input.password.length > 0
        ? input.password
        : current.password,
  })
}

export const setModemSecurityService = async (
  store: ModemStore,
  input: SetModemSecurityBody
): Promise<ActionResponse> => {
  if (
    input.ipv4FirewallLevel === undefined &&
    input.ipv6FirewallEnabled === undefined
  ) {
    throw new PublicOperationError(400, "请至少指定一项防火墙设置")
  }
  const config = store.getConfig()
  return withModemSession(
    {
      baseUrl: config.baseUrl,
      username: config.username,
      password: config.password,
    },
    async (session) => {
      const actions: string[] = []
      if (input.ipv4FirewallLevel !== undefined) {
        const raw = FIREWALL_LEVEL_TO_RAW[input.ipv4FirewallLevel]
        await session.postSet(
          "/html/bbsp/firewalllevel/firewalle8c.asp",
          "/html/bbsp/firewalllevel/set.cgi?x=InternetGatewayDevice.X_HW_Security&RequestFile=html/bbsp/firewalllevel/firewalle8c.asp",
          { "x.X_HW_FirewallGeneralLevel": raw }
        )
        const label =
          input.ipv4FirewallLevel === "off"
            ? "关闭"
            : input.ipv4FirewallLevel === "on"
              ? "开启"
              : "开启（含 DoS 保护）"
        actions.push(`IPv4 防火墙已设为「${label}」`)
      }
      if (input.ipv6FirewallEnabled !== undefined) {
        await session.postSet(
          "/html/bbsp/ipv6firewall/firewall.asp",
          "/html/bbsp/ipv6firewall/set.cgi?x=InternetGatewayDevice.X_HW_Security&RequestFile=html/bbsp/ipv6firewall/firewall.asp",
          {
            "x.X_HW_IPv6FWDFireWallEnable": input.ipv6FirewallEnabled
              ? "1"
              : "0",
          }
        )
        actions.push(
          `IPv6 防火墙已${input.ipv6FirewallEnabled ? "开启" : "关闭"}`
        )
      }
      return { message: actions.join("；") }
    }
  )
}

export const setModemLedService = async (
  store: ModemStore,
  input: SetModemLedBody
): Promise<ActionResponse> => {
  const config = store.getConfig()
  return withModemSession(
    {
      baseUrl: config.baseUrl,
      username: config.username,
      password: config.password,
    },
    async (session) => {
      await session.postSet(
        "/html/ssmp/ledcfg/ledcfg.asp",
        "/html/ssmp/ledcfg/set.cgi?x=InternetGatewayDevice.X_HW_SSMPPDT.Deviceinfo&RequestFile=html/ssmp/ledcfg/ledcfg.asp",
        { "x.X_HW_LedSwitch": input.mode === "on" ? "0" : "1" }
      )
      return {
        message: `光猫指示灯已${input.mode === "on" ? "开启" : "关闭"}`,
      }
    }
  )
}

export const rebootModemService = async (
  store: ModemStore
): Promise<ActionResponse> => {
  const config = store.getConfig()
  return withModemSession(
    {
      baseUrl: config.baseUrl,
      username: config.username,
      password: config.password,
    },
    async (session) => {
      await session.postSet(
        "/html/ssmp/devmanage/e8cdevicemanagement.asp",
        "/html/ssmp/devmanage/set.cgi?x=InternetGatewayDevice.X_HW_DEBUG.SMP.DM.ResetBoard&RequestFile=html/ssmp/devmanage/e8cdevicemanagement.asp",
        {}
      )
      return {
        message: "已向光猫发送重启指令，约 1～2 分钟后恢复联网",
      }
    }
  )
}
