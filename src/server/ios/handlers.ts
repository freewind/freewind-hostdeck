import path from "node:path"
import { pipeline } from "node:stream/promises"
import {
  type AppHono,
  createDomainApp,
  respondCommonError,
  respondPublicError,
  streamToWebResponse,
  webBodyToReadable,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { iosRoutes } from "@shared/api-contract/routes/ios"
import { ApiPath } from "@shared/api-path"
import {
  actOnIosFile,
  actOnIosService,
  actOnIosVnc,
  archiveIosPath,
  collectIosDeviceInfo,
  extractIosArchive,
  getIosAptSources,
  getIosNetworkOverview,
  getIosVncStatus,
  killIosProcess,
  listIosApps,
  listIosCrashLogs,
  listIosFiles,
  listIosPackages,
  listIosProcesses,
  listIosServices,
  listIosSqliteTables,
  normalizeRemotePath,
  performIosControlAction,
  performIosPackageAction,
  previewIosPlist,
  probeIosDevice,
  queryIosSqliteTable,
  readIosFileContent,
  runIosCommand,
  saveIosAptSource,
  searchIosPackages,
  writeIosFileContent,
} from "./service"
import { getIosEnvironment, spawnSshDownload, spawnSshUpload } from "./ssh"
import { getIosStore, type IosStore } from "./store"

export const createIosApp = (store: IosStore = getIosStore()) =>
  createDomainApp()
    .openapi(iosRoutes.listIosDevices, (c) => {
      try {
        return c.json(
          {
            environment: getIosEnvironment(),
            devices: store.listDevices(),
          },
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(iosRoutes.createIosDevice, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(store.createDevice(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.updateIosDevice, (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(store.updateDevice(id, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.deleteIosDevice, (c) => {
      const { id } = c.req.valid("param")
      try {
        store.deleteDevice(id)
        return c.json({ message: `已删除 iOS 设备：${id}` }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(iosRoutes.probeAllIosDevices, async (c) => {
      try {
        const devices = store.listDevices()
        const results = await Promise.all(
          devices.map((device) => probeIosDevice(device))
        )
        return c.json({ checkedAt: Date.now(), results }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(iosRoutes.probeIosDevice, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await probeIosDevice(device), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(iosRoutes.getIosDeviceInfo, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await collectIosDeviceInfo(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.actOnIosDeviceControl, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await performIosControlAction(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.runIosDeviceCommand, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await runIosCommand(store, device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.getIosCommandHistory, (c) => {
      const { id } = c.req.valid("param")
      try {
        return c.json({ items: store.listCommandHistory(id) }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(iosRoutes.listIosApps, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosApps(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.listIosPackages, async (c) => {
      const { id } = c.req.valid("param")
      const { query } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosPackages(device, query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.searchIosPackages, async (c) => {
      const { id } = c.req.valid("param")
      const { query } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(await searchIosPackages(device, query ?? ""), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.actOnIosPackage, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await performIosPackageAction(store, device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.getIosAptSources, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await getIosAptSources(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.saveIosAptSource, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await saveIosAptSource(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.listIosProcesses, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosProcesses(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.killIosProcess, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await killIosProcess(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.listIosServices, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosServices(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.actOnIosService, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await actOnIosService(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.listIosCrashLogs, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosCrashLogs(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.listIosFiles, async (c) => {
      const { id } = c.req.valid("param")
      const { path: dirPath } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosFiles(device, dirPath), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.readIosFileContent, async (c) => {
      const { id } = c.req.valid("param")
      const { path: filePath } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(await readIosFileContent(device, filePath), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.writeIosFileContent, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await writeIosFileContent(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.actOnIosFile, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await actOnIosFile(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.getIosVncStatus, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await getIosVncStatus(device), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(iosRoutes.actOnIosVnc, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await actOnIosVnc(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.getIosNetworkOverview, async (c) => {
      const { id } = c.req.valid("param")
      try {
        const device = store.requireDevice(id)
        return c.json(await getIosNetworkOverview(device), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.previewIosPlist, async (c) => {
      const { id } = c.req.valid("param")
      const { path: filePath, format } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(await previewIosPlist(device, filePath, format), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.listIosSqliteTables, async (c) => {
      const { id } = c.req.valid("param")
      const { path: filePath } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(await listIosSqliteTables(device, filePath), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.queryIosSqliteTable, async (c) => {
      const { id } = c.req.valid("param")
      const { path: filePath, table, limit } = c.req.valid("query")
      try {
        const device = store.requireDevice(id)
        return c.json(
          await queryIosSqliteTable(device, filePath, table, limit),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.archiveIosFile, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await archiveIosPath(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(iosRoutes.extractIosFile, async (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const device = store.requireDevice(id)
        return c.json(await extractIosArchive(device, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

/** 流式传输例外端点：iOS 设备文件下载与上传，直走 SSH stdio 不落本机内存缓冲。 */
export const registerIosFileTransferEndpoints = (
  app: AppHono,
  store: IosStore = getIosStore()
): void => {
  app.get(ApiPath.iosDeviceFileDownload, (c) => {
    try {
      const id = c.req.param("id")
      const device = store.requireDevice(id)
      const rawPath = c.req.query("path") ?? ""
      const remotePath = normalizeRemotePath(rawPath)
      const filename = path.posix.basename(remotePath) || "download"
      const child = spawnSshDownload(device, remotePath)
      const encodedName = encodeURIComponent(filename)
      return streamToWebResponse(
        child.stdout,
        200,
        {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodedName}`,
        },
        () => {
          if (!child.killed) child.kill("SIGTERM")
        }
      )
    } catch (error) {
      return respondPublicError(c, error)
    }
  })

  app.post(ApiPath.iosDeviceFileUpload, async (c) => {
    try {
      const id = c.req.param("id")
      const device = store.requireDevice(id)
      const rawPath = c.req.query("path") ?? ""
      const remotePath = normalizeRemotePath(rawPath)
      const child = spawnSshUpload(device, remotePath)
      let stderr = ""
      child.stderr.on("data", (chunk: Buffer) => {
        if (stderr.length < 4096) stderr += chunk.toString("utf8")
      })

      const exitPromise = new Promise<number | null>((resolve, reject) => {
        child.once("error", reject)
        child.once("close", (code) => resolve(code))
      })

      const readable = webBodyToReadable(c, 5 * 60 * 1000)
      await pipeline(readable, child.stdin)
      const code = await exitPromise
      if (code !== 0) {
        throw new PublicOperationError(
          code === 255 ? 409 : 500,
          stderr.trim() || `SSH 上传退出码 ${code}`
        )
      }
      return c.json({ message: `已上传到 ${remotePath}` }, 200)
    } catch (error) {
      return respondPublicError(c, error)
    }
  })
}
