import { GLOBAL_HOST_ID, LOCAL_HOST_ID } from "@shared/hosts"
import { describe, expect, it } from "vitest"
import { resolveTargetApiPath } from "./host-target"

describe("resolveTargetApiPath", () => {
  it("全局聚合与拓扑接口始终直连主控端，不被改写为远程主机代理路径", () => {
    const localOnlyPaths = [
      "/api/global/overview",
      "/api/global/hardware",
      "/api/global/ports",
      "/api/global/services",
      "/api/global/network",
      "/api/global/features",
      "/api/global/fs-index",
      "/api/global/speedtest",
      "/api/global/future-endpoint?foo=bar",
      "/api/wireguard/topology",
      "/api/hosts",
      "/api/hosts/status",
      "/api/hosts/order",
      "/api/files/cross-host-transfer",
      "/api/logduck/logs",
    ]

    for (const hostId of [GLOBAL_HOST_ID, "remote-1", LOCAL_HOST_ID]) {
      for (const path of localOnlyPaths) {
        expect(resolveTargetApiPath(path, hostId)).toBe(path)
      }
    }
  })

  it("普通业务接口在指定远程主机时走代理路径", () => {
    expect(resolveTargetApiPath("/api/fs-index/status", "remote-1")).toBe(
      "/api/hosts/remote-1/proxy/api/fs-index/status"
    )
    expect(resolveTargetApiPath("/api/fs-index/status", LOCAL_HOST_ID)).toBe(
      "/api/fs-index/status"
    )
  })
})
