// @vitest-environment jsdom
import type { ServerConfigResponse } from "@shared/api-contract"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { serverConfigKeys, useServerConfigQuery } from "./server-config-queries"

const mockFetchServerConfig = vi.fn<() => Promise<ServerConfigResponse>>()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchServerConfig: () => mockFetchServerConfig(),
  }
})

const makeConfig = (
  platform: string,
  hostname: string
): ServerConfigResponse => ({
  platform,
  osLabel: platform,
  hostname,
  homeDir: "/tmp",
  features: [
    {
      key: "overview",
      label: "概览",
      available: true,
      enabled: true,
      reason: null,
    },
  ],
  config: {
    disabledFeatures: [],
    flclash: { enabled: null, dataDir: "", controllerUrl: "", secret: "" },
    mihomoTraffic: { enabled: null, serviceUrl: "" },
    frp: { enabled: null, serviceName: "", binaryPath: "", configPath: "" },
    caddy: {
      enabled: null,
      serviceName: "",
      binaryPath: "",
      configFile: "",
      adminUrl: "",
    },
    files: { rootPath: "", defaultPath: "" },
    pi: { agentDir: "" },
  },
})

const Probe = ({
  client,
  enabled = true,
}: {
  client: QueryClient
  enabled?: boolean
}) => {
  const query = useServerConfigQuery(enabled, client)
  return (
    <div>
      <span data-testid="platform">{query.data?.platform ?? "loading"}</span>
      <span data-testid="hostname">{query.data?.hostname ?? "none"}</span>
    </div>
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("useServerConfigQuery", () => {
  it("切换 queryClient（从 Android 主机切回本机）时立即切换 observer，不保留旧主机的 platform", async () => {
    const androidClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const localClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    androidClient.setQueryData(
      serverConfigKeys.profile,
      makeConfig("android", "redmi-note")
    )

    let resolveLocal: ((value: ServerConfigResponse) => void) | undefined
    mockFetchServerConfig.mockImplementation(
      () =>
        new Promise<ServerConfigResponse>((resolve) => {
          resolveLocal = resolve
        })
    )

    const { rerender } = render(<Probe client={androidClient} />)
    expect(screen.getByTestId("platform").textContent).toBe("android")
    expect(screen.getByTestId("hostname").textContent).toBe("redmi-note")

    // 切到未缓存的本机 client：应立刻丢掉 android 缓存并向本机重新拉取
    rerender(<Probe client={localClient} />)
    expect(screen.getByTestId("platform").textContent).toBe("loading")
    expect(screen.getByTestId("hostname").textContent).toBe("none")

    await waitFor(() => {
      expect(mockFetchServerConfig).toHaveBeenCalledTimes(1)
    })

    resolveLocal?.(makeConfig("linux", "9700x-9.local"))
    await waitFor(() => {
      expect(screen.getByTestId("platform").textContent).toBe("linux")
      expect(screen.getByTestId("hostname").textContent).toBe("9700x-9.local")
    })

    // 切回已有缓存的 androidClient：应立即读到 android 配置
    rerender(<Probe client={androidClient} />)
    expect(screen.getByTestId("platform").textContent).toBe("android")
    expect(screen.getByTestId("hostname").textContent).toBe("redmi-note")
  })

  it("enabled 从 false 切回 true 时重新订阅并拉取，且响应同 client 的 setQueryData 更新", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    mockFetchServerConfig.mockResolvedValueOnce(
      makeConfig("darwin", "macbook.local")
    )

    const { rerender } = render(<Probe client={client} enabled={false} />)
    expect(mockFetchServerConfig).not.toHaveBeenCalled()
    expect(screen.getByTestId("platform").textContent).toBe("loading")

    rerender(<Probe client={client} enabled={true} />)
    await waitFor(() => {
      expect(screen.getByTestId("platform").textContent).toBe("darwin")
      expect(screen.getByTestId("hostname").textContent).toBe("macbook.local")
    })

    act(() => {
      client.setQueryData(
        serverConfigKeys.profile,
        makeConfig("linux", "updated.local")
      )
    })
    await waitFor(() => {
      expect(screen.getByTestId("platform").textContent).toBe("linux")
      expect(screen.getByTestId("hostname").textContent).toBe("updated.local")
    })
  })
})
