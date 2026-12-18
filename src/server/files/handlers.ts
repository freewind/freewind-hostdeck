import path from "node:path"
import { restoreFromTrash } from "@server/common/file-actions"
import {
  type AppEnv,
  type AppHono,
  createDomainApp,
  respondCommonError,
  respondPublicError,
  respondTaskOutcome,
  streamToWebResponse,
  webBodyToReadable,
} from "@server/common/hono"
import { logduck } from "@server/common/logduck/client"
import { publicSystemError } from "@server/common/public-error"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  type FileBatchResult,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { filesRoutes } from "@shared/api-contract/routes/files"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import { FileBatchResultSchema } from "@shared/api-contract/schemas/files"
import { ApiPath } from "@shared/api-path"
import type { Context } from "hono"
import { z } from "zod"
import { searchFiles } from "./search"
import {
  buildTransferManifest,
  cleanupTransferSources,
  ensureTransferDirectories,
  listDirectory,
  openDownload,
  openPreviewStream,
  readFileContent,
  receiveTransferFile,
  receiveUpload,
  resolvePreviewFile,
} from "./service"
import {
  FILE_COPY_KIND,
  FILE_CREATE_KIND,
  FILE_CROSS_HOST_TRANSFER_KIND,
  FILE_DELETE_KIND,
  FILE_MOVE_KIND,
  FILE_RENAME_KIND,
  FILE_WRITE_KIND,
  fileDirectoryTarget,
  fileMutationLockTarget,
  fileTaskTarget,
} from "./task"

const dirnameOf = (target: string): string => path.dirname(target)

const pathsOfPayload = (payload: unknown): string[] => {
  const parsed = z
    .object({
      paths: z.array(z.string()).optional(),
      destPath: z.string().optional(),
    })
    .safeParse(payload)
  if (!parsed.success) return ["unknown"]
  return [...(parsed.data.paths ?? []), parsed.data.destPath ?? ""].filter(
    Boolean
  )
}

const submitFileTask = async (
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: {
    kind: string
    payload: unknown
    requestId: string
  }
) => {
  try {
    const outcome = await runtime.runner.submit<FileBatchResult>({
      kind: options.kind,
      target: fileTaskTarget(pathsOfPayload(options.payload)),
      lockTarget: fileMutationLockTarget(),
      payload: options.payload,
      requestId: options.requestId,
      toCompletedResponse: (result) => {
        const parsed = FileBatchResultSchema.safeParse(result.result)
        if (!parsed.success) {
          throw new Error("文件操作结果不符合契约，无法作为完成结果返回")
        }
        return { status: 200, body: parsed.data }
      },
    })
    return respondTaskOutcome(c, outcome, 200)
  } catch (error) {
    return respondPublicError(c, error)
  }
}

const submitEntryTask = async (
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: {
    kind: string
    payload: unknown
    target: string
    requestId: string
  }
) => {
  try {
    const outcome = await runtime.runner.submit<ActionResponse>({
      kind: options.kind,
      target: options.target,
      lockTarget: fileMutationLockTarget(),
      payload: options.payload,
      requestId: options.requestId,
      toCompletedResponse: (result) => {
        const parsed = ActionResponseSchema.safeParse(result.result)
        if (!parsed.success) {
          throw new Error("操作结果不符合契约，无法作为完成结果返回")
        }
        return { status: 200, body: parsed.data }
      },
    })
    return respondTaskOutcome(c, outcome, 200)
  } catch (error) {
    return respondPublicError(c, error)
  }
}

export const createFilesApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(filesRoutes.listDirectory, async (c) => {
      const query = c.req.valid("query")
      try {
        const result = await logduck.span(
          "files.list",
          300,
          async (ctx) => {
            ctx.count("fs_reads", 1)
            return listDirectory(query.path)
          },
          { tag: "perf" }
        )
        return c.json(result, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(filesRoutes.createDirectory, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitEntryTask(c, runtime, {
        kind: FILE_CREATE_KIND,
        payload: { kind: "dir", parentPath: body.parentPath, name: body.name },
        target: fileDirectoryTarget(body.parentPath),
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.createFile, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitEntryTask(c, runtime, {
        kind: FILE_CREATE_KIND,
        payload: { kind: "file", parentPath: body.parentPath, name: body.name },
        target: fileDirectoryTarget(body.parentPath),
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.renameEntry, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitEntryTask(c, runtime, {
        kind: FILE_RENAME_KIND,
        payload: { path: body.path, name: body.name },
        target: fileDirectoryTarget(dirnameOf(body.path)),
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.deleteEntries, (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      return submitFileTask(c, runtime, {
        kind: FILE_DELETE_KIND,
        payload: { paths: query.paths, permanent: query.permanent },
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.copyEntries, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitFileTask(c, runtime, {
        kind: FILE_COPY_KIND,
        payload: {
          paths: body.paths,
          destPath: body.destPath,
          conflictPolicy: body.conflictPolicy,
        },
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.moveEntries, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitFileTask(c, runtime, {
        kind: FILE_MOVE_KIND,
        payload: {
          paths: body.paths,
          destPath: body.destPath,
          conflictPolicy: body.conflictPolicy,
        },
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.restoreEntries, async (c) => {
      const body = c.req.valid("json")
      const completed: string[] = []
      const failed: { path: string; message: string }[] = []
      for (const entry of body.entries) {
        try {
          await restoreFromTrash(entry.trashPath, entry.sourcePath)
          completed.push(entry.sourcePath)
        } catch (error) {
          failed.push({
            path: entry.sourcePath,
            message: error instanceof Error ? error.message : "恢复失败",
          })
        }
      }
      return c.json(
        {
          completed,
          failed,
          skipped: [],
          bytes: null,
        },
        200
      )
    })
    .openapi(filesRoutes.crossHostTransfer, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitFileTask(c, runtime, {
        kind: FILE_CROSS_HOST_TRANSFER_KIND,
        payload: body,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.transferManifest, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await buildTransferManifest(body.paths), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(filesRoutes.readFileContent, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readFileContent(query.path), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(filesRoutes.searchFiles, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await searchFiles(query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(filesRoutes.writeFileContent, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitEntryTask(c, runtime, {
        kind: FILE_WRITE_KIND,
        payload: { path: body.path, content: body.content },
        target: fileDirectoryTarget(dirnameOf(body.path)),
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(filesRoutes.downloadFile, async (c) => {
      const query = c.req.valid("query")
      try {
        const { stream, size, name } = await openDownload(query.path)
        return streamToWebResponse(stream, 200, {
          "content-type": "application/octet-stream",
          "content-length": String(size),
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        })
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(filesRoutes.previewFile, async (c) => {
      const query = c.req.valid("query")
      try {
        const info = await resolvePreviewFile(query.path)
        const headers = new Headers({
          "Accept-Ranges": "bytes",
          "Content-Type": info.mime,
          "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(info.name)}`,
          "Cache-Control": "private, max-age=60",
          "X-Content-Type-Options": "nosniff",
        })
        if (info.mime === "image/svg+xml") {
          headers.set("Content-Security-Policy", "sandbox")
        }
        const rangeHeader = c.req.header("range")
        if (rangeHeader?.startsWith("bytes=") && info.size > 0) {
          const [startRaw, endRaw] = rangeHeader
            .slice("bytes=".length)
            .split("-")
          const start = startRaw ? Number(startRaw) : 0
          const end = endRaw
            ? Math.min(info.size - 1, Number(endRaw))
            : info.size - 1
          if (
            !Number.isInteger(start) ||
            !Number.isInteger(end) ||
            start < 0 ||
            end >= info.size ||
            start > end
          ) {
            headers.set("Content-Range", `bytes */${info.size}`)
            return new Response(null, { status: 416, headers })
          }
          headers.set("Content-Range", `bytes ${start}-${end}/${info.size}`)
          headers.set("Content-Length", String(end - start + 1))
          return streamToWebResponse(
            openPreviewStream(info.resolvedPath, { start, end }),
            206,
            headers
          )
        }
        headers.set("Content-Length", String(info.size))
        return streamToWebResponse(
          openPreviewStream(info.resolvedPath),
          200,
          headers
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })

/**
 * 上传有意不进 OpenAPI JSON 契约：这里用裸 octet-stream，元数据走 query，
 * 便于流式写入与前端进度统计。
 */
export const registerUploadEndpoint = (app: AppHono): void => {
  app.post(ApiPath.filesUploads, async (c) => {
    const targetPath = c.req.query("targetPath") ?? ""
    const relativePath = c.req.query("relativePath") ?? ""
    if (!targetPath) {
      return c.json({ message: "缺少 targetPath 参数" }, 400)
    }
    const source = webBodyToReadable(c, 10 * 60 * 1000)
    try {
      const file = await receiveUpload(targetPath, relativePath, source)
      return c.json({ message: "文件已上传", file }, 200)
    } catch (error) {
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })

  // 跨主机流式文件接收端点：无 512MB 限制，支持 overwrite 与 mtime 保留。
  app.post(ApiPath.filesTransferReceive, async (c) => {
    const targetPath = c.req.query("targetPath") ?? ""
    const relativePath = c.req.query("relativePath") ?? ""
    if (!targetPath || !relativePath) {
      return c.json({ message: "缺少 targetPath 或 relativePath 参数" }, 400)
    }
    const overwrite = c.req.query("overwrite") === "1"
    const mtimeRaw = Number(c.req.query("mtime") ?? 0)
    const mtime =
      Number.isFinite(mtimeRaw) && mtimeRaw > 0 ? mtimeRaw : undefined
    const source = webBodyToReadable(c, 30 * 60 * 1000)
    try {
      const file = await receiveTransferFile(targetPath, relativePath, source, {
        overwrite,
        mtime,
      })
      return c.json({ message: "文件已接收", file }, 200)
    } catch (error) {
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })

  // 跨主机传输专用批量幂等建目录端点（零子进程、零任务锁冲突）
  app.post(ApiPath.filesTransferMkdir, async (c) => {
    try {
      const body = (await c.req.json()) as {
        targetPath?: unknown
        dirs?: unknown
      }
      if (typeof body.targetPath !== "string" || !body.targetPath) {
        return c.json({ message: "缺少 targetPath 参数" }, 400)
      }
      const dirs = Array.isArray(body.dirs)
        ? body.dirs.filter((d): d is string => typeof d === "string")
        : []
      await ensureTransferDirectories(body.targetPath, dirs)
      return c.json({ message: "目录已就绪" }, 200)
    } catch (error) {
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })

  // 跨主机移动专用源端尽早清理端点（零子进程、零任务锁冲突）
  app.post(ApiPath.filesTransferCleanup, async (c) => {
    try {
      const body = (await c.req.json()) as { paths?: unknown }
      const paths = Array.isArray(body.paths)
        ? body.paths.filter((p): p is string => typeof p === "string")
        : []
      await cleanupTransferSources(paths)
      return c.json({ message: "源端已清理" }, 200)
    } catch (error) {
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })
}
