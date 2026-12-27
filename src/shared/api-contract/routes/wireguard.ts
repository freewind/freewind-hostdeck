import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  WireguardOverviewSchema,
  WireguardPingBodySchema,
  WireguardPingResultSchema,
  WireguardRestartInterfaceBodySchema,
  WireguardTopologySchema,
  WireguardUnbanBodySchema,
} from "../schemas/wireguard"

const errors = errorResponses(400, 403, 409, 500)

export const wireguardRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.wireguardOverview),
    summary: "获取组网与安全概览",
    responses: {
      200: jsonContent(WireguardOverviewSchema, "组网与安全概览"),
      ...errors,
    },
  }),
  topology: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.wireguardTopology),
    summary: "动态探测 WireGuard 网络拓扑",
    responses: {
      200: jsonContent(
        WireguardTopologySchema,
        "基于公钥自动匹配的 WireGuard 拓扑"
      ),
      ...errors,
    },
  }),
  ping: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.wireguardPing),
    summary: "测试内网节点延迟",
    request: { body: jsonBody(WireguardPingBodySchema) },
    responses: {
      200: jsonContent(WireguardPingResultSchema, "Ping 测试结果"),
      ...errors,
    },
  }),
  restartInterface: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.wireguardInterfaceRestart),
    summary: "重启 WireGuard 接口",
    request: { body: jsonBody(WireguardRestartInterfaceBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "重启结果"),
      ...errors,
    },
  }),
  restartXray: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.wireguardXrayRestart),
    summary: "重启 Xray 节点服务",
    responses: {
      200: jsonContent(ActionResponseSchema, "重启结果"),
      ...errors,
    },
  }),
  restartHysteria2: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.wireguardHysteria2Restart),
    summary: "重启 Hysteria2 节点服务",
    responses: {
      200: jsonContent(ActionResponseSchema, "重启结果"),
      ...errors,
    },
  }),
  unbanIp: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.wireguardFail2banUnban),
    summary: "解封 fail2ban 拦截 IP",
    request: { body: jsonBody(WireguardUnbanBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "解封结果"),
      ...errors,
    },
  }),
} as const
