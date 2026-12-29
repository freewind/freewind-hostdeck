import { GLOBAL_HOST_ID, LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  ApiRequestError,
  appendRequestUrl,
  createDomainClient,
  loggedFetch,
  unwrap,
  unwrapResponse,
} from "./client"
import { setActiveHostId } from "./host-target"

describe("client-api request URL in errors", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    setActiveHostId(LOCAL_HOST_ID)
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it("appendRequestUrl 拼接方法与请求路径且不重复追加", () => {
    expect(
      appendRequestUrl(
        "请求失败（HTTP 404）：目标主机不存在",
        "/api/hosts/global/proxy/api/system-services/restart-self",
        "POST"
      )
    ).toBe(
      "请求失败（HTTP 404）：目标主机不存在（POST /api/hosts/global/proxy/api/system-services/restart-self）"
    )

    expect(
      appendRequestUrl("请求失败（HTTP 404）：/api/foo", "/api/foo", "GET")
    ).toBe("请求失败（HTTP 404）：/api/foo")
  })

  it("unwrap 与 ApiRequestError 保留 requestUrl 和 method", () => {
    expect(() =>
      unwrap({
        status: 404,
        body: { message: "目标主机不存在" },
        requestUrl: "/api/hosts/global/proxy/api/system-services/restart-self",
        method: "POST",
      })
    ).toThrow(
      "请求失败（HTTP 404）：目标主机不存在（POST /api/hosts/global/proxy/api/system-services/restart-self）"
    )

    const err = new ApiRequestError(
      "请求失败（HTTP 500）",
      500,
      undefined,
      undefined,
      false,
      null,
      "/api/test?a=1",
      "GET"
    )
    expect(err.requestUrl).toBe("/api/test?a=1")
    expect(err.method).toBe("GET")
    expect(err.message).toBe("请求失败（HTTP 500）（GET /api/test?a=1）")
  })

  it("createDomainClient 与 unwrapResponse 自动带出实际代理 URL", async () => {
    setActiveHostId(GLOBAL_HOST_ID)
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "目标主机不存在" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    )
    const api = createDomainClient<"systemServices">()

    await expect(
      unwrapResponse(await api.api["system-services"]["restart-self"].$post())
    ).rejects.toMatchObject({
      status: 404,
      requestUrl: "/api/hosts/global/proxy/api/system-services/restart-self",
      method: "POST",
      message:
        "请求失败（HTTP 404）：目标主机不存在（POST /api/hosts/global/proxy/api/system-services/restart-self）",
    })
  })

  it("网络请求失败时也会带上请求方法与 URL", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    const api = createDomainClient<"global">()

    await expect(api.api.global["self-deploy"].$get()).rejects.toMatchObject({
      status: null,
      requestUrl: "/api/global/self-deploy",
      method: "GET",
      message: "网络请求失败（GET /api/global/self-deploy）",
    })
  })

  it("loggedFetch 返回的 Response 经过 unwrapResponse 也携带 URL", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "无权限" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    )

    const response = await loggedFetch("/api/media/scan", { method: "POST" })
    await expect(unwrapResponse(response)).rejects.toMatchObject({
      status: 403,
      requestUrl: "/api/media/scan",
      method: "POST",
      message: "请求失败（HTTP 403）：无权限（POST /api/media/scan）",
    })
  })
})
