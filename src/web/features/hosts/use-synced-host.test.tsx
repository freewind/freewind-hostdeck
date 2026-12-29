// @vitest-environment jsdom
import { getActiveHostId, setActiveHostId } from "@shared/client-api"
import { GLOBAL_HOST_ID, LOCAL_HOST_ID } from "@shared/hosts"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, waitFor } from "@testing-library/react"
import {
  useListeningPorts,
  useMachineOverview,
  useTopProcesses,
} from "@web/features/dashboard/queries"
import {
  clearAllHostQueryClients,
  getHostQueryClient,
} from "@web/features/hosts/host-query-client"
import { useServerConfigQuery } from "@web/features/hosts/server-config-queries"
import { useSyncedHost } from "@web/features/hosts/use-synced-host"
import { useActiveTasks } from "@web/features/tasks/queries"
import { afterEach, describe, expect, it, vi } from "vitest"

const REMOTE_A = "remote-host-a"
const REMOTE_B = "remote-host-b"

const DashboardProbe = () => {
  useMachineOverview()
  useTopProcesses()
  useListeningPorts()
  return <div>dashboard-probe</div>
}

const HostShellProbe = ({
  hostParam,
  rootQueryClient,
}: {
  hostParam: string | undefined
  rootQueryClient: QueryClient
}) => {
  const { isGlobalMode, isHostSyncing, effectiveScopedHostId } = useSyncedHost({
    hostParam,
    enabledRemoteIds: [REMOTE_A, REMOTE_B],
    hostsLoaded: true,
    rootQueryClient,
  })
  const scopedClient = getHostQueryClient(
    effectiveScopedHostId,
    rootQueryClient
  )
  useServerConfigQuery(!isGlobalMode && !isHostSyncing, scopedClient)

  if (isGlobalMode || isHostSyncing) {
    return <div>{isGlobalMode ? "global-view" : "syncing"}</div>
  }
  return (
    <QueryClientProvider client={scopedClient}>
      <DashboardProbe />
    </QueryClientProvider>
  )
}

const LocalPwaTasksProbe = () => {
  useActiveTasks(true, LOCAL_HOST_ID)
  return null
}

describe("useSyncedHost", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    cleanup()
    clearAllHostQueryClients()
    setActiveHostId(LOCAL_HOST_ID)
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it("全局视图下不会把 global 写入 activeHostId，也不会误打 /api/hosts/global/proxy/*", async () => {
    const requestedUrls: string[] = []
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input))
      return new Response(JSON.stringify({ tasks: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })
    const rootQueryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const { rerender } = render(
      <QueryClientProvider client={rootQueryClient}>
        <LocalPwaTasksProbe />
        <HostShellProbe
          hostParam={GLOBAL_HOST_ID}
          rootQueryClient={rootQueryClient}
        />
      </QueryClientProvider>
    )

    expect(getActiveHostId()).toBe(LOCAL_HOST_ID)

    // 从 global 切到 remote-a 时，首帧 isHostSyncing=true 不挂载单机查询；
    // useLayoutEffect 同步 activeHostId 后再发起请求，全部命中 remote-a。
    rerender(
      <QueryClientProvider client={rootQueryClient}>
        <LocalPwaTasksProbe />
        <HostShellProbe
          hostParam={REMOTE_A}
          rootQueryClient={rootQueryClient}
        />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(
        requestedUrls.some((url) =>
          url.includes(`/api/hosts/${REMOTE_A}/proxy/api/dashboard/overview`)
        )
      ).toBe(true)
      expect(
        requestedUrls.some((url) =>
          url.includes(`/api/hosts/${REMOTE_A}/proxy/api/dashboard/processes`)
        )
      ).toBe(true)
      expect(
        requestedUrls.some((url) =>
          url.includes(`/api/hosts/${REMOTE_A}/proxy/api/dashboard/ports`)
        )
      ).toBe(true)
      expect(
        requestedUrls.some((url) =>
          url.includes(`/api/hosts/${REMOTE_A}/proxy/api/server-config`)
        )
      ).toBe(true)
    })
    expect(getActiveHostId()).toBe(REMOTE_A)

    // 从 remote-a 切回 global 时，不把 global 写入 activeHostId，也不发 dashboard 请求到 global。
    rerender(
      <QueryClientProvider client={rootQueryClient}>
        <LocalPwaTasksProbe />
        <HostShellProbe
          hostParam={GLOBAL_HOST_ID}
          rootQueryClient={rootQueryClient}
        />
      </QueryClientProvider>
    )

    expect(getActiveHostId()).toBe(LOCAL_HOST_ID)
    expect(
      requestedUrls.filter((url) => url.includes("/api/hosts/global/proxy/"))
    ).toEqual([])
    expect(
      requestedUrls.some(
        (url) => url === "/api/tasks?status=active&pageSize=50"
      )
    ).toBe(true)
  })

  it("在 global 与 remote 之间切换时，root 上的 useActiveTasks(true, LOCAL_HOST_ID) 始终直连本机", async () => {
    const requestedUrls: string[] = []
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input))
      return new Response(JSON.stringify({ tasks: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })
    setActiveHostId(GLOBAL_HOST_ID)
    const rootQueryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={rootQueryClient}>
        <LocalPwaTasksProbe />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(requestedUrls).toEqual(["/api/tasks?status=active&pageSize=50"])
    })
  })

  it("切进 global 时不会误清本机查询缓存，切到其他远程主机时正常切换 activeHostId", () => {
    const rootQueryClient = new QueryClient()
    rootQueryClient.setQueryData(["dashboard", "overview"], { ok: true })
    const clearSpy = vi.spyOn(rootQueryClient, "removeQueries")

    const { rerender } = render(
      <HostShellProbe
        hostParam={LOCAL_HOST_ID}
        rootQueryClient={rootQueryClient}
      />
    )
    expect(getActiveHostId()).toBe(LOCAL_HOST_ID)

    rerender(
      <HostShellProbe
        hostParam={GLOBAL_HOST_ID}
        rootQueryClient={rootQueryClient}
      />
    )
    expect(clearSpy).not.toHaveBeenCalled()
    expect(getActiveHostId()).toBe(LOCAL_HOST_ID)

    rerender(
      <HostShellProbe hostParam={REMOTE_B} rootQueryClient={rootQueryClient} />
    )
    expect(getActiveHostId()).toBe(REMOTE_B)
  })
})
