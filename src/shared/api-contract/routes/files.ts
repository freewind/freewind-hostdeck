import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  z,
} from "../openapi"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  CreateEntryBodySchema,
  CrossHostTransferBodySchema,
  DirectoryResponseSchema,
  FileBatchResultSchema,
  FileContentResponseSchema,
  FileSearchQuerySchema,
  FileSearchResponseSchema,
  PathQuerySchema,
  PathsQuerySchema,
  RenameEntryBodySchema,
  RestoreEntriesBodySchema,
  SaveFileContentBodySchema,
  TransferEntriesBodySchema,
  TransferManifestBodySchema,
  TransferManifestResponseSchema,
} from "../schemas/files"

const conflictError = errorResponses(409)

export const filesRoutes = {
  listDirectory: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.filesDirectory),
    summary: "获取目录列表",
    request: { query: PathQuerySchema },
    responses: {
      200: jsonContent(DirectoryResponseSchema, "目录列表"),
      ...commonErrorResponses,
    },
  }),
  createDirectory: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesDirectories),
    summary: "创建目录",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CreateEntryBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "目录已创建"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  createFile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesEntries),
    summary: "创建文件",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CreateEntryBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "文件已创建"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  renameEntry: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.filesEntryName),
    summary: "重命名文件或目录",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(RenameEntryBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已重命名"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  deleteEntries: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.filesEntries),
    summary: "批量删除文件或目录",
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: PathsQuerySchema,
    },
    responses: {
      200: jsonContent(FileBatchResultSchema, "批量删除结果"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  copyEntries: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesEntriesCopy),
    summary: "批量复制文件或目录",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(TransferEntriesBodySchema),
    },
    responses: {
      200: jsonContent(FileBatchResultSchema, "批量复制结果"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  moveEntries: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesEntriesMove),
    summary: "批量移动文件或目录",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(TransferEntriesBodySchema),
    },
    responses: {
      200: jsonContent(FileBatchResultSchema, "批量移动结果"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  restoreEntries: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesEntriesRestore),
    summary: "批量恢复文件或目录",
    request: {
      body: jsonBody(RestoreEntriesBodySchema),
    },
    responses: {
      200: jsonContent(FileBatchResultSchema, "批量恢复结果"),
      ...commonErrorResponses,
    },
  }),
  crossHostTransfer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesCrossHostTransfer),
    summary: "跨主机文件传输",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CrossHostTransferBodySchema),
    },
    responses: {
      200: jsonContent(FileBatchResultSchema, "跨主机文件传输结果"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  transferManifest: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.filesTransferManifest),
    summary: "获取跨主机传输文件清单",
    request: {
      body: jsonBody(TransferManifestBodySchema),
    },
    responses: {
      200: jsonContent(TransferManifestResponseSchema, "跨主机传输文件清单"),
      ...commonErrorResponses,
    },
  }),
  readFileContent: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.filesContent),
    summary: "读取文件内容",
    request: { query: PathQuerySchema },
    responses: {
      200: jsonContent(FileContentResponseSchema, "文件内容"),
      ...commonErrorResponses,
    },
  }),
  // 只读搜索：限深、限条数、带超时；不建索引，不改磁盘。
  searchFiles: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.filesSearch),
    summary: "搜索文件",
    request: { query: FileSearchQuerySchema },
    responses: {
      200: jsonContent(FileSearchResponseSchema, "搜索结果"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  writeFileContent: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.filesContent),
    summary: "保存文件内容",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(SaveFileContentBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "文件已保存"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  downloadFile: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.filesDownload),
    summary: "下载文件",
    request: { query: PathQuerySchema },
    responses: {
      200: {
        description: "文件流式下载",
        content: {
          "application/octet-stream": {
            schema: z.any(),
          },
        },
      },
      ...commonErrorResponses,
    },
  }),
  previewFile: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.filesPreview),
    summary: "预览文件",
    request: { query: PathQuerySchema },
    responses: {
      200: {
        description: "文件内联预览流（支持 Range 字节段）",
        content: {
          "application/octet-stream": {
            schema: z.any(),
          },
        },
      },
      206: {
        description: "文件内联预览部分内容",
        content: {
          "application/octet-stream": {
            schema: z.any(),
          },
        },
      },
      ...commonErrorResponses,
    },
  }),
} as const
