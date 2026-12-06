import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  isConnectableLanIpv4,
  type MdnsServiceRecordInput,
  type NetworkInterfaceCandidate,
  rankLanIpv4Candidates,
  resolveDiscoveredServiceIp,
  resolveMdnsAdvertisedIp,
  sanitizeMdnsInstanceName,
} from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)
const sample = JSON.parse(
  readFileSync(path.join(fixturesDir, "hosts-samples.json"), "utf8")
) as {
  readonly multiNicCandidates: readonly NetworkInterfaceCandidate[]
  readonly mdnsDiscoveryRecords: readonly MdnsServiceRecordInput[]
}

describe("Hosts storage & mDNS IP selection rules", () => {
  it("排除 127/8、169.254/16 与 Clash FakeIP 198.18/15", () => {
    expect(isConnectableLanIpv4("127.0.0.1")).toBe(false)
    expect(isConnectableLanIpv4("169.254.1.2")).toBe(false)
    expect(isConnectableLanIpv4("198.18.0.1")).toBe(false)
    expect(isConnectableLanIpv4("198.19.255.254")).toBe(false)
    expect(isConnectableLanIpv4("192.168.1.59")).toBe(true)
    expect(isConnectableLanIpv4("::ffff:10.0.0.5")).toBe(true)
  })

  it("多网卡环境按物理私网优先级筛选，绝不误选 utun/docker/lo", () => {
    const ranked = rankLanIpv4Candidates(sample.multiNicCandidates)
    expect(ranked.map((item) => item.address)).toEqual([
      "192.168.1.59",
      "10.0.0.25",
    ])
    expect(resolveMdnsAdvertisedIp(sample.multiNicCandidates, null)).toBe(
      "192.168.1.59"
    )
    expect(
      resolveMdnsAdvertisedIp(sample.multiNicCandidates, "10.0.0.25")
    ).toBe("10.0.0.25")
    // 即使传入无效或已消失的偏好 IP，也会安全回落到优选物理网卡 IP
    expect(
      resolveMdnsAdvertisedIp(sample.multiNicCandidates, "198.18.0.1")
    ).toBe("192.168.1.59")
  })

  it("发现远端 mDNS 主机时优先取 TXT.ip 注册 IP，其次取可连 A 记录或 referer", () => {
    const [first, second, third] = sample.mdnsDiscoveryRecords
    expect(first && resolveDiscoveredServiceIp(first)).toBe("192.168.1.88")
    expect(second && resolveDiscoveredServiceIp(second)).toBe("192.168.50.12")
    expect(third && resolveDiscoveredServiceIp(third)).toBe("10.0.1.33")
  })

  it("清洗 mDNS 实例名，移除点号与换行并附带短实例后缀", () => {
    expect(sanitizeMdnsInstanceName("Mac.Studio\nHome", "abcdef1234")).toBe(
      "Mac-Studio Home (abcdef)"
    )
  })
})
