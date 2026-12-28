import fs from "node:fs"
import { Readable } from "node:stream"
import type { AppHono } from "@server/common/hono"
import { createDomainApp } from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { softwareRepoRoutes } from "@shared/api-contract/routes/software-repo"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import { resolveSoftwareRepoFilePath, scanSoftwareRepo } from "./service"

export const createSoftwareRepoApp = (rootDir?: string) =>
  createDomainApp().openapi(softwareRepoRoutes.getSoftwareRepo, (c) => {
    try {
      return c.json(scanSoftwareRepo(rootDir), 200)
    } catch (error) {
      return c.json({ message: describeError(error) }, 500)
    }
  })

/** 传输例外端点：流式下载软件仓库中的安装包文件（不进入 OpenAPI JSON 契约）。 */
export const registerSoftwareRepoTransferEndpoints = (
  apiApp: AppHono,
  rootDir?: string
): void => {
  apiApp.get(ApiPath.softwareRepoDownload, (c) => {
    try {
      const rel = c.req.query("path") ?? ""
      const { absPath, filename, sizeBytes } = resolveSoftwareRepoFilePath(
        rel,
        rootDir
      )
      const stream = Readable.toWeb(
        fs.createReadStream(absPath)
      ) as ReadableStream<Uint8Array>
      const encodedName = encodeURIComponent(filename)
      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(sizeBytes),
          "content-disposition": `attachment; filename="${encodedName}"; filename*=UTF-8''${encodedName}`,
        },
      })
    } catch (error) {
      const status =
        error instanceof PublicOperationError &&
        (error.status === 400 || error.status === 404)
          ? error.status
          : 500
      return c.json({ message: describeError(error) }, status)
    }
  })
}
