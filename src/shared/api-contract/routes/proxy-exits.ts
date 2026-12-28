import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  fullErrorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  ApplyProxyExitsResponseSchema,
  CheckProxyExitsBodySchema,
  CheckProxyExitsResponseSchema,
  ProbeProxyExitsBodySchema,
  ProbeProxyExitsResponseSchema,
  ProxyExitIdParamsSchema,
  ProxyExitSchema,
  ProxyExitsOverviewSchema,
  UpsertProxyExitBodySchema,
} from "../schemas/proxy-exits"

export const proxyExitsRoutes = {
  getProxyExits: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.proxyExits),
    tags: ["proxy-exits"],
    summary: "获取代理出口列表、同 IP 冲突与可用引擎策略组",
    responses: {
      200: jsonContent(ProxyExitsOverviewSchema, "成功"),
      ...errorResponses(500),
    },
  }),
  upsertProxyExit: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyExits),
    tags: ["proxy-exits"],
    summary: "创建或更新代理出口（固定端口 ↔ 引擎策略组）",
    request: {
      body: jsonBody(UpsertProxyExitBodySchema),
    },
    responses: {
      200: jsonContent(ProxyExitSchema, "已保存"),
      ...fullErrorResponses,
    },
  }),
  deleteProxyExit: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.proxyExit),
    tags: ["proxy-exits"],
    summary: "删除指定代理出口",
    request: {
      params: ProxyExitIdParamsSchema,
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除"),
      ...fullErrorResponses,
    },
  }),
  probeProxyExits: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyExitsProbe),
    tags: ["proxy-exits"],
    summary: "经由出口自身（socks5h 远端 DNS）实测真实出口 IP",
    request: {
      body: jsonBody(ProbeProxyExitsBodySchema),
    },
    responses: {
      200: jsonContent(ProbeProxyExitsResponseSchema, "探测完成"),
      ...fullErrorResponses,
    },
  }),
  checkProxyExits: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyExitsCheck),
    tags: ["proxy-exits"],
    summary: "经由出口访问 Google 测试节点可用性与耗时",
    request: {
      body: jsonBody(CheckProxyExitsBodySchema),
    },
    responses: {
      200: jsonContent(CheckProxyExitsResponseSchema, "测试完成"),
      ...fullErrorResponses,
    },
  }),
  applyProxyExits: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyExitsApply),
    tags: ["proxy-exits"],
    summary: "将全部代理出口渲染为引擎 listeners 并热重载",
    responses: {
      200: jsonContent(ApplyProxyExitsResponseSchema, "已应用"),
      ...fullErrorResponses,
    },
  }),
} as const
