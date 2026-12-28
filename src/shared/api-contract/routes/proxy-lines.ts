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
  ApplyProxyLinesResponseSchema,
  CheckProxyLinesBodySchema,
  CheckProxyLinesResponseSchema,
  ProbeProxyLinesBodySchema,
  ProbeProxyLinesResponseSchema,
  ProxyLineIdParamsSchema,
  ProxyLineSchema,
  ProxyLinesOverviewSchema,
  UpsertProxyLineBodySchema,
} from "../schemas/proxy-lines"

export const proxyLinesRoutes = {
  getProxyLines: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.proxyLines),
    tags: ["proxy-lines"],
    summary: "获取代理线路列表、同 IP 冲突与可用引擎策略组",
    responses: {
      200: jsonContent(ProxyLinesOverviewSchema, "成功"),
      ...errorResponses(500),
    },
  }),
  upsertProxyLine: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyLines),
    tags: ["proxy-lines"],
    summary: "创建或更新代理线路（固定端口 ↔ 引擎策略组）",
    request: {
      body: jsonBody(UpsertProxyLineBodySchema),
    },
    responses: {
      200: jsonContent(ProxyLineSchema, "已保存"),
      ...fullErrorResponses,
    },
  }),
  deleteProxyLine: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.proxyLine),
    tags: ["proxy-lines"],
    summary: "删除指定代理线路",
    request: {
      params: ProxyLineIdParamsSchema,
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除"),
      ...fullErrorResponses,
    },
  }),
  probeProxyLines: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyLinesProbe),
    tags: ["proxy-lines"],
    summary: "经由出口自身（socks5h 远端 DNS）实测真实线路 IP",
    request: {
      body: jsonBody(ProbeProxyLinesBodySchema),
    },
    responses: {
      200: jsonContent(ProbeProxyLinesResponseSchema, "探测完成"),
      ...fullErrorResponses,
    },
  }),
  checkProxyLines: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyLinesCheck),
    tags: ["proxy-lines"],
    summary: "经由出口访问 Google 测试节点可用性与耗时",
    request: {
      body: jsonBody(CheckProxyLinesBodySchema),
    },
    responses: {
      200: jsonContent(CheckProxyLinesResponseSchema, "测试完成"),
      ...fullErrorResponses,
    },
  }),
  applyProxyLines: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.proxyLinesApply),
    tags: ["proxy-lines"],
    summary: "将全部代理线路渲染为引擎 listeners 并热重载",
    responses: {
      200: jsonContent(ApplyProxyLinesResponseSchema, "已应用"),
      ...fullErrorResponses,
    },
  }),
} as const
