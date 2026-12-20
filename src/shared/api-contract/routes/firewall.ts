import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  AddFirewallRuleBodySchema,
  DeleteFirewallRuleBodySchema,
  FirewallActionResponseSchema,
  FirewallOverviewSchema,
  ToggleFirewallBodySchema,
} from "../schemas/firewall"

const errors = errorResponses(400, 409, 500)

export const firewallRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.firewallOverview),
    summary: "获取防火墙概览",
    responses: {
      200: jsonContent(FirewallOverviewSchema, "防火墙概览"),
      ...errors,
    },
  }),
  toggle: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.firewallToggle),
    summary: "切换防火墙开关",
    request: { body: jsonBody(ToggleFirewallBodySchema) },
    responses: {
      200: jsonContent(FirewallActionResponseSchema, "开关设置结果"),
      ...errors,
    },
  }),
  addRule: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.firewallRule),
    summary: "新增防火墙规则",
    request: { body: jsonBody(AddFirewallRuleBodySchema) },
    responses: {
      200: jsonContent(FirewallActionResponseSchema, "新增规则结果"),
      ...errors,
    },
  }),
  deleteRule: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.firewallRulesDelete),
    summary: "删除防火墙规则",
    request: { body: jsonBody(DeleteFirewallRuleBodySchema) },
    responses: {
      200: jsonContent(FirewallActionResponseSchema, "删除规则结果"),
      ...errors,
    },
  }),
  reload: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.firewallReload),
    summary: "重载防火墙规则",
    responses: {
      200: jsonContent(FirewallActionResponseSchema, "重载结果"),
      ...errors,
    },
  }),
} as const
