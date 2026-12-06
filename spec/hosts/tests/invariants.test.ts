import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createHostsStore, transitionHosts } from "../src/hostsMachine"
import { LOCAL_HOST_ID } from "../src/storage"
import type { HostsEvent } from "../src/types"
import { deriveHostsView } from "../src/view"

const checkHostsInvariants = (store: ReturnType<typeof createHostsStore>) => {
  const state = store.getState()
  const view = deriveHostsView(state)

  // 1. 仅 ready 态展示主机标签栏，且首位固定为本机
  if (state.phase === "ready") {
    expect(view.HostTabsBar.visible).toBe(true)
    expect(view.HostTabsBar.tabs[0]?.id).toBe(LOCAL_HOST_ID)
    expect(view.HostTabsBar.tabs[0]?.isLocal).toBe(true)
  } else {
    expect(view.HostTabsBar.visible).toBe(false)
  }

  // 2. activeHostId 必须是 local 或当前已启用的远程主机之一
  const validIds = new Set([
    LOCAL_HOST_ID,
    ...state.remoteHosts.filter((item) => item.enabled).map((item) => item.id),
  ])
  expect(validIds.has(state.activeHostId)).toBe(true)

  // 3. 远程主机上报的 401（hasUpstreamProxyHeader=true）绝不触发主控台整站登出
  expect(state.globalLoggedOutCount).toBe(0)

  // 4. 表单与删除确认弹窗互斥
  if (view.AddOrEditHostDialog.open) {
    expect(view.DeleteHostConfirmDialog.open).toBe(false)
  }
  if (view.DeleteHostConfirmDialog.open) {
    expect(view.AddOrEditHostDialog.open).toBe(false)
  }
}

describe("Hosts state machine invariants", () => {
  it("确定性随机事件流保持全部不变量且无意义事件保持引用不变", () => {
    const store = createHostsStore()
    const nextInt = createSeededRng(20261207)

    const pool: readonly HostsEvent[] = [
      {
        type: "LOAD_OK",
        local: {
          id: "local",
          instanceId: "inst-1",
          displayName: "Local-Mac",
          listenHost: "0.0.0.0",
          port: 51510,
          mdnsEnabled: true,
          mdnsPreferredIp: null,
          registeredIp: "192.168.1.59",
          interfaces: [
            {
              interfaceName: "en1",
              address: "192.168.1.59",
              recommended: true,
            },
          ],
        },
        remoteHosts: [
          {
            id: "host-a",
            name: "Host-A",
            host: "192.168.1.88",
            port: 51510,
            hasPassword: true,
            source: "mdns",
            mdnsId: "inst-2",
            enabled: true,
            position: 0,
            createdAt: 1000,
            updatedAt: 1000,
          },
        ],
        discovered: [
          {
            instanceId: "inst-2",
            name: "Host-A",
            ip: "192.168.1.88",
            port: 51510,
            platform: "linux",
            isSelf: false,
            alreadyAddedHostId: "host-a",
            lastSeenAt: 1000,
          },
        ],
      },
      { type: "OPEN_HOST_SETTINGS" },
      { type: "SELECT_HOST_TAB", hostId: "local" },
      { type: "SELECT_HOST_TAB", hostId: "host-a" },
      { type: "SELECT_FEATURE", feature: "processes" },
      { type: "SELECT_FEATURE", feature: "system-services" },
      { type: "START_DISCOVER" },
      { type: "DISCOVER_OK", discovered: [] },
      { type: "OPEN_MANUAL_ADD_DIALOG" },
      { type: "SELECT_DISCOVERED_HOST", instanceId: "inst-2" },
      {
        type: "UPDATE_HOST_FORM",
        patch: { name: "Node-B", host: "192.168.1.90", port: 51510 },
      },
      { type: "TEST_HOST_START" },
      {
        type: "TEST_HOST_DONE",
        result: {
          reachable: true,
          authenticated: true,
          latencyMs: 12,
          instanceId: "inst-3",
          displayName: "Node-B",
          platform: "linux",
          registeredIp: "192.168.1.90",
          message: "连接成功",
        },
      },
      { type: "SUBMIT_HOST_FORM" },
      { type: "SUBMIT_HOST_ERR", message: "保存失败" },
      { type: "OPEN_DELETE_CONFIRM", hostId: "host-a" },
      { type: "CONFIRM_DELETE_HOST" },
      { type: "DELETE_HOST_OK", remoteHosts: [] },
      { type: "CLOSE_OVERLAY" },
      {
        type: "FEATURE_HTTP_ERROR",
        hostId: "host-a",
        status: 401,
        hasUpstreamProxyHeader: true,
        message: "目标主机鉴权失败",
      },
      { type: "CLEAR_FEATURE_ERROR", hostId: "host-a" },
    ]

    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkHostsInvariants(store)
    }

    const current = store.getState()
    expect(
      transitionHosts(current, {
        type: "SELECT_FEATURE",
        feature: current.activeFeature,
      })
    ).toBe(current)
  })
})
