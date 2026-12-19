import { execFile } from "node:child_process"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

const MAX_BUFFER = 32 * 1024 * 1024
const COMMAND_TIMEOUT_MS = 5_000

export type NettopSocket = {
  pid: number
  processName: string
  network: "tcp" | "udp"
  local: string
  localHost: string
  localPort: number | null
  remote: string
  remoteHost: string
  remotePort: number | null
  interfaceName: string
  state: string
  /** 入站字节（下载）。 */
  bytesIn: number
  /** 出站字节（上传）。 */
  bytesOut: number
}

const parseProcessHeader = (
  firstCell: string
): { name: string; pid: number } | null => {
  const separator = firstCell.lastIndexOf(".")
  if (separator <= 0) return null
  const pidText = firstCell.slice(separator + 1)
  if (!/^\d+$/.test(pidText)) return null
  const pid = Number(pidText)
  if (!Number.isInteger(pid) || pid < 0) return null
  return { name: firstCell.slice(0, separator), pid }
}

/**
 * 拆分 socket 端点：
 * - IPv4 形如 `127.0.0.1:57872` 或 `*:5353`
 * - IPv6 形如 `2606:4700::1.443` 或 `*.5353`（macOS nettop 用最后一个 `.` 分隔端口）
 */
export const splitEndpoint = (
  endpoint: string,
  isV6: boolean
): { host: string; port: number | null } => {
  const separator = isV6 ? endpoint.lastIndexOf(".") : endpoint.lastIndexOf(":")
  if (separator <= 0) {
    return { host: endpoint, port: null }
  }
  const host = endpoint.slice(0, separator)
  const portText = endpoint.slice(separator + 1)
  if (portText === "*" || !/^\d+$/.test(portText)) {
    return { host, port: null }
  }
  const port = Number(portText)
  return { host, port: Number.isInteger(port) && port >= 0 ? port : null }
}

const parseByteCount = (value: string | undefined): number => {
  if (!value) return 0
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
}

/**
 * 解析 `nettop -n -L 1 -x -J bytes_in,bytes_out,interface,state` 的 CSV 输出。
 *
 * 输出按进程分组：
 *     Google Chrome H.52641,,,161359,565024,
 *     tcp4 127.0.0.1:57872<->127.0.0.1:7890,lo0,Established,38882,111448,
 */
export const parseNettopSockets = (output: string): NettopSocket[] => {
  const sockets: NettopSocket[] = []
  let currentProcess: { name: string; pid: number } | null = null

  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim()
    if (!line || line.startsWith(",")) continue

    const cells = line.split(",")
    const first = cells[0] ?? ""
    if (!first) continue

    const socketMatch = /^(tcp|udp)([46])\s+(.+)<->(.+)$/.exec(first)
    if (!socketMatch) {
      const header = parseProcessHeader(first)
      if (header) currentProcess = header
      continue
    }

    if (!currentProcess) continue

    const network = socketMatch[1] === "udp" ? "udp" : "tcp"
    const isV6 = socketMatch[2] === "6"
    const localRaw = socketMatch[3] ?? ""
    const remoteRaw = socketMatch[4] ?? ""
    const local = splitEndpoint(localRaw, isV6)
    const remote = splitEndpoint(remoteRaw, isV6)

    sockets.push({
      pid: currentProcess.pid,
      processName: currentProcess.name,
      network,
      local: localRaw,
      localHost: local.host,
      localPort: local.port,
      remote: remoteRaw,
      remoteHost: remote.host,
      remotePort: remote.port,
      interfaceName: (cells[1] ?? "").trim(),
      state: (cells[2] ?? "").trim(),
      bytesIn: parseByteCount(cells[3]),
      bytesOut: parseByteCount(cells[4]),
    })
  }

  return sockets
}

/**
 * 采集一次系统当前连接级流量。
 * 加 `-n` 关闭 DNS 反查，本机单次耗时约 0.7 秒。
 */
export const snapshotSockets = async (): Promise<NettopSocket[]> => {
  const { stdout } = await execFileAsync(
    "/usr/bin/nettop",
    ["-n", "-L", "1", "-x", "-J", "bytes_in,bytes_out,interface,state"],
    { maxBuffer: MAX_BUFFER, timeout: COMMAND_TIMEOUT_MS }
  )
  return parseNettopSockets(stdout)
}
