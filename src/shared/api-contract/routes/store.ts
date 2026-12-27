import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  z,
} from "../openapi"
import {
  StoreActionResponseSchema,
  StoreAppSchema,
  StoreCatalogResponseSchema,
  StoreConfigSchema,
  StoreInstallBodySchema,
  StoreInstallResponseSchema,
  StoreLocalStatusResponseSchema,
  StoreStorageStatusSchema,
  UpdateStoreConfigBodySchema,
  UpsertStoreAppBodySchema,
} from "../schemas/store"

const errors = errorResponses(400, 404, 409, 500)

const AppIdParams = z.object({ appId: z.string().min(1) })
const ReleaseParams = z.object({
  appId: z.string().min(1),
  releaseId: z.string().min(1),
})

export const storeRoutes = {
  configGet: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.storeConfig),
    summary: "获取本机应用商店配置与存储状态",
    responses: {
      200: jsonContent(
        z.object({
          config: StoreConfigSchema,
          storageStatus: StoreStorageStatusSchema.nullable(),
        }),
        "商店配置"
      ),
      ...errors,
    },
  }),
  configUpdate: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.storeConfig),
    summary: "更新本机应用商店配置",
    request: { body: jsonBody(UpdateStoreConfigBodySchema) },
    responses: {
      200: jsonContent(
        z.object({
          config: StoreConfigSchema,
          storageStatus: StoreStorageStatusSchema.nullable(),
        }),
        "更新后的商店配置"
      ),
      ...errors,
    },
  }),
  catalog: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.storeCatalog),
    summary: "获取应用商店目录与全部版本",
    responses: {
      200: jsonContent(StoreCatalogResponseSchema, "应用商店目录"),
      ...errors,
    },
  }),
  appUpsert: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.storeApp),
    summary: "创建或更新应用条目元数据",
    request: {
      params: AppIdParams,
      body: jsonBody(UpsertStoreAppBodySchema),
    },
    responses: {
      200: jsonContent(StoreAppSchema, "应用条目"),
      ...errors,
    },
  }),
  appDelete: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.storeApp),
    summary: "删除应用条目及其全部制品",
    request: { params: AppIdParams },
    responses: {
      200: jsonContent(StoreActionResponseSchema, "删除结果"),
      ...errors,
    },
  }),
  releaseDelete: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.storeAppRelease),
    summary: "删除单个发布版本及制品文件",
    request: { params: ReleaseParams },
    responses: {
      200: jsonContent(StoreActionResponseSchema, "删除结果"),
      ...errors,
    },
  }),
  localStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.storeLocalStatus),
    summary: "对比本机已安装版本与商店最新版本",
    responses: {
      200: jsonContent(StoreLocalStatusResponseSchema, "本机版本对比"),
      ...errors,
    },
  }),
  localInstall: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.storeLocalInstall),
    summary: "在本机下载并安装指定版本制品",
    request: { body: jsonBody(StoreInstallBodySchema) },
    responses: {
      200: jsonContent(StoreInstallResponseSchema, "安装结果"),
      ...errors,
    },
  }),
} as const
