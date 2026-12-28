import { createRoute } from "@hono/zod-openapi"
import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { z } from "zod"
import {
  AccountBatchCheckinBodySchema,
  AccountBatchCheckinResponseSchema,
  AccountBatchImportBodySchema,
  AccountBatchImportResponseSchema,
  AccountsLineStatsResponseSchema,
  AccountsSettingsResponseSchema,
  AccountsSummaryResponseSchema,
  AccountsSyncSnapshotSchema,
  ChromeAssetScanResultSchema,
  ChromeAssetSyncBodySchema,
  ChromeAssetSyncResponseSchema,
  CreateGoogleAssetBodySchema,
  CreatePlatformAssetBodySchema,
  CreateQqAssetBodySchema,
  GoogleAssetAccountSchema,
  GoogleAssetCheckinBodySchema,
  GoogleAssetListResponseSchema,
  GoogleAssetLogSchema,
  GoogleAssetOpenChromeBodySchema,
  GoogleAssetOpenChromeResponseSchema,
  PlatformAssetAccountSchema,
  PlatformAssetCheckinBodySchema,
  PlatformAssetListResponseSchema,
  PlatformAssetLogSchema,
  PutAccountsSyncBodySchema,
  PutAccountsSyncResponseSchema,
  QqAssetAccountSchema,
  QqAssetCheckinBodySchema,
  QqAssetListResponseSchema,
  QqAssetLogSchema,
  TestChromeDirBodySchema,
  TestChromeDirResponseSchema,
  UpdateAccountsSettingsBodySchema,
  UpdateGoogleAssetBodySchema,
  UpdatePlatformAssetBodySchema,
  UpdateQqAssetBodySchema,
} from "../schemas/accounts"
import { ActionResponseSchema, ApiErrorSchema } from "../schemas/common"

const filterQuerySchema = z.object({
  q: z.string().optional(),
  status: z.string().optional(),
  health: z.string().optional(),
  service: z.string().optional(),
})

const logsQuerySchema = z.object({
  accountId: z.string().optional(),
  limit: z.string().optional(),
})

const idParamSchema = z.object({ id: z.string().min(1) })
const platformParamSchema = z.object({ platform: z.string().min(1) })
const platformIdParamSchema = z.object({
  platform: z.string().min(1),
  id: z.string().min(1),
})

export const accountsRoutes = {
  summary: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsSummary),
    tags: ["accounts"],
    summary: "获取全部平台账号资产数量与待保活汇总",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountsSummaryResponseSchema },
        },
      },
    },
  }),
  lineStats: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsLineStats),
    tags: ["accounts"],
    summary: "获取全部账号的线路 / 浏览器 Profile / 注册 IP 绑定记录",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountsLineStatsResponseSchema },
        },
      },
    },
  }),
  settingsGet: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsSettings),
    tags: ["accounts"],
    summary: "获取账号管理配置与本机 Chrome 探测状态",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountsSettingsResponseSchema },
        },
      },
    },
  }),
  settingsUpdate: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.accountsSettings),
    tags: ["accounts"],
    summary: "更新账号管理配置",
    request: {
      body: {
        content: {
          "application/json": { schema: UpdateAccountsSettingsBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountsSettingsResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  testChrome: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsSettingsTestChrome),
    tags: ["accounts"],
    summary: "测试指定 Chrome User Data 目录是否可读",
    request: {
      body: {
        content: { "application/json": { schema: TestChromeDirBodySchema } },
      },
    },
    responses: {
      200: {
        description: "检测结果",
        content: {
          "application/json": { schema: TestChromeDirResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  // Google 资产
  googleList: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsGoogle),
    tags: ["accounts"],
    summary: "列出 Google 账号资产",
    request: { query: filterQuerySchema },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GoogleAssetListResponseSchema },
        },
      },
    },
  }),
  googleCreate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsGoogle),
    tags: ["accounts"],
    summary: "新增 Google 账号资产",
    request: {
      body: {
        content: {
          "application/json": { schema: CreateGoogleAssetBodySchema },
        },
      },
    },
    responses: {
      201: {
        description: "已创建",
        content: {
          "application/json": {
            schema: z.object({ account: GoogleAssetAccountSchema }),
          },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "邮箱已存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleUpdate: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.accountsGoogleItem),
    tags: ["accounts"],
    summary: "更新 Google 账号资产",
    request: {
      params: idParamSchema,
      body: {
        content: {
          "application/json": { schema: UpdateGoogleAssetBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ account: GoogleAssetAccountSchema }),
          },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "邮箱冲突",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleDelete: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.accountsGoogleItem),
    tags: ["accounts"],
    summary: "删除 Google 账号资产",
    request: { params: idParamSchema },
    responses: {
      200: {
        description: "已删除",
        content: { "application/json": { schema: ActionResponseSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleImport: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsGoogleImport),
    tags: ["accounts"],
    summary: "批量导入 Google 账号资产",
    request: {
      body: {
        content: {
          "application/json": { schema: AccountBatchImportBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "导入完成",
        content: {
          "application/json": { schema: AccountBatchImportResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleCheckin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsGoogleKeepalive),
    tags: ["accounts"],
    summary: "Google 账号保活打卡",
    request: {
      params: idParamSchema,
      body: {
        content: {
          "application/json": { schema: GoogleAssetCheckinBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ account: GoogleAssetAccountSchema }),
          },
        },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleBatchCheckin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsGoogleBatchKeepalive),
    tags: ["accounts"],
    summary: "Google 账号批量保活打卡",
    request: {
      body: {
        content: {
          "application/json": { schema: AccountBatchCheckinBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountBatchCheckinResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleOpenChrome: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsGoogleOpenChrome),
    tags: ["accounts"],
    summary: "唤起本机 Chrome 对应 Profile 打开 Google 页面",
    request: {
      params: idParamSchema,
      body: {
        content: {
          "application/json": { schema: GoogleAssetOpenChromeBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "已唤起",
        content: {
          "application/json": { schema: GoogleAssetOpenChromeResponseSchema },
        },
      },
      400: {
        description: "无法唤起",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  googleLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsGoogleLogs),
    tags: ["accounts"],
    summary: "查询 Google 保活流水",
    request: { query: logsQuerySchema },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ logs: z.array(GoogleAssetLogSchema) }),
          },
        },
      },
    },
  }),
  googleChromeScan: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsGoogleChromeScan),
    tags: ["accounts"],
    summary: "只读扫描本机 Chrome 已登录的 Google 账号元数据",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: ChromeAssetScanResultSchema },
        },
      },
    },
  }),
  googleChromeSync: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsGoogleChromeSync),
    tags: ["accounts"],
    summary: "将本机 Chrome 发现的 Google 账号同步进资产库",
    request: {
      body: {
        content: { "application/json": { schema: ChromeAssetSyncBodySchema } },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: ChromeAssetSyncResponseSchema },
        },
      },
      400: {
        description: "不可读",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  // QQ 资产
  qqList: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsQq),
    tags: ["accounts"],
    summary: "列出 QQ 账号资产",
    request: { query: filterQuerySchema },
    responses: {
      200: {
        description: "成功",
        content: { "application/json": { schema: QqAssetListResponseSchema } },
      },
    },
  }),
  qqCreate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsQq),
    tags: ["accounts"],
    summary: "新增或登记 QQ 账号资产",
    request: {
      body: {
        content: { "application/json": { schema: CreateQqAssetBodySchema } },
      },
    },
    responses: {
      201: {
        description: "已创建",
        content: {
          "application/json": {
            schema: z.object({ account: QqAssetAccountSchema }),
          },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "QQ 号已存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  qqUpdate: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.accountsQqItem),
    tags: ["accounts"],
    summary: "更新 QQ 账号资产",
    request: {
      params: idParamSchema,
      body: {
        content: { "application/json": { schema: UpdateQqAssetBodySchema } },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ account: QqAssetAccountSchema }),
          },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "QQ 号冲突",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  qqDelete: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.accountsQqItem),
    tags: ["accounts"],
    summary: "删除 QQ 账号资产",
    request: { params: idParamSchema },
    responses: {
      200: {
        description: "已删除",
        content: { "application/json": { schema: ActionResponseSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  qqImport: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsQqImport),
    tags: ["accounts"],
    summary: "批量导入 QQ 账号资产",
    request: {
      body: {
        content: {
          "application/json": { schema: AccountBatchImportBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "导入完成",
        content: {
          "application/json": { schema: AccountBatchImportResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  qqCheckin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsQqKeepalive),
    tags: ["accounts"],
    summary: "QQ 账号保活打卡",
    request: {
      params: idParamSchema,
      body: {
        content: { "application/json": { schema: QqAssetCheckinBodySchema } },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ account: QqAssetAccountSchema }),
          },
        },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  qqBatchCheckin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsQqBatchKeepalive),
    tags: ["accounts"],
    summary: "QQ 账号批量保活打卡",
    request: {
      body: {
        content: {
          "application/json": { schema: AccountBatchCheckinBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountBatchCheckinResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  qqLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsQqLogs),
    tags: ["accounts"],
    summary: "查询 QQ 保活流水",
    request: { query: logsQuerySchema },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ logs: z.array(QqAssetLogSchema) }),
          },
        },
      },
    },
  }),
  // 社交与开发平台
  platformList: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsPlatform),
    tags: ["accounts"],
    summary: "列出指定平台账号资产",
    request: { params: platformParamSchema, query: filterQuerySchema },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: PlatformAssetListResponseSchema },
        },
      },
      404: {
        description: "平台不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformCreate: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsPlatform),
    tags: ["accounts"],
    summary: "新增或登记指定平台账号资产",
    request: {
      params: platformParamSchema,
      body: {
        content: {
          "application/json": { schema: CreatePlatformAssetBodySchema },
        },
      },
    },
    responses: {
      201: {
        description: "已创建",
        content: {
          "application/json": {
            schema: z.object({ account: PlatformAssetAccountSchema }),
          },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "平台不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "账号已存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformUpdate: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.accountsPlatformItem),
    tags: ["accounts"],
    summary: "更新指定平台账号资产",
    request: {
      params: platformIdParamSchema,
      body: {
        content: {
          "application/json": { schema: UpdatePlatformAssetBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ account: PlatformAssetAccountSchema }),
          },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "账号冲突",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformDelete: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.accountsPlatformItem),
    tags: ["accounts"],
    summary: "删除指定平台账号资产",
    request: { params: platformIdParamSchema },
    responses: {
      200: {
        description: "已删除",
        content: { "application/json": { schema: ActionResponseSchema } },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformImport: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsPlatformImport),
    tags: ["accounts"],
    summary: "批量导入指定平台账号资产",
    request: {
      params: platformParamSchema,
      body: {
        content: {
          "application/json": { schema: AccountBatchImportBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "导入完成",
        content: {
          "application/json": { schema: AccountBatchImportResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "平台不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformCheckin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsPlatformKeepalive),
    tags: ["accounts"],
    summary: "指定平台账号保活打卡",
    request: {
      params: platformIdParamSchema,
      body: {
        content: {
          "application/json": { schema: PlatformAssetCheckinBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ account: PlatformAssetAccountSchema }),
          },
        },
      },
      404: {
        description: "不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformBatchCheckin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.accountsPlatformBatchKeepalive),
    tags: ["accounts"],
    summary: "指定平台账号批量保活打卡",
    request: {
      params: platformParamSchema,
      body: {
        content: {
          "application/json": { schema: AccountBatchCheckinBodySchema },
        },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: AccountBatchCheckinResponseSchema },
        },
      },
      400: {
        description: "参数错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      404: {
        description: "平台不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  platformLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsPlatformLogs),
    tags: ["accounts"],
    summary: "查询指定平台保活流水",
    request: { params: platformParamSchema, query: logsQuerySchema },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": {
            schema: z.object({ logs: z.array(PlatformAssetLogSchema) }),
          },
        },
      },
      404: {
        description: "平台不存在",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
  // 跨主机同步
  syncGet: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.accountsSync),
    tags: ["accounts"],
    summary: "导出本机账号资产跨主机同步快照（含 SHA-256 摘要）",
    responses: {
      200: {
        description: "成功",
        content: { "application/json": { schema: AccountsSyncSnapshotSchema } },
      },
    },
  }),
  syncPut: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.accountsSync),
    tags: ["accounts"],
    summary:
      "按期望摘要乐观锁写入账号资产同步快照（事务替换，保留本机 Chrome 目录）",
    request: {
      body: {
        content: { "application/json": { schema: PutAccountsSyncBodySchema } },
      },
    },
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: PutAccountsSyncResponseSchema },
        },
      },
      400: {
        description: "快照格式或摘要非法",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
      409: {
        description: "摘要冲突，已拒绝覆盖",
        content: {
          "application/json": {
            schema: ApiErrorSchema.extend({ digest: z.string().nullable() }),
          },
        },
      },
    },
  }),
} as const
