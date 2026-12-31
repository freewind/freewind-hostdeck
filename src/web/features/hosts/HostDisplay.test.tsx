// @vitest-environment jsdom
import type {
  HostsOverviewResponse,
  HostsStatusResponse,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { HostDisplay, HostDisplayProvider } from "./HostDisplay"

const sampleOverview: HostsOverviewResponse = {
  local: {
    id: "local",
    instanceId: "inst-local",
    displayName: "MacBook-Pro",
    listenHost: "0.0.0.0",
    port: 51510,
    primaryIp: "192.168.1.59",
    expiresAt: null,
    icon: "laptop",
    iconColor: "blue",
    networkKind: null,
    interfaces: [],
  },
  hosts: [
    {
      id: "host-e3",
      name: "e3",
      host: "192.168.1.82",
      port: 51510,
      source: "manual",
      instanceId: "inst-e3",
      enabled: true,
      position: 0,
      createdAt: 1000,
      updatedAt: 1000,
      expiresAt: null,
      icon: "cloud",
      iconColor: "rose",
      networkKind: null,
    },
    {
      id: "host-mi6",
      name: "MI 6",
      host: "192.168.1.89",
      port: 51510,
      source: "manual",
      instanceId: "inst-mi6",
      enabled: true,
      position: 1,
      createdAt: 1000,
      updatedAt: 1000,
      expiresAt: null,
      icon: "smartphone",
      iconColor: "emerald",
      networkKind: null,
    },
  ],
  hostOrder: [],
  discovered: [],
  scannedSubnets: [],
  lastScannedAt: null,
}

const sampleStatus: HostsStatusResponse = {
  checkedAt: 1000,
  localPlatform: "darwin",
  hosts: [
    {
      id: "host-e3",
      reachable: false,
      platform: "linux",
      latencyMs: null,
    },
    {
      id: "host-mi6",
      reachable: true,
      platform: "android",
      latencyMs: 12,
    },
  ],
}

afterEach(cleanup)

describe("HostDisplay", () => {
  it("从 HostDisplayProvider 读取自定义图标、颜色、离线态与 Android 后缀", () => {
    const qc = new QueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <HostDisplayProvider overview={sampleOverview} status={sampleStatus}>
          <HostDisplay hostId="host-e3" />
          <HostDisplay hostId="host-mi6" />
        </HostDisplayProvider>
      </QueryClientProvider>
    )

    expect(screen.getByText("e3")).toBeTruthy()
    expect(screen.getByText("MI 6")).toBeTruthy()
    expect(
      container.querySelectorAll("[data-slot='host-icon-offline']").length
    ).toBe(1)
    expect(
      container.querySelectorAll("[data-slot='host-android-icon']").length
    ).toBe(1)
  })

  it("显式传入 offline / name 时优先使用调用方覆盖值", () => {
    const qc = new QueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <HostDisplayProvider overview={sampleOverview} status={sampleStatus}>
          <HostDisplay hostId="host-e3" name="e3-override" offline={false} />
        </HostDisplayProvider>
      </QueryClientProvider>
    )

    expect(screen.getByText("e3-override")).toBeTruthy()
    expect(
      container.querySelector("[data-slot='host-icon-offline']")
    ).toBeNull()
  })
})
