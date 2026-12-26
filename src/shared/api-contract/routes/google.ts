import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  publicErrorResponses,
} from "../openapi"
import {
  GoogleCredentialInspectResponseSchema,
  GoogleCredentialSecretBodySchema,
  GoogleCredentialSecretResponseSchema,
  GoogleCredentialsOverviewSchema,
  GoogleCredentialTargetBodySchema,
} from "../schemas/google"

export const googleRoutes = {
  getGoogleCredentials: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.googleCredentials),
    summary: "读取本机 Google 登录凭据概览（脱敏）",
    responses: {
      200: jsonContent(
        GoogleCredentialsOverviewSchema,
        "本机 Google 登录凭据与账号池概览"
      ),
      ...publicErrorResponses,
    },
  }),
  readGoogleCredentialSecret: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.googleCredentialSecret),
    summary: "按需读取指定来源的 Google Token 明文",
    request: { body: jsonBody(GoogleCredentialSecretBodySchema) },
    responses: {
      200: jsonContent(
        GoogleCredentialSecretResponseSchema,
        "指定字段的 Token 明文与摘要"
      ),
      ...publicErrorResponses,
    },
  }),
  inspectGoogleCredential: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.googleCredentialInspect),
    summary: "使用本机 access_token 在线读取 Google userinfo 与 tokeninfo",
    request: { body: jsonBody(GoogleCredentialTargetBodySchema) },
    responses: {
      200: jsonContent(
        GoogleCredentialInspectResponseSchema,
        "Google 在线用户信息与 Token 校验信息"
      ),
      ...publicErrorResponses,
    },
  }),
} as const
