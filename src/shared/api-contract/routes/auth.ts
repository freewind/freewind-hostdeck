import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, jsonBody, jsonContent } from "../openapi"
import {
  AuthErrorSchema,
  AuthResultSchema,
  AuthStatusSchema,
  LoginBodySchema,
} from "../schemas/auth"

export const authRoutes = {
  getAuthStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.authStatus),
    responses: {
      200: jsonContent(AuthStatusSchema, "认证状态"),
    },
  }),
  login: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.authLogin),
    request: { body: jsonBody(LoginBodySchema) },
    responses: {
      200: jsonContent(AuthResultSchema, "登录成功"),
      401: jsonContent(AuthErrorSchema, "密码错误或未配置"),
      429: jsonContent(AuthErrorSchema, "尝试过于频繁"),
    },
  }),
} as const
