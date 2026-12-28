import { createRoute } from "@hono/zod-openapi"
import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { z } from "zod"
import { ApiErrorSchema } from "../schemas/common"
import {
  GlobalDataSyncExecuteBodySchema,
  GlobalDataSyncExecuteResultSchema,
  GlobalDataSyncResponseSchema,
  GlobalFeaturesResponseSchema,
  GlobalFsIndexResponseSchema,
  GlobalHardwareResponseSchema,
  GlobalMenuLayoutResponseSchema,
  GlobalNetworkResponseSchema,
  GlobalOverviewSchema,
  GlobalPortsResponseSchema,
  GlobalSelfDeployResponseSchema,
  GlobalSelfDeploySyncBodySchema,
  GlobalServicesResponseSchema,
  GlobalSpeedtestBodySchema,
  GlobalSpeedtestResultSchema,
  GlobalStoreResponseSchema,
  GlobalToolsResponseSchema,
  SelfDeployBuildBodySchema,
  SelfDeployJobNullableSchema,
  SelfDeployJobSchema,
  SelfDeployNodeInfoSchema,
  UpdateGlobalMenuLayoutBodySchema,
  UpdateGlobalMenuLayoutResponseSchema,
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
  store: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalStore),
    tags: ["global"],
    summary: "跨主机自建应用商店源站配置、目录与安装版本对比聚合",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalStoreResponseSchema },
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
  selfDeployInfo: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.selfDeployInfo),
    tags: ["global"],
    summary: "获取当前主机的 HostDeck 版本、运行形态与单文件包信息",
    responses: {
      200: {
        description: "成功",
        content: { "application/json": { schema: SelfDeployNodeInfoSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  selfDeployBuild: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.selfDeployBuild),
    tags: ["global"],
    summary: "在源码仓库主机上构建服务端单文件包或 Android APK",
    request: {
      body: {
        required: false,
        content: {
          "application/json": { schema: SelfDeployBuildBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "构建完成，返回最新节点信息",
        content: { "application/json": { schema: SelfDeployNodeInfoSchema } },
      },
      409: {
        description: "当前主机不支持构建或已有构建进行中",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "构建失败",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  selfDeploy: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalSelfDeploy),
    tags: ["global"],
    summary: "跨主机汇总各 HostDeck 节点的版本、单文件状态与可部署能力",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalSelfDeployResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  selfDeploySync: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.globalSelfDeploySync),
    tags: ["global"],
    summary: "选择源主机的 hostdeck.mjs 同步到指定目标主机并可选重启",
    request: {
      body: {
        content: {
          "application/json": { schema: GlobalSelfDeploySyncBodySchema },
        },
      },
    },
    responses: {
      202: {
        description: "已接受同步任务，可通过 jobId 轮询进度",
        content: { "application/json": { schema: SelfDeployJobSchema } },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "源或目标主机不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "已有同步任务进行中或目标主机不支持在线替换",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  selfDeployLatestJob: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalSelfDeployLatestJob),
    tags: ["global"],
    summary: "查询最近一次程序同步任务的状态与各主机进度",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: SelfDeployJobNullableSchema },
        },
      },
    },
  }),
  selfDeployJob: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalSelfDeployJob),
    tags: ["global"],
    summary: "按任务 ID 查询程序同步任务进度",
    request: {
      params: z.object({
        jobId: z.string().min(1),
      }),
    },
    responses: {
      200: {
        description: "成功",
        content: { "application/json": { schema: SelfDeployJobSchema } },
      },
      404: {
        description: "任务不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  dataSync: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalDataSync),
    tags: ["global"],
    summary: "跨主机汇总可同步数据项状态（含密码库密文）",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalDataSyncResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  dataSyncExecute: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.globalDataSyncExecute),
    tags: ["global"],
    summary: "按源主机与 ETag 乐观锁执行跨主机数据同步",
    request: {
      body: {
        content: {
          "application/json": { schema: GlobalDataSyncExecuteBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "已完成各目标主机同步结果汇总",
        content: {
          "application/json": { schema: GlobalDataSyncExecuteResultSchema },
        },
      },
      400: {
        description: "参数或格式错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "主机不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "源主机数据已变化或冲突",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      502: {
        description: "读取源主机失败",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  menuLayoutGet: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalMenuLayout),
    tags: ["global"],
    summary: "获取全局统一菜单分组与顺序（常用 / 不常用）",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalMenuLayoutResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  menuLayoutUpdate: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.globalMenuLayout),
    tags: ["global"],
    summary: "保存全局统一菜单分组与顺序并同步到全部启用主机",
    request: {
      body: {
        content: {
          "application/json": { schema: UpdateGlobalMenuLayoutBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "已保存并完成跨主机同步汇总",
        content: {
          "application/json": { schema: UpdateGlobalMenuLayoutResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
} as const
