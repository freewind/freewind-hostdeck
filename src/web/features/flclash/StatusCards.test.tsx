// @vitest-environment jsdom

import type {
  FlClashProxiesResponse,
  FlClashRoutingResponse,
  FlClashStatus,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { StatusCards } from "./StatusCards"

afterEach(() => {
  cleanup()
})

const createStatus = (mode = "rule"): FlClashStatus => ({
  sampledAt: 1700000000000,
  clientKind: "mihomo",
  availability: { state: "available", message: null },
  controllerTarget: "127.0.0.1:9090",
  core: { version: "v1.19.0", meta: true },
  config: {
    mode,
    mixedPort: 7890,
    allowLan: true,
    tunEnabled: true,
  },
  traffic: {
    downloadRate: 2048,
    uploadRate: 1024,
    downloadTotal: 1048576,
    uploadTotal: 524288,
  },
  sections: {
    core: { state: "available", message: null },
    config: { state: "available", message: null },
    traffic: { state: "available", message: null },
  },
})

const proxies: FlClashProxiesResponse = {
  sampledAt: 1700000000000,
  availability: { state: "available", message: null },
  proxies: [
    {
      name: "PROXY",
      type: "Selector",
      providerName: null,
      alive: true,
      selected: "自动选择",
      fixed: null,
      members: ["自动选择", "香港-01"],
      delays: [],
    },
    {
      name: "自动选择",
      type: "URLTest",
      providerName: null,
      alive: true,
      selected: "香港-01",
      fixed: null,
      members: ["香港-01"],
      delays: [],
    },
    {
      name: "香港-01",
      type: "Shadowsocks",
      providerName: "sub-1",
      alive: true,
      selected: null,
      fixed: null,
      members: [],
      delays: [{ time: "2026-12-16T12:00:00Z", delay: 42 }],
    },
  ],
}

const routing: FlClashRoutingResponse = {
  configPath: "/etc/mihomo/config.yaml",
  sampledAt: 1700000000000,
  matchTarget: "PROXY",
  ruleProviders: [],
  groups: [],
  rules: [],
  targetCounts: [],
}

const renderWithClient = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("StatusCards", () => {
  it("合并上传与下载速率到同一卡片并展示当前使用的节点", () => {
    renderWithClient(
      <StatusCards
        status={createStatus("rule")}
        proxies={proxies}
        routing={routing}
      />
    )

    expect(screen.getByText("当前节点")).not.toBeNull()
    expect(screen.getByText("香港-01")).not.toBeNull()
    expect(screen.getByText("PROXY → 自动选择 → 香港-01")).not.toBeNull()

    expect(screen.getByText("实时速率")).not.toBeNull()
    expect(screen.getByText("下载 2.0 KB/s · 上传 1.0 KB/s")).not.toBeNull()
    expect(screen.queryByText("下载速率")).toBeNull()
    expect(screen.queryByText("上传速率")).toBeNull()
  })

  it("在存在多条不同出口节点的活动连接时展示全部使用中节点及连接数", () => {
    renderWithClient(
      <StatusCards
        status={createStatus("rule")}
        proxies={proxies}
        routing={routing}
        connections={[
          {
            id: "c1",
            source: "192.168.1.10",
            destination: "api.openai.com",
            network: "tcp",
            process: null,
            upload: 100,
            download: 200,
            startedAt: "2026-12-16T12:00:00Z",
            chains: ["🇺🇸美国-01", "AI策略"],
            rule: "GEOSITE",
            rulePayload: "openai",
          },
          {
            id: "c2",
            source: "192.168.1.10",
            destination: "claude.ai",
            network: "tcp",
            process: null,
            upload: 100,
            download: 200,
            startedAt: "2026-12-16T12:00:01Z",
            chains: ["🇺🇸美国-01", "AI策略"],
            rule: "GEOSITE",
            rulePayload: "anthropic",
          },
          {
            id: "c3",
            source: "192.168.1.10",
            destination: "github.com",
            network: "tcp",
            process: null,
            upload: 100,
            download: 200,
            startedAt: "2026-12-16T12:00:02Z",
            chains: ["香港-01", "自动选择", "PROXY"],
            rule: "MATCH",
            rulePayload: null,
          },
          {
            id: "c4",
            source: "192.168.1.10",
            destination: "baidu.com",
            network: "tcp",
            process: null,
            upload: 100,
            download: 200,
            startedAt: "2026-12-16T12:00:03Z",
            chains: ["DIRECT"],
            rule: "GEOIP",
            rulePayload: "CN",
          },
        ]}
      />
    )

    expect(screen.getByText("使用中节点（2）")).not.toBeNull()
    expect(screen.getByText("AI策略 → 🇺🇸美国-01")).not.toBeNull()
    expect(screen.getByText("2 连接")).not.toBeNull()
    expect(screen.getByText("PROXY → 自动选择 → 香港-01")).not.toBeNull()
    expect(screen.getByText("1 连接")).not.toBeNull()
    expect(screen.queryByText("DIRECT")).toBeNull()
  })

  it("直连模式下当前节点显示 DIRECT", () => {
    renderWithClient(
      <StatusCards
        status={createStatus("direct")}
        proxies={proxies}
        routing={routing}
      />
    )

    expect(screen.getByText("DIRECT")).not.toBeNull()
    expect(screen.queryByText("PROXY → 自动选择 → 香港-01")).toBeNull()
  })
})
