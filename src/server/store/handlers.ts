import fs from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import type { AppHono } from "@server/common/hono"
import { createDomainApp } from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { storeRoutes } from "@shared/api-contract/routes/store"
import {
  StoreAppKindSchema,
  StoreArchSchema,
  StorePlatformSchema,
} from "@shared/api-contract/schemas/store"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import {
  collectLocalStoreStatus,
  fetchStoreCatalogData,
  installStoreReleaseLocally,
} from "./installer"
import {
  assertStorageWritable,
  buildArtifactRelativePath,
  inspectStorageStatus,
  resolveArtifactAbsPath,
  writeArtifactStreamAtomically,
} from "./storage"
import { getStoreRepository, type StoreRepository } from "./store"

const errorStatusOf = (error: unknown): 400 | 404 | 409 | 500 => {
  if (error instanceof PublicOperationError) {
    if (error.status === 400 || error.status === 404 || error.status === 409) {
      return error.status
    }
  }
  return 500
}

export const createStoreApp = (repo: StoreRepository = getStoreRepository()) =>
  createDomainApp()
    .openapi(storeRoutes.configGet, (c) => {
      const config = repo.getConfig()
      return c.json(
        {
          config,
          storageStatus: config.isSource
            ? inspectStorageStatus(config.storageDir)
            : null,
        },
        200
      )
    })
    .openapi(storeRoutes.configUpdate, (c) => {
      try {
        const config = repo.updateConfig(c.req.valid("json"))
        return c.json(
          {
            config,
            storageStatus: config.isSource
              ? inspectStorageStatus(config.storageDir)
              : null,
          },
          200
        )
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })
    .openapi(storeRoutes.catalog, async (c) => {
      try {
        return c.json(await fetchStoreCatalogData(repo), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })
    .openapi(storeRoutes.appUpsert, (c) => {
      try {
        if (!repo.getConfig().isSource) {
          return c.json(
            { message: "当前主机不是应用商店源站，请在源站主机上维护目录" },
            409
          )
        }
        const { appId } = c.req.valid("param")
        const body = c.req.valid("json")
        if (body.id !== appId) {
          return c.json({ message: "路径 appId 与正文 id 不一致" }, 400)
        }
        return c.json(repo.upsertApp(body), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })
    .openapi(storeRoutes.appDelete, async (c) => {
      try {
        if (!repo.getConfig().isSource) {
          return c.json({ message: "当前主机不是应用商店源站" }, 409)
        }
        const { appId } = c.req.valid("param")
        const removed = await repo.deleteApp(appId)
        if (!removed) return c.json({ message: "应用不存在" }, 404)
        return c.json({ message: `已删除应用 ${appId}` }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })
    .openapi(storeRoutes.releaseDelete, async (c) => {
      try {
        if (!repo.getConfig().isSource) {
          return c.json({ message: "当前主机不是应用商店源站" }, 409)
        }
        const { appId, releaseId } = c.req.valid("param")
        const removed = await repo.deleteRelease(appId, releaseId)
        if (!removed) return c.json({ message: "版本不存在" }, 404)
        return c.json({ message: "已删除该版本及其制品" }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })
    .openapi(storeRoutes.localStatus, async (c) => {
      try {
        return c.json(await collectLocalStoreStatus(repo), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })
    .openapi(storeRoutes.localInstall, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          await installStoreReleaseLocally({
            repo,
            appId: body.appId,
            releaseId: body.releaseId,
            relaunch: body.relaunch,
          }),
          200
        )
      } catch (error) {
        return c.json({ message: describeError(error) }, errorStatusOf(error))
      }
    })

/**
 * 传输例外端点：流式上传制品文件与流式下载制品文件（不进入 OpenAPI JSON 契约）。
 */
export const registerStoreTransferEndpoints = (
  apiApp: AppHono,
  repo: StoreRepository = getStoreRepository()
): void => {
  apiApp.post(ApiPath.storeUploadArtifact, async (c) => {
    try {
      const config = repo.getConfig()
      if (!config.isSource) {
        return c.json(
          { message: "当前主机未开启商店源站模式，无法接收制品上传" },
          409
        )
      }
      assertStorageWritable(config.storageDir)

      const appId = c.req.param("appId")?.trim() ?? ""
      if (!/^[a-z0-9][a-z0-9._-]*$/.test(appId)) {
        return c.json({ message: "非法的应用 ID" }, 400)
      }

      const platformRaw = c.req.query("platform") ?? ""
      const archRaw = c.req.query("arch") ?? "any"
      const version = (c.req.query("version") ?? "").trim()
      const buildRaw = c.req.query("buildCode") ?? "0"
      const filename = path.basename((c.req.query("filename") ?? "").trim())
      const notes = (c.req.query("notes") ?? "").trim()
      const expectedSha256 = (c.req.query("sha256") ?? "").trim()

      const platform = StorePlatformSchema.safeParse(platformRaw)
      const arch = StoreArchSchema.safeParse(archRaw)
      const buildCode = Number.parseInt(buildRaw, 10)
      if (!platform.success || !arch.success || !version || !filename) {
        return c.json(
          { message: "缺少必要参数：platform、arch、version、filename" },
          400
        )
      }
      if (!Number.isSafeInteger(buildCode) || buildCode < 0) {
        return c.json({ message: "buildCode 必须为非负整数" }, 400)
      }

      // 若应用条目不存在，允许发布脚本通过 query 一并登记基础元数据
      if (!repo.getApp(appId)) {
        const kindParsed = StoreAppKindSchema.safeParse(
          c.req.query("kind") ?? ""
        )
        const name = (c.req.query("name") ?? appId).trim()
        if (!kindParsed.success) {
          return c.json(
            { message: "应用尚不存在，请先创建条目或在上传时提供 kind 参数" },
            400
          )
        }
        repo.upsertApp({
          id: appId,
          name,
          kind: kindParsed.data,
          description: (c.req.query("description") ?? "").trim(),
          bundleId: c.req.query("bundleId")?.trim() || null,
          packageName: c.req.query("packageName")?.trim() || null,
          cliName: c.req.query("cliName")?.trim() || null,
          webUrl: c.req.query("webUrl")?.trim() || null,
          appName: c.req.query("appName")?.trim() || null,
        })
      }

      const body = c.req.raw.body
      if (!body) {
        return c.json({ message: "请求体为空" }, 400)
      }

      const relativePath = buildArtifactRelativePath({
        appId,
        platform: platform.data,
        arch: arch.data,
        version,
        buildCode,
        filename,
      })

      const saved = await writeArtifactStreamAtomically({
        storageDir: config.storageDir,
        relativePath,
        body,
        expectedSha256: expectedSha256 || undefined,
      })

      const release = repo.addRelease({
        appId,
        platform: platform.data,
        arch: arch.data,
        version,
        buildCode,
        filename,
        relativePath,
        sizeBytes: saved.sizeBytes,
        sha256: saved.sha256,
        notes,
      })

      const pruned = await repo.pruneOldReleases(
        appId,
        platform.data,
        arch.data
      )

      return c.json({ release, pruned }, 201)
    } catch (error) {
      return c.json({ message: describeError(error) }, errorStatusOf(error))
    }
  })

  apiApp.get(ApiPath.storeDownloadArtifact, (c) => {
    try {
      const config = repo.getConfig()
      if (!config.isSource) {
        return c.json({ message: "当前主机不是商店源站" }, 409)
      }
      const releaseId = c.req.param("releaseId")?.trim() ?? ""
      const row = repo.getReleaseRow(releaseId)
      if (!row) {
        return c.json({ message: "未找到该发布版本" }, 404)
      }
      const absPath = resolveArtifactAbsPath(
        config.storageDir,
        row.relative_path
      )
      if (!fs.existsSync(absPath)) {
        return c.json({ message: "制品文件已丢失或磁盘未挂载" }, 404)
      }
      const stat = fs.statSync(absPath)
      const stream = Readable.toWeb(
        fs.createReadStream(absPath)
      ) as ReadableStream<Uint8Array>
      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(stat.size),
          "content-disposition": `attachment; filename="${encodeURIComponent(row.filename)}"`,
          "x-store-sha256": row.sha256,
          "x-store-version": row.version,
        },
      })
    } catch (error) {
      return c.json({ message: describeError(error) }, errorStatusOf(error))
    }
  })
}
