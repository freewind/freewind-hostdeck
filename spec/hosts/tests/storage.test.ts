import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildSlash24Targets,
  isIgnoredInterface,
  isUsableLanIpv4,
  type NetworkInterfaceCandidate,
  rankLanIpv4Candidates,
} from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)
const sample = JSON.parse(
  readFileSync(path.join(fixturesDir, "hosts-samples.json"), "utf8")
) as {
  readonly multiNicCandidates: readonly NetworkInterfaceCandidate[]
}

describe("Hosts storage & lan-scan IP selection rules", () => {
  it("排除 127/8、169.254/16、CGNAT 100.64/10 与 Clash FakeIP 198.18/15", () => {
    expect(isUsableLanIpv4("127.0.0.1")).toBe(false)
    expect(isUsableLanIpv4("169.254.1.2")).toBe(false)
    expect(isUsableLanIpv4("100.64.0.1")).toBe(false)
    expect(isUsableLanIpv4("198.18.0.1")).toBe(false)
    expect(isUsableLanIpv4("198.19.255.254")).toBe(false)
    expect(isUsableLanIpv4("192.168.1.59")).toBe(true)
    expect(isUsableLanIpv4("172.20.10.2")).toBe(true)
    expect(isUsableLanIpv4("::ffff:10.0.0.5")).toBe(true)
  })

  it("黑名单接口全部剔除，多网卡按 lan-scan 优先级排序去重", () => {
    expect(isIgnoredInterface("utun4")).toBe(true)
    expect(isIgnoredInterface("docker0")).toBe(true)
    expect(isIgnoredInterface("rmnet_data0")).toBe(true)
    expect(isIgnoredInterface("en1")).toBe(false)

    const ranked = rankLanIpv4Candidates(sample.multiNicCandidates)
    expect(ranked.map((item) => item.address)).toEqual([
      "10.0.0.25",
      "192.168.1.59",
    ])
  })

  it("由本机 IP 推导 /24 目标并排除自身", () => {
    const plan = buildSlash24Targets(["192.168.1.59"])
    expect(plan.subnets).toEqual(["192.168.1.0/24"])
    expect(plan.targets).toHaveLength(253)
    expect(plan.targets).not.toContain("192.168.1.59")
  })
})
