import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  ModemConfigViewSchema,
  ModemOverviewSchema,
  ModemTestResultSchema,
  SetModemLedBodySchema,
  SetModemSecurityBodySchema,
  TestModemConnectionBodySchema,
  UpdateModemConfigBodySchema,
} from "../schemas/modem"

const errors = errorResponses(400, 403, 404, 409, 500)

export const modemRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.modemOverview),
    summary: "获取光猫实时状态与配置总览",
    responses: {
      200: jsonContent(ModemOverviewSchema, "光猫实时总览"),
      ...errors,
    },
  }),
  getConfig: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.modemConfig),
    summary: "读取光猫连接配置（不含明文密码）",
    responses: {
      200: jsonContent(ModemConfigViewSchema, "光猫连接配置"),
      ...errors,
    },
  }),
  updateConfig: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.modemConfig),
    summary: "保存光猫连接配置",
    request: { body: jsonBody(UpdateModemConfigBodySchema) },
    responses: {
      200: jsonContent(ModemConfigViewSchema, "更新后的光猫连接配置"),
      ...errors,
    },
  }),
  testConnection: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.modemTest),
    summary: "测试光猫登录凭据与权限角色",
    request: { body: jsonBody(TestModemConnectionBodySchema) },
    responses: {
      200: jsonContent(ModemTestResultSchema, "测试结果"),
      ...errors,
    },
  }),
  setSecurity: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.modemSecurity),
    summary: "调整光猫 IPv4/IPv6 防火墙状态",
    request: { body: jsonBody(SetModemSecurityBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errors,
    },
  }),
  setLed: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.modemLed),
    summary: "切换光猫面板指示灯",
    request: { body: jsonBody(SetModemLedBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errors,
    },
  }),
  reboot: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.modemReboot),
    summary: "重启光猫设备",
    responses: {
      200: jsonContent(ActionResponseSchema, "重启指令提交结果"),
      ...errors,
    },
  }),
} as const
