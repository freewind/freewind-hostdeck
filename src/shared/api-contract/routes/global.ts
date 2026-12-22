import { createRoute } from "@hono/zod-openapi"
import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { ApiErrorSchema } from "../schemas/common"
import {
  GlobalFeaturesResponseSchema,
  GlobalFsIndexResponseSchema,
  GlobalHardwareResponseSchema,
  GlobalNetworkResponseSchema,
  GlobalOverviewSchema,
  GlobalPortsResponseSchema,
  GlobalServicesResponseSchema,
  GlobalSpeedtestBodySchema,
  GlobalSpeedtestResultSchema,
  GlobalToolsResponseSchema,
} from "../schemas/global"

export const globalRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalOverview),
    tags: ["global"],
    summary: "跨主机全局总览（资源、磁盘、服务与安全告警聚合）",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalOverviewSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  hardware: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalHardware),
    tags: ["global"],
    summary: "跨主机硬件信息对比聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalHardwareResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  ports: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalPorts),
    tags: ["global"],
    summary: "跨主机监听端口暴露矩阵聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalPortsResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  services: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalServices),
    tags: ["global"],
    summary: "跨主机系统服务运行状态矩阵聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalServicesResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  network: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalNetwork),
    tags: ["global"],
    summary: "跨主机网络配置对比聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalNetworkResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  features: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalFeatures),
    tags: ["global"],
    summary: "跨主机功能能力矩阵聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalFeaturesResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  fsIndex: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalFsIndex),
    tags: ["global"],
    summary: "跨主机文件索引状态、exclude 规则与挂载点（mounts）对比聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalFsIndexResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  tools: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalTools),
    tags: ["global"],
    summary: "跨主机常用命令行工具与项目依赖 CLI 安装状态对比聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalToolsResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  speedtest: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.globalSpeedtest),
    tags: ["global"],
    summary: "在任意两台 HostDeck 主机之间执行 HTTP Ping 与上传/下载测速",
    request: {
      body: {
        content: {
          "application/json": { schema: GlobalSpeedtestBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalSpeedtestResultSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "主机不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
} as const
