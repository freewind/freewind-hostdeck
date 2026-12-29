import { createRoute } from "@hono/zod-openapi"
import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { ActionResponseSchema, ApiErrorSchema } from "../schemas/common"
import {
  ArchiveExtrasBodySchema,
  ArchiveExtrasResponseSchema,
  FileSyncActionBodySchema,
  FileSyncPreviewResponseSchema,
  FileSyncRunRecordSchema,
  FileSyncRunsResponseSchema,
  FileSyncSpaceIdParamsSchema,
  FileSyncSpaceSchema,
  FileSyncSpacesResponseSchema,
  UpsertFileSyncSpaceBodySchema,
} from "../schemas/file-sync"

export const fileSyncRoutes = {
  listSpaces: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fileSyncSpaces),
    tags: ["file-sync"],
    summary: "列出重要资料同步空间及运行状态",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: FileSyncSpacesResponseSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  createSpace: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fileSyncSpaces),
    tags: ["file-sync"],
    summary: "新建重要资料同步空间",
    request: {
      body: {
        content: {
          "application/json": { schema: UpsertFileSyncSpaceBodySchema },
        },
      },
    },
    responses: {
      201: {
        description: "已创建",
        content: { "application/json": { schema: FileSyncSpaceSchema } },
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
  updateSpace: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.fileSyncSpace),
    tags: ["file-sync"],
    summary: "更新重要资料同步空间",
    request: {
      params: FileSyncSpaceIdParamsSchema,
      body: {
        content: {
          "application/json": { schema: UpsertFileSyncSpaceBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "已更新",
        content: { "application/json": { schema: FileSyncSpaceSchema } },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "空间不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "同步正在进行中",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  deleteSpace: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.fileSyncSpace),
    tags: ["file-sync"],
    summary: "删除重要资料同步空间（不删除硬盘文件）",
    request: {
      params: FileSyncSpaceIdParamsSchema,
    },
    responses: {
      200: {
        description: "已删除",
        content: { "application/json": { schema: ActionResponseSchema } },
      },
      404: {
        description: "空间不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "同步正在进行中",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  previewSpace: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fileSyncSpacePreview),
    tags: ["file-sync"],
    summary: "预览空间同步差异（只读不写入）",
    request: {
      params: FileSyncSpaceIdParamsSchema,
      body: {
        content: {
          "application/json": { schema: FileSyncActionBodySchema },
        },
        required: false,
      },
    },
    responses: {
      200: {
        description: "预览结果",
        content: {
          "application/json": { schema: FileSyncPreviewResponseSchema },
        },
      },
      404: {
        description: "空间或目标不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  runSpace: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fileSyncSpaceRun),
    tags: ["file-sync"],
    summary: "立即触发空间单向增量同步",
    request: {
      params: FileSyncSpaceIdParamsSchema,
      body: {
        content: {
          "application/json": { schema: FileSyncActionBodySchema },
        },
        required: false,
      },
    },
    responses: {
      202: {
        description: "已接收并开始后台同步",
        content: { "application/json": { schema: FileSyncRunRecordSchema } },
      },
      404: {
        description: "空间或目标不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "空间正在同步中",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  cancelSpaceRun: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fileSyncSpaceCancel),
    tags: ["file-sync"],
    summary: "请求停止空间当前正在执行的同步",
    request: {
      params: FileSyncSpaceIdParamsSchema,
    },
    responses: {
      200: {
        description: "已发送停止信号",
        content: { "application/json": { schema: ActionResponseSchema } },
      },
      404: {
        description: "当前没有运行中的同步",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  listRuns: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fileSyncSpaceRuns),
    tags: ["file-sync"],
    summary: "获取空间同步历史记录",
    request: {
      params: FileSyncSpaceIdParamsSchema,
    },
    responses: {
      200: {
        description: "成功",
        content: { "application/json": { schema: FileSyncRunsResponseSchema } },
      },
      404: {
        description: "空间不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  archiveExtras: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fileSyncArchiveExtras),
    tags: ["file-sync"],
    summary: "将目标目录内多余文件移入回收区（跨主机同步内部调用）",
    request: {
      body: {
        content: {
          "application/json": { schema: ArchiveExtrasBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "已移入回收区",
        content: {
          "application/json": { schema: ArchiveExtrasResponseSchema },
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
