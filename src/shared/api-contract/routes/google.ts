import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  publicErrorResponses,
} from "../openapi"
import {
  GoogleChromeInspectBodySchema,
  GoogleChromeInspectResponseSchema,
  GoogleChromeSecretBodySchema,
  GoogleChromeSecretResponseSchema,
  GoogleCredentialInspectResponseSchema,
  GoogleCredentialSecretBodySchema,
  GoogleCredentialSecretResponseSchema,
  GoogleCredentialsOverviewSchema,
  GoogleCredentialTargetBodySchema,
  GoogleLiveItemBodySchema,
  GoogleLiveItemResponseSchema,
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
  readGoogleChromeSecret: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.googleChromeSecret),
    summary: "按需读取指定 Chrome Profile 的 refresh_token 或 Google Cookie 头",
    request: { body: jsonBody(GoogleChromeSecretBodySchema) },
    responses: {
      200: jsonContent(
        GoogleChromeSecretResponseSchema,
        "解密后的 Chrome 凭据明文与摘要"
      ),
      ...publicErrorResponses,
    },
  }),
  inspectGoogleChromeProfile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.googleChromeInspect),
    summary:
      "使用指定 Chrome Profile 的 Google Cookie 在线查询 ListAccounts 登录态",
    request: { body: jsonBody(GoogleChromeInspectBodySchema) },
    responses: {
      200: jsonContent(
        GoogleChromeInspectResponseSchema,
        "Chrome Profile 在线 Google 账号登录态"
      ),
      ...publicErrorResponses,
    },
  }),
  fetchGoogleLiveItem: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.googleLiveItem),
    summary:
      "按需单独拉取指定账号的某一项在线 Google 数据（登录态 / Gmail / 存储 / 订阅 / 关联应用 / OAuth）",
    request: { body: jsonBody(GoogleLiveItemBodySchema) },
    responses: {
      200: jsonContent(
        GoogleLiveItemResponseSchema,
        "单项在线 Google 数据结果"
      ),
      ...publicErrorResponses,
    },
  }),
} as const
