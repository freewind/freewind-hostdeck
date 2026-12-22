import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  booleanQuery,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  z,
} from "../openapi"
import {
  InstallToolBodySchema,
  InstallToolResultSchema,
  ToolsOverviewSchema,
} from "../schemas/tools"

const overviewErrors = errorResponses(500)
const installErrors = errorResponses(400, 404, 409, 500)

export const toolsRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.toolsOverview),
    tags: ["tools"],
    summary: "获取常用命令行工具与项目依赖 CLI 的安装状态与版本",
    request: {
      query: z.object({
        refresh: booleanQuery(false).optional(),
      }),
    },
    responses: {
      200: jsonContent(ToolsOverviewSchema, "工具列表与汇总"),
      ...overviewErrors,
    },
  }),
  install: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.toolsInstall),
    tags: ["tools"],
    summary: "通过当前主机包管理器安装指定命令行工具",
    request: {
      body: jsonBody(InstallToolBodySchema),
    },
    responses: {
      200: jsonContent(InstallToolResultSchema, "安装结果"),
      ...installErrors,
    },
  }),
} as const
