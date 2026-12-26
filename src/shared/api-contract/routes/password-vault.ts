import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonContent } from "../openapi"
import { PasswordVaultMetaSchema } from "../schemas/password-vault"

export const passwordVaultRoutes = {
  passwordVaultMeta: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.passwordVaultMeta),
    summary: "查询 freewind-password-vault.enc 密文文件元信息",
    responses: {
      200: jsonContent(PasswordVaultMetaSchema, "密文文件元信息"),
      ...errorResponses(500),
    },
  }),
} as const
