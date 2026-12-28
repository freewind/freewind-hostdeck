import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonContent } from "../openapi"
import { SoftwareRepoOverviewSchema } from "../schemas/software-repo"

export const softwareRepoRoutes = {
  getSoftwareRepo: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.softwareRepo),
    tags: ["software-repo"],
    summary: "按平台列出软件仓库中的安装包文件与统计信息",
    responses: {
      200: jsonContent(SoftwareRepoOverviewSchema, "成功"),
      ...errorResponses(500),
    },
  }),
} as const
