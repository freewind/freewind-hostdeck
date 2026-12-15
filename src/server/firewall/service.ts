import { existsSync } from "node:fs"
import {
  commandExists,
  execRead,
  runPrivileged,
  tryExecText,
} from "@server/common/system-exec"
import type {
  AddFirewallRuleBody,
  DeleteFirewallRuleBody,
  FirewallOverview,
  FirewallRule,
  FirewallToggle,
  ToggleFirewallBody,
} from "@shared/api-contract"

const macFirewallBinary = (): string =>
  existsSync("/usr/libexec/ApplicationFirewall/socketfilterfw")
    ? "/usr/libexec/ApplicationFirewall/socketfilterfw"
    : "socketfilterfw"

const parseMacBool = (output: string | null, pattern: RegExp): boolean => {
  if (!output) return false
  const match = pattern.exec(output)
  if (!match) return /enabled|on\b|\b1\b/i.test(output)
  return match[1] === "1" || /enabled|true|on/i.test(match[1] ?? "")
}

const parseMacApps = (output: string | null): FirewallRule[] => {
  if (!output) return []
  const rules: FirewallRule[] = []
  let currentPath: string | null = null
  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith("/") && /\.app$/i.test(line)) {
      currentPath = line
      continue
    }
    if (!currentPath) continue
    const state = /(allow|block)\s+incoming/i.exec(line)
    if (!state) continue
    const action = state[1]?.toLowerCase() === "allow" ? "allow" : "deny"
    rules.push({
      id: currentPath,
      action,
      port: null,
      protocol: null,
      from: null,
      description: `${currentPath}（${action === "allow" ? "允许入站" : "阻止入站"}）`,
    })
    currentPath = null
  }
  return rules
}

const collectMacFirewall = async (): Promise<FirewallOverview> => {
  const bin = macFirewallBinary()
  const available = commandExists(bin)
  if (!available) {
    return {
      platform: "darwin",
      sampledAt: Date.now(),
      backend: "macos-alf",
      available: false,
      toggles: [],
      rules: [],
      capabilities: { addRule: false, deleteRule: false, reload: false },
      note: "未找到 macOS 应用防火墙工具 socketfilterfw。",
    }
  }
  const [globalText, stealthText, blockAllText, appsText] = await Promise.all([
    tryExecText(bin, ["--getglobalstate"]),
    tryExecText(bin, ["--getstealthmode"]),
    tryExecText(bin, ["--getblockall"]),
    tryExecText(bin, ["--listapps"]),
  ])
  const enabled = parseMacBool(globalText, /State\s*=\s*(\d)/)
  const stealth =
    /enabled/i.test(stealthText ?? "") && !/disabled/i.test(stealthText ?? "")
  const blockAll =
    /ENABLED/i.test(blockAllText ?? "") && !/DISABLED/i.test(blockAllText ?? "")
  const toggles: FirewallToggle[] = [
    {
      key: "enabled",
      label: "防火墙总开关",
      description: "macOS 应用防火墙（Application Firewall）",
      value: enabled,
      canToggle: true,
    },
    {
      key: "stealth",
      label: "隐身模式",
      description: "不响应探测请求（ping 等）",
      value: stealth,
      canToggle: true,
    },
    {
      key: "blockAll",
      label: "阻止全部入站",
      description: "除已允许的应用外阻止所有入站连接",
      value: blockAll,
      canToggle: true,
    },
  ]
  return {
    platform: "darwin",
    sampledAt: Date.now(),
    backend: "macos-alf",
    available: true,
    toggles,
    rules: parseMacApps(appsText),
    capabilities: { addRule: false, deleteRule: false, reload: false },
    note:
      globalText === null
        ? "无法读取防火墙状态，可能需要管理员权限。"
        : "macOS 应用防火墙按应用放行或阻止入站连接，不支持端口级规则。",
  }
}

const UFW_RULE_RE =
  /^\[\s*(\d+)\]\s+(\S+)\s+(ALLOW|DENY|REJECT|LIMIT)\s+(IN|OUT|FWD)\s+(.*)$/

const parseUfwPort = (
  spec: string
): { port: string | null; protocol: "tcp" | "udp" | "any" | null } => {
  const match = /^([\d,:]+)(?:\/(tcp|udp))?$/i.exec(spec)
  if (!match?.[1]) return { port: null, protocol: null }
  const proto = match[2]?.toLowerCase()
  return {
    port: match[1],
    protocol: proto === "tcp" || proto === "udp" ? proto : "any",
  }
}

const parseUfwRules = (output: string): FirewallRule[] => {
  const rules: FirewallRule[] = []
  for (const line of output.split("\n")) {
    const match = UFW_RULE_RE.exec(line.trim())
    if (!match) continue
    const [, id, spec, rawAction, direction, rest] = match
    if (!id || !spec || !rawAction || !direction) continue
    const parsed = parseUfwPort(spec)
    const tail = (rest ?? "").replace(/\s+/g, " ").trim()
    const fromToken = tail.split(" ")[0]
    const from =
      fromToken && fromToken !== "Anywhere" && fromToken !== "(v6)"
        ? fromToken
        : null
    rules.push({
      id,
      action: rawAction === "ALLOW" || rawAction === "LIMIT" ? "allow" : "deny",
      port: parsed.port,
      protocol: parsed.protocol,
      from,
      description: `${rawAction} ${direction} ${spec}${tail ? ` · ${tail}` : ""}`,
    })
  }
  return rules
}

const ufwStatus = async (): Promise<FirewallOverview> => {
  const verbose = await execRead("ufw", ["status", "verbose"])
  const numbered = await execRead("ufw", ["status", "numbered"])
  const enabled =
    /Status:\s*active/i.test(verbose) && !/inactive/i.test(verbose)
  const defaultLine = /Default:\s*(.+)$/im.exec(verbose)?.[1]?.trim() ?? null
  return {
    platform: "linux",
    sampledAt: Date.now(),
    backend: "ufw",
    available: true,
    toggles: [
      {
        key: "enabled",
        label: "UFW 防火墙",
        description: defaultLine ? `默认策略：${defaultLine}` : null,
        value: enabled,
        canToggle: true,
      },
    ],
    rules: parseUfwRules(numbered),
    capabilities: { addRule: true, deleteRule: true, reload: true },
    note: null,
  }
}

const toFirewallRule = (line: string, index: number): FirewallRule => {
  const text = line.trim()
  return {
    id: `rule:${index}`,
    action: /drop|deny|reject/i.test(text) ? "deny" : "allow",
    port: null,
    protocol: null,
    from: null,
    description: text.length > 240 ? `${text.slice(0, 240)}…` : text,
  }
}

const parseNftRules = (output: string): FirewallRule[] => {
  const stack: Array<{ kind: string; name: string }> = []
  const rules: FirewallRule[] = []
  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith("}")) {
      stack.pop()
      continue
    }
    const block = /^(table|chain|map|set|flowtable)\s+([^\s{]+)/.exec(line)
    if (block && line.endsWith("{")) {
      stack.push({ kind: block[1] ?? "", name: block[2] ?? "" })
      continue
    }
    const top = stack[stack.length - 1]
    if (top?.kind !== "chain") continue
    if (line.startsWith("type ") || line.startsWith("policy ")) continue
    rules.push({
      id: `rule:${rules.length}`,
      action: /drop|deny|reject/i.test(line) ? "deny" : "allow",
      port: null,
      protocol: null,
      from: null,
      description: `${top.name}: ${line.length > 240 ? `${line.slice(0, 240)}…` : line}`,
    })
  }
  return rules
}

const firewalldOverview = async (): Promise<FirewallOverview> => {
  const state = await tryExecText("firewall-cmd", ["--state"])
  const running = state?.trim() === "running"
  let rules: FirewallRule[] = []
  let description: string | null = null
  if (running) {
    const listAll = await tryExecText("firewall-cmd", ["--list-all"])
    const portsLine = /^\s*ports:\s*(.*)$/im.exec(listAll ?? "")?.[1] ?? ""
    const specs = portsLine.split(/\s+/).filter(Boolean)
    rules = specs.map((spec) => {
      const parsed = parseUfwPort(spec)
      return {
        id: `port:${spec}`,
        action: "allow",
        port: parsed.port,
        protocol: parsed.protocol,
        from: null,
        description: `允许端口 ${spec}`,
      }
    })
    const servicesLine = /^\s*services:\s*(.*)$/im
      .exec(listAll ?? "")?.[1]
      ?.trim()
    if (servicesLine) description = `已放行服务：${servicesLine}`
  }
  return {
    platform: "linux",
    sampledAt: Date.now(),
    backend: "firewalld",
    available: true,
    toggles: [
      {
        key: "enabled",
        label: "firewalld 防火墙",
        description,
        value: running,
        canToggle: true,
      },
    ],
    rules,
    capabilities: { addRule: true, deleteRule: true, reload: true },
    note: running ? null : "firewalld 未运行。",
  }
}

const readOnlyBackend = async (
  backend: "nftables" | "iptables",
  overview: FirewallOverview
): Promise<FirewallOverview> => {
  const binary = backend === "nftables" ? "nft" : "iptables"
  const args = backend === "nftables" ? ["list", "ruleset"] : ["-S"]
  let output: string | null = null
  let readFailed = false
  try {
    output = await execRead(binary, args, { timeoutMs: 15_000 })
  } catch {
    readFailed = true
  }
  const lines = (output ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const rules =
    backend === "nftables"
      ? parseNftRules(output ?? "")
      : lines.map((line, index) => toFirewallRule(line, index))
  return {
    ...overview,
    rules,
    note: readFailed
      ? `检测到 ${binary}，但读取规则需要管理员权限；请确认本机支持免密 sudo。`
      : backend === "nftables"
        ? "当前由 nftables 管理防火墙，此处展示规则快照；增删规则请通过 nft 命令或对应防火墙前端完成。"
        : "当前由 iptables 管理防火墙，此处展示规则快照；增删规则请通过 iptables 或对应防火墙前端完成。",
  }
}

const collectLinuxFirewall = async (): Promise<FirewallOverview> => {
  if (commandExists("ufw")) return ufwStatus()
  if (commandExists("firewall-cmd")) return firewalldOverview()
  const base: FirewallOverview = {
    platform: "linux",
    sampledAt: Date.now(),
    backend: "none",
    available: false,
    toggles: [],
    rules: [],
    capabilities: { addRule: false, deleteRule: false, reload: false },
    note: null,
  }
  if (commandExists("nft")) {
    return readOnlyBackend("nftables", {
      ...base,
      backend: "nftables",
      available: true,
    })
  }
  if (commandExists("iptables")) {
    return readOnlyBackend("iptables", {
      ...base,
      backend: "iptables",
      available: true,
    })
  }
  return {
    ...base,
    note: "未检测到 ufw、firewalld、nftables 或 iptables，本机未安装受支持的防火墙管理工具。",
  }
}

export const collectFirewall = async (): Promise<FirewallOverview> => {
  if (process.platform === "darwin") return collectMacFirewall()
  if (process.platform === "linux") return collectLinuxFirewall()
  return {
    platform: process.platform,
    sampledAt: Date.now(),
    backend: "none",
    available: false,
    toggles: [],
    rules: [],
    capabilities: { addRule: false, deleteRule: false, reload: false },
    note: `当前平台暂不支持防火墙管理：${process.platform}`,
  }
}

export const toggleFirewall = async (
  input: ToggleFirewallBody
): Promise<{ message: string }> => {
  const overview = await collectFirewall()
  const toggle = overview.toggles.find((item) => item.key === input.key)
  if (!toggle) throw new Error("当前防火墙不支持该开关")
  if (!toggle.canToggle) throw new Error("当前防火墙不支持修改该开关")
  if (overview.backend === "macos-alf") {
    const bin = macFirewallBinary()
    const args =
      input.key === "enabled"
        ? ["--setglobalstate", input.value ? "on" : "off"]
        : input.key === "stealth"
          ? ["--setstealthmode", input.value ? "on" : "off"]
          : ["--setblockall", input.value ? "on" : "off"]
    await runPrivileged(bin, args)
    return { message: `已${input.value ? "开启" : "关闭"}${toggle.label}` }
  }
  if (overview.backend === "ufw") {
    if (input.key !== "enabled") throw new Error("仅支持切换 UFW 总开关")
    await runPrivileged("ufw", ["--force", input.value ? "enable" : "disable"])
    return { message: `UFW 防火墙已${input.value ? "开启" : "关闭"}` }
  }
  if (overview.backend === "firewalld") {
    if (input.key !== "enabled") throw new Error("仅支持切换 firewalld 总开关")
    await runPrivileged("systemctl", [
      input.value ? "start" : "stop",
      "firewalld",
    ])
    return { message: `firewalld 防火墙已${input.value ? "启动" : "停止"}` }
  }
  throw new Error("当前防火墙后端不支持切换开关")
}

const validatePortSpec = (port: string, protocol: string): string => {
  const parts = port.split(",")
  for (const part of parts) {
    const range = part.split(":")
    if (range.length > 2) throw new Error("端口格式不合法")
    for (const item of range) {
      if (!/^\d{1,5}$/.test(item)) throw new Error("端口格式不合法")
      const value = Number(item)
      if (value < 1 || value > 65535) throw new Error("端口必须在 1-65535 之间")
    }
  }
  if (protocol !== "tcp" && protocol !== "udp" && protocol !== "any") {
    throw new Error("协议仅支持 tcp / udp / any")
  }
  return port
}

export const addFirewallRule = async (
  input: AddFirewallRuleBody
): Promise<{ message: string }> => {
  const overview = await collectFirewall()
  if (!overview.capabilities.addRule) {
    throw new Error("当前防火墙不支持在此新增端口规则")
  }
  if (!["allow", "deny"].includes(input.action)) {
    throw new Error("规则动作不合法")
  }
  const port = validatePortSpec(input.port, input.protocol)
  const from = input.from?.trim() || null
  if (from && !/^[0-9a-fA-F:./]+$/.test(from)) {
    throw new Error("来源地址格式不合法（仅支持 IP 或 CIDR）")
  }
  if (overview.backend === "ufw") {
    const verb = input.action === "allow" ? "allow" : "deny"
    const args: string[] = [verb]
    if (from) {
      args.push("from", from, "to", "any", "port")
      const firstPort = port.split(",")[0] ?? port
      args.push(firstPort)
      if (input.protocol !== "any") args.push("proto", input.protocol)
    } else {
      args.push(input.protocol === "any" ? port : `${port}/${input.protocol}`)
    }
    await runPrivileged("ufw", args)
    return {
      message: `已添加 UFW 规则：${input.action === "allow" ? "允许" : "拒绝"} ${from ? `${from} → ` : ""}${port}${input.protocol === "any" ? "" : `/${input.protocol}`}`,
    }
  }
  if (overview.backend === "firewalld") {
    if (!["tcp", "udp", "any"].includes(input.protocol)) {
      throw new Error("协议不合法")
    }
    const protocols =
      input.protocol === "any" ? ["tcp", "udp"] : [input.protocol]
    for (const proto of protocols) {
      await runPrivileged("firewall-cmd", [
        "--permanent",
        "--add-port",
        `${port}/${proto}`,
      ])
    }
    await runPrivileged("firewall-cmd", ["--reload"])
    return { message: `已添加 firewalld 端口规则：${port}/${input.protocol}` }
  }
  throw new Error("当前防火墙不支持新增规则")
}

export const deleteFirewallRule = async (
  input: DeleteFirewallRuleBody
): Promise<{ message: string }> => {
  const overview = await collectFirewall()
  if (!overview.capabilities.deleteRule) {
    throw new Error("当前防火墙不支持删除规则")
  }
  const rule = overview.rules.find((item) => item.id === input.id)
  if (!rule) throw new Error("规则不存在或已变化，请刷新后重试")
  if (overview.backend === "ufw") {
    const number = Number(rule.id)
    if (!Number.isInteger(number) || number < 1)
      throw new Error("规则序号不合法")
    await runPrivileged("ufw", ["--force", "delete", String(number)])
    return { message: `已删除 UFW 规则：${rule.description}` }
  }
  if (overview.backend === "firewalld") {
    if (!rule.id.startsWith("port:")) throw new Error("仅支持删除端口规则")
    const spec = rule.id.slice("port:".length)
    const parsed = parseUfwPort(spec)
    if (
      !parsed.port ||
      (parsed.protocol !== "tcp" && parsed.protocol !== "udp")
    ) {
      throw new Error("规则端口信息不合法")
    }
    await runPrivileged("firewall-cmd", [
      "--permanent",
      "--remove-port",
      `${parsed.port}/${parsed.protocol}`,
    ])
    await runPrivileged("firewall-cmd", ["--reload"])
    return { message: `已删除 firewalld 规则：${rule.description}` }
  }
  throw new Error("当前防火墙不支持删除规则")
}

export const reloadFirewall = async (): Promise<{ message: string }> => {
  const overview = await collectFirewall()
  if (!overview.capabilities.reload) {
    throw new Error("当前防火墙不支持重载")
  }
  if (overview.backend === "ufw") {
    await runPrivileged("ufw", ["reload"])
  } else if (overview.backend === "firewalld") {
    await runPrivileged("firewall-cmd", ["--reload"])
  } else {
    throw new Error("当前防火墙不支持重载")
  }
  return { message: "防火墙规则已重载" }
}

export const _testExports = { parseUfwRules, parseMacApps, validatePortSpec }
