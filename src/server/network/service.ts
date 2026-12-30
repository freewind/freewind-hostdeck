import { readFile } from "node:fs/promises"
import os from "node:os"
import { logduck } from "@server/common/logduck/client"
import {
  commandExists,
  runPrivileged,
  tryExecText,
} from "@server/common/system-exec"
import type {
  NetworkAddress,
  NetworkInterface,
  NetworkOverview,
  NetworkRoute,
  NetworkService,
  SetNetworkDnsBody,
  SetNetworkIpv4Body,
} from "@shared/api-contract"

const maskFromPrefix = (prefix: number): string => {
  const parts = [0, 0, 0, 0]
  for (let index = 0; index < 4; index += 1) {
    const bits = Math.max(0, Math.min(8, prefix - index * 8))
    parts[index] = bits === 0 ? 0 : (0xff << (8 - bits)) & 0xff
  }
  return parts.join(".")
}

const prefixFromMask = (mask: string): number => {
  if (/^\d{1,2}$/.test(mask)) return Number(mask)
  const octets = mask.split(".").map(Number)
  if (octets.length !== 4 || octets.some((item) => !Number.isFinite(item)))
    return 24
  let bits = 0
  for (const octet of octets) {
    let value = octet
    while (value > 0) {
      bits += value & 1
      value >>= 1
    }
  }
  return bits
}

const normalizeDnsServer = (server: string): string =>
  server.trim().toLowerCase()

const isValidDnsServer = (value: string): boolean =>
  /^[0-9a-fA-F:.]+$/.test(value) && value.length <= 64

const isIpv4 = (value: string): boolean => {
  const parts = value.split(".")
  if (parts.length !== 4) return false
  return parts.every(
    (part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255
  )
}

const isValidDnsServers = (servers: string[]): boolean =>
  servers.every((item) => isValidDnsServer(item))

const parseMacInterfaces = (output: string): NetworkInterface[] => {
  const interfaces: NetworkInterface[] = []
  let current: NetworkInterface | null = null
  const push = (): void => {
    if (current) interfaces.push(current)
  }
  for (const rawLine of output.split("\n")) {
    const header = /^([a-zA-Z0-9_.-]+): flags=\S+.*mtu (\d+)/.exec(rawLine)
    if (header) {
      push()
      const name = header[1] ?? ""
      current = {
        name,
        mac: null,
        state: /<[^>]*(UP|RUNNING)[^>]*>/.test(rawLine) ? "up" : "down",
        mtu: Number(header[2]),
        addresses: [],
        isLoopback: name === "lo0",
      }
      const mac = /^\s+ether\s+([0-9a-f:]+)/i.exec(rawLine)
      if (mac && current && mac[1]) current.mac = mac[1]
      continue
    }
    if (!current) continue
    const macLine = /^\s+ether\s+([0-9a-f:]+)/i.exec(rawLine)
    if (macLine?.[1]) {
      current.mac = macLine[1]
      continue
    }
    const inet = /^\s+inet\s+(\d+\.\d+\.\d+\.\d+)\s+netmask\s+(\S+)/.exec(
      rawLine
    )
    if (inet?.[1] && inet[2]) {
      const netmask = inet[2]
      let prefix = 24
      if (netmask.startsWith("0x")) {
        prefix =
          Number.parseInt(netmask.slice(2), 16).toString(2).split("1").length -
          1
      } else {
        prefix = prefixFromMask(netmask)
      }
      current.addresses.push({
        family: "ipv4",
        address: inet[1],
        prefixLength: prefix,
      })
      continue
    }
    const inet6 =
      /^\s+inet6\s+([0-9a-f:]+)(?:%[\w.-]+)?\s+prefixlen\s+(\d+)/i.exec(rawLine)
    if (inet6?.[1] && inet6[2]) {
      current.addresses.push({
        family: "ipv6",
        address: inet6[1],
        prefixLength: Number(inet6[2]),
      })
    }
  }
  push()
  return interfaces
}

const parseMacHardwarePorts = (output: string): Map<string, string> => {
  const map = new Map<string, string>()
  let portName: string | null = null
  for (const line of output.split("\n")) {
    const port = /^Hardware Port:\s*(.+)$/.exec(line.trim())
    if (port?.[1]) {
      portName = port[1].trim()
      continue
    }
    const device = /^Device:\s*(\S+)$/.exec(line.trim())
    if (device?.[1] && portName) {
      map.set(device[1], portName)
      map.set(portName, device[1])
    }
  }
  return map
}

const readResolvConf = async (): Promise<{
  servers: string[]
  search: string[]
}> => {
  try {
    const content = await readFile("/etc/resolv.conf", "utf8")
    const servers: string[] = []
    const search: string[] = []
    for (const line of content.split("\n")) {
      const trimmed = line.trim()
      if (trimmed.startsWith("#") || trimmed.startsWith(";")) continue
      const parts = trimmed.split(/\s+/)
      if (parts[0] === "nameserver" && parts[1]) servers.push(parts[1])
      if (
        (parts[0] === "search" || parts[0] === "domain") &&
        parts.length > 1
      ) {
        search.push(...parts.slice(1))
      }
    }
    return {
      servers: [...new Set(servers)],
      search: [...new Set(search)],
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { servers: [], search: [] }
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 /etc/resolv.conf 失败：${detail}`, { tag: "network" })
    throw error
  }
}

const parseMacRoutes = (
  output: string,
  interfaceNames: Set<string>
): NetworkRoute[] => {
  const routes: NetworkRoute[] = []
  const seen = new Set<string>()
  for (const line of output.split("\n").slice(1)) {
    const columns = line.trim().split(/\s+/)
    if (columns.length < 4) continue
    const [destination, gateway] = columns
    const iface = columns.find((item) => interfaceNames.has(item)) ?? null
    if (!destination || !gateway) continue
    if (destination === "Destination" || destination.startsWith("Internet"))
      continue
    const key = `${destination}|${gateway}|${iface ?? ""}`
    if (seen.has(key)) continue
    seen.add(key)
    routes.push({
      destination: destination === "default" ? "0.0.0.0/0" : destination,
      gateway: gateway === "link#" ? null : gateway,
      interfaceName: iface,
      metric: null,
    })
  }
  return routes
}

const parseScutilDns = (
  output: string
): { servers: string[]; search: string[] } => {
  const servers: string[] = []
  const search: string[] = []
  for (const line of output.split("\n")) {
    const ns = /nameserver\[\d+\]\s*:\s*(\S+)/.exec(line.trim())
    if (ns?.[1]) servers.push(ns[1])
    const domain = /(?:search domain\[\d+\]|search order)\s*:\s*(.+)$/.exec(
      line.trim()
    )
    if (domain?.[1]) {
      const value = domain[1].trim()
      if (!value.startsWith("search list")) {
        search.push(...value.split(/\s+/))
      }
    }
  }
  return {
    servers: [...new Set(servers)],
    search: [...new Set(search)],
  }
}

const parseMacGetInfo = (
  output: string
): {
  mode: "dhcp" | "manual" | "unknown"
  addresses: string[]
  subnetMasks: string[]
  routers: string[]
} => {
  const firstLine = output.split("\n")[0] ?? ""
  const mode = firstLine.includes("DHCP")
    ? ("dhcp" as const)
    : firstLine.includes("Manual")
      ? ("manual" as const)
      : ("unknown" as const)
  const addresses: string[] = []
  const subnetMasks: string[] = []
  const routers: string[] = []
  for (const line of output.split("\n")) {
    const [rawKey, ...rest] = line.split(":")
    const key = rawKey?.trim() ?? ""
    const value = rest.join(":").trim()
    if (!value || value === "none") continue
    if (key === "IP address") addresses.push(value)
    if (key === "Subnet mask") subnetMasks.push(value)
    if (key === "Router") routers.push(value)
  }
  return { mode, addresses, subnetMasks, routers }
}

const collectMacNetwork = async (): Promise<NetworkOverview> => {
  const [ifconfig, hardwarePortsRaw, netstat, scutilDns, servicesRaw] =
    await Promise.all([
      tryExecText("ifconfig", ["-a"]),
      tryExecText("networksetup", ["-listallhardwareports"]),
      tryExecText("netstat", ["-rn", "-f", "inet"]),
      tryExecText("scutil", ["--dns"]),
      tryExecText("networksetup", ["-listallnetworkservices"]),
    ])
  const hardwarePorts = parseMacHardwarePorts(hardwarePortsRaw ?? "")
  const interfaces = parseMacInterfaces(ifconfig ?? "")
  const interfaceNames = new Set(interfaces.map((item) => item.name))
  const routes = parseMacRoutes(netstat ?? "", interfaceNames)
  const dns = parseScutilDns(scutilDns ?? "")

  const serviceNames = (servicesRaw ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith("An asterisk (*)") &&
        !line.startsWith("**")
    )
  const services: NetworkService[] = await Promise.all(
    serviceNames.map(async (rawName) => {
      const enabled = !rawName.startsWith("*")
      const name = rawName.replace(/^\*\s*/, "").trim()
      const [infoRaw, dnsRaw] = await Promise.all([
        tryExecText("networksetup", ["-getinfo", name]),
        tryExecText("networksetup", ["-getdnsservers", name]),
      ])
      const info = parseMacGetInfo(infoRaw ?? "")
      const dnsLines = (dnsRaw ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter(
          (line) =>
            line.length > 0 &&
            !/^There aren't any DNS Servers/i.test(line) &&
            !line.startsWith("**") &&
            isValidDnsServer(line)
        )
      const device = hardwarePorts.get(name) ?? null
      const iface = device
        ? interfaces.find((item) => item.name === device)
        : undefined
      const active =
        enabled &&
        Boolean(
          iface &&
            iface.state === "up" &&
            iface.addresses.some((item) => item.family === "ipv4")
        )
      return {
        id: name,
        name,
        type: hardwarePorts.get(device ?? "") ?? null,
        device,
        active,
        ipv4Mode: info.mode,
        addresses: info.addresses,
        subnetMasks: info.subnetMasks,
        routers: info.routers,
        dnsServers: dnsLines,
      }
    })
  )

  return {
    platform: "darwin",
    hostname: os.hostname(),
    sampledAt: Date.now(),
    interfaces,
    routes,
    dnsServers: dns.servers,
    dnsSearch: dns.search,
    services,
    capabilities: {
      backend: "networksetup",
      configureDns: true,
      configureIpv4: true,
    },
    note: null,
  }
}

type IpAddrJson = {
  ifname?: string
  address?: string
  operstate?: string
  mtu?: number
  flags?: string[]
  addr_info?: Array<{
    family?: string
    local?: string
    prefixlen?: number
    scope?: string
  }>
}

type IpRouteJson = {
  dst?: string
  gateway?: string
  dev?: string
  metric?: number
  protocol?: string
  scope?: string
}

const parseLinuxInterfaces = (output: string): NetworkInterface[] => {
  if (!output.trim()) return []
  let parsed: unknown = null
  try {
    parsed = JSON.parse(output) as unknown
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 ip -j addr 输出失败：${detail}`, { tag: "network" })
    throw new Error(`解析 ip -j addr 输出失败：${detail}`, { cause: error })
  }
  if (!Array.isArray(parsed)) return []
  const result: NetworkInterface[] = []
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue
    const record = item as IpAddrJson
    if (!record.ifname) continue
    const addresses: NetworkAddress[] = []
    for (const entry of record.addr_info ?? []) {
      if (
        !entry.local ||
        (entry.family !== "inet" && entry.family !== "inet6")
      ) {
        continue
      }
      addresses.push({
        family: entry.family === "inet" ? "ipv4" : "ipv6",
        address: entry.local.replace(/\/.*$/, ""),
        prefixLength: entry.prefixlen ?? 0,
      })
    }
    result.push({
      name: record.ifname,
      mac:
        record.address && record.address !== "00:00:00:00:00:00"
          ? record.address
          : null,
      state: record.operstate ?? null,
      mtu: record.mtu ?? null,
      addresses,
      isLoopback:
        record.ifname === "lo" || (record.flags ?? []).includes("LOOPBACK"),
    })
  }
  return result
}

const parseLinuxRoutes = (output: string): NetworkRoute[] => {
  if (!output.trim()) return []
  let parsed: unknown = null
  try {
    parsed = JSON.parse(output) as unknown
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 ip -j route 输出失败：${detail}`, { tag: "network" })
    throw new Error(`解析 ip -j route 输出失败：${detail}`, { cause: error })
  }
  if (!Array.isArray(parsed)) return []
  const routes: NetworkRoute[] = []
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue
    const record = item as IpRouteJson
    if (!record.dst) continue
    routes.push({
      destination: record.dst === "default" ? "0.0.0.0/0" : record.dst,
      gateway: record.gateway ?? null,
      interfaceName: record.dev ?? null,
      metric: typeof record.metric === "number" ? record.metric : null,
    })
  }
  return routes
}

const parseNmcliConnections = async (): Promise<{
  services: NetworkService[]
  backend: string
}> => {
  if (!commandExists("nmcli")) return { services: [], backend: "resolv.conf" }
  const list = await tryExecText("nmcli", [
    "-t",
    "-f",
    "NAME,UUID,TYPE,DEVICE",
    "connection",
    "show",
  ])
  if (!list) return { services: [], backend: "nmcli" }
  const lines = list.split("\n").filter((line) => line.trim().length > 0)
  const services: NetworkService[] = []
  for (const line of lines) {
    const [rawName, uuid, type, device] = line.split(":")
    if (!uuid || !rawName) continue
    const name = rawName.replaceAll("\\:", ":")
    const deviceName = device && device !== "--" ? device : null
    const values = await tryExecText("nmcli", [
      "-g",
      "ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns",
      "connection",
      "show",
      uuid,
    ])
    const rows = (values ?? "").split("\n")
    const method = rows[0]?.trim() ?? ""
    const addressesRaw = rows[1]?.trim() ?? ""
    const gateway = rows[2]?.trim() ?? ""
    const dnsRaw = rows[3]?.trim() ?? ""
    const addresses: string[] = []
    const subnetMasks: string[] = []
    for (const entry of addressesRaw.split(/\s+/).filter(Boolean)) {
      const [ip, prefixText] = entry.split("/")
      if (ip) addresses.push(ip)
      if (prefixText) {
        const prefix = Number(prefixText)
        if (Number.isFinite(prefix)) subnetMasks.push(maskFromPrefix(prefix))
      }
    }
    services.push({
      id: uuid,
      name,
      type: type || null,
      device: deviceName,
      active: Boolean(deviceName),
      ipv4Mode:
        method === "auto" ? "dhcp" : method === "manual" ? "manual" : "unknown",
      addresses,
      subnetMasks,
      routers: gateway.split(/\s+/).filter(Boolean),
      dnsServers: dnsRaw.split(/[\s,]+/).filter(Boolean),
    })
  }
  return { services, backend: "nmcli" }
}

const collectLinuxNetwork = async (): Promise<NetworkOverview> => {
  const [addrRaw, routeRaw, resolv, nmcli] = await Promise.all([
    tryExecText("ip", ["-j", "addr", "show"]),
    tryExecText("ip", ["-j", "route", "show"]),
    readResolvConf(),
    parseNmcliConnections(),
  ])
  const interfaces = parseLinuxInterfaces(addrRaw ?? "")
  const routes = parseLinuxRoutes(routeRaw ?? "")
  const hasNmcli = nmcli.backend === "nmcli"
  return {
    platform: "linux",
    hostname: os.hostname(),
    sampledAt: Date.now(),
    interfaces,
    routes,
    dnsServers: resolv.servers,
    dnsSearch: resolv.search,
    services: nmcli.services,
    capabilities: {
      backend: nmcli.backend,
      configureDns: hasNmcli,
      configureIpv4: hasNmcli,
    },
    note: hasNmcli
      ? null
      : "未检测到 NetworkManager（nmcli），当前仅展示网络状态；修改 DNS/IP 需要 nic 或手动编辑系统配置。",
  }
}

export const collectNetwork = async (): Promise<NetworkOverview> => {
  if (process.platform === "darwin") return collectMacNetwork()
  if (process.platform === "linux") return collectLinuxNetwork()
  return {
    platform: process.platform,
    hostname: os.hostname(),
    sampledAt: Date.now(),
    interfaces: [],
    routes: [],
    dnsServers: [],
    dnsSearch: [],
    services: [],
    capabilities: {
      backend: "none",
      configureDns: false,
      configureIpv4: false,
    },
    note: `当前平台暂不支持网络管理：${process.platform}`,
  }
}

const resolveService = async (serviceId: string): Promise<NetworkService> => {
  const overview = await collectNetwork()
  const service = overview.services.find((item) => item.id === serviceId)
  if (!service) throw new Error("网络服务不存在或已变更，请刷新后重试")
  return service
}

export const setDns = async (
  input: SetNetworkDnsBody
): Promise<{ message: string }> => {
  const servers = input.servers.map(normalizeDnsServer).filter(Boolean)
  if (!isValidDnsServers(servers)) {
    throw new Error("DNS 服务器格式不合法（仅支持 IP 地址）")
  }
  const service = await resolveService(input.service)
  const overview = await collectNetwork()
  if (!overview.capabilities.configureDns) {
    throw new Error(overview.note ?? "当前系统不支持修改 DNS")
  }
  if (process.platform === "darwin") {
    await runPrivileged("networksetup", [
      "-setdnsservers",
      service.name,
      ...(servers.length > 0 ? servers : ["Empty"]),
    ])
  } else {
    await runPrivileged("nmcli", [
      "connection",
      "modify",
      service.id,
      "ipv4.dns",
      servers.join(" "),
      "ipv4.ignore-auto-dns",
      servers.length > 0 ? "yes" : "no",
    ])
    if (service.active) {
      await runPrivileged("nmcli", ["connection", "up", service.id])
    }
  }
  return {
    message:
      servers.length > 0
        ? `已将 ${service.name} 的 DNS 设置为 ${servers.join(", ")}`
        : `已恢复 ${service.name} 的自动 DNS`,
  }
}

export const setIpv4 = async (
  input: SetNetworkIpv4Body
): Promise<{ message: string }> => {
  const service = await resolveService(input.service)
  const overview = await collectNetwork()
  if (!overview.capabilities.configureIpv4) {
    throw new Error(overview.note ?? "当前系统不支持修改 IPv4 配置")
  }
  if (input.mode === "manual") {
    const ip = input.ip?.trim() ?? ""
    const mask = input.subnetMask?.trim() ?? ""
    const router = input.router?.trim() ?? ""
    if (!isIpv4(ip) || !isIpv4(mask) || !isIpv4(router)) {
      throw new Error("手动模式需要填写合法的 IP、子网掩码和路由器地址")
    }
    if (process.platform === "darwin") {
      await runPrivileged("networksetup", [
        "-setmanual",
        service.name,
        ip,
        mask,
        router,
      ])
    } else {
      const prefix = prefixFromMask(mask)
      await runPrivileged("nmcli", [
        "connection",
        "modify",
        service.id,
        "ipv4.method",
        "manual",
        "ipv4.addresses",
        `${ip}/${prefix}`,
        "ipv4.gateway",
        router,
      ])
      if (service.active) {
        await runPrivileged("nmcli", ["connection", "up", service.id])
      }
    }
    return {
      message: `已将 ${service.name} 设置为手动 IPv4：${ip}/${mask}，网关 ${router}`,
    }
  }
  if (process.platform === "darwin") {
    await runPrivileged("networksetup", ["-setdhcp", service.name])
  } else {
    await runPrivileged("nmcli", [
      "connection",
      "modify",
      service.id,
      "ipv4.method",
      "auto",
      "ipv4.addresses",
      "",
      "ipv4.gateway",
      "",
    ])
    if (service.active) {
      await runPrivileged("nmcli", ["connection", "up", service.id])
    }
  }
  return { message: `已将 ${service.name} 设置为自动获取 IPv4（DHCP）` }
}

export const _testExports = {
  maskFromPrefix,
  prefixFromMask,
  parseMacInterfaces,
  parseLinuxInterfaces,
  parseLinuxRoutes,
  isValidDnsServer,
}
