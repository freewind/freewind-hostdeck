import { existsSync } from "node:fs"
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { TaskRunner } from "@server/common/tasks/runner"
import { TaskStore } from "@server/common/tasks/store"
import { createInlineHost } from "@server/common/tasks/worker-host"
import { HostStore } from "@server/hosts/store"
import { TASK_REQUEST_ID_HEADER, type TaskProgress } from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { runCrossHostTransferTask } from "./cross-host-transfer"
import {
  buildTransferManifest,
  copyEntries,
  listDirectory,
  receiveTransferFile,
} from "./service"

describe("文件同名冲突策略、跨主机流式传输与任务停止", () => {
  let tmpDir: string
  let srcDir: string
  let destDir: string

  beforeEach(async () => {
    tmpDir = await realpath(
      await mkdtemp(path.join(os.tmpdir(), "hostdeck-xfer-test-"))
    )
    srcDir = path.join(tmpDir, "src")
    destDir = path.join(tmpDir, "dest")
    await mkdir(srcDir, { recursive: true })
    await mkdir(destDir, { recursive: true })
  })

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true })
  })

  it("copyEntries 支持 skip / rename / overwrite 三种同名冲突策略", async () => {
    const srcFile = path.join(srcDir, "note.txt")
    const existingDest = path.join(destDir, "note.txt")
    await writeFile(srcFile, "new-content")
    await writeFile(existingDest, "old-content")

    const skipRes = await copyEntries([srcFile], destDir, {
      conflictPolicy: "skip",
    })
    expect(skipRes.skipped).toEqual([srcFile])
    expect(await readFile(existingDest, "utf8")).toBe("old-content")

    const renameRes = await copyEntries([srcFile], destDir, {
      conflictPolicy: "rename",
    })
    expect(renameRes.completed).toEqual([srcFile])
    expect(await readFile(path.join(destDir, "note (2).txt"), "utf8")).toBe(
      "new-content"
    )

    const overwriteRes = await copyEntries([srcFile], destDir, {
      conflictPolicy: "overwrite",
    })
    expect(overwriteRes.completed).toEqual([srcFile])
    expect(await readFile(existingDest, "utf8")).toBe("new-content")
  })

  it("跨主机移动支持真实 HTTP 流式传输、进度上报与尽早删除源文件", async () => {
    const remoteRoot = path.join(tmpDir, "remote-dest")
    await mkdir(remoteRoot, { recursive: true })

    // 启动最小受控 HTTP 远程 HostDeck 替身，覆盖 directory / directories / transfer-receive / transfer-manifest
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1")
      if (req.method === "GET" && url.pathname === ApiPath.filesDirectory) {
        const listing = await listDirectory(url.searchParams.get("path") ?? "")
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify(listing))
        return
      }
      if (req.method === "POST" && url.pathname === ApiPath.filesDirectories) {
        if (!req.headers[TASK_REQUEST_ID_HEADER]) {
          res.writeHead(400, { "content-type": "application/json" })
          res.end(
            JSON.stringify({
              message: "Invalid input: expected string, received undefined",
            })
          )
          return
        }
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(Buffer.from(chunk))
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          parentPath: string
          name: string
        }
        await mkdir(path.join(body.parentPath, body.name), { recursive: true })
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ message: "ok" }))
        return
      }
      if (
        req.method === "POST" &&
        url.pathname === ApiPath.filesTransferReceive
      ) {
        const targetPath = url.searchParams.get("targetPath") ?? ""
        const relativePath = url.searchParams.get("relativePath") ?? ""
        const overwrite = url.searchParams.get("overwrite") === "1"
        const file = await receiveTransferFile(
          targetPath,
          relativePath,
          Readable.from(req),
          { overwrite }
        )
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ message: "ok", file }))
        return
      }
      if (
        req.method === "POST" &&
        url.pathname === ApiPath.filesTransferManifest
      ) {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(Buffer.from(chunk))
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          paths: string[]
        }
        const manifest = await buildTransferManifest(body.paths)
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify(manifest))
        return
      }
      res.writeHead(404)
      res.end()
    })

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve())
    )
    const port = (server.address() as AddressInfo).port
    const hostStore = new HostStore(path.join(tmpDir, "hosts.sqlite"))
    const remote = hostStore.createRemoteHost({
      name: "TestRemote",
      host: "127.0.0.1",
      port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    try {
      const folder = path.join(srcDir, "bundle")
      await mkdir(path.join(folder, "nested"), { recursive: true })
      await writeFile(path.join(folder, "a.txt"), "hello-a")
      await writeFile(path.join(folder, "nested", "b.txt"), "hello-b-12345")

      const progressEvents: TaskProgress[] = []
      const outcome = await runCrossHostTransferTask({
        payload: {
          mode: "move",
          sourceHostId: LOCAL_HOST_ID,
          destHostId: remote.id,
          paths: [folder],
          destPath: remoteRoot,
          conflictPolicy: "overwrite",
        },
        hostStore,
        report: (p) => progressEvents.push(p),
      })

      expect(outcome.partial).toBe(false)
      expect(outcome.result.completed).toEqual([folder])
      expect(
        await readFile(path.join(remoteRoot, "bundle", "a.txt"), "utf8")
      ).toBe("hello-a")
      expect(
        await readFile(
          path.join(remoteRoot, "bundle", "nested", "b.txt"),
          "utf8"
        )
      ).toBe("hello-b-12345")
      // 移动后源目录已被尽早清理删除
      expect(existsSync(folder)).toBe(false)
      expect(progressEvents.some((p) => p.total === 2)).toBe(true)
      expect(progressEvents.at(-1)?.done).toBe(2)
    } finally {
      server.close()
    }
  })

  it("TaskRunner.cancel 能停止运行中的任务并记录为 cancelled 状态", async () => {
    const store = new TaskStore(path.join(tmpDir, "tasks.sqlite"))
    const host = createInlineHost(
      (_job, context) =>
        new Promise((_resolve, reject) => {
          context.signal.addEventListener("abort", () => {
            reject(new Error("aborted"))
          })
        })
    )
    const runner = new TaskRunner({ store, host, thresholdMs: 20 })

    const submitted = await runner.submit({
      kind: "file_cross_host_transfer",
      target: "test-target",
      payload: { test: true },
      requestId: "req-cancel-1",
      toCompletedResponse: () => ({ status: 200, body: {} }),
    })

    expect(submitted.kind).toBe("accepted")
    if (submitted.kind !== "accepted") return

    const cancelRes = runner.cancel(submitted.body.taskId)
    expect(cancelRes.kind).toBe("cancelled")

    await new Promise((r) => setTimeout(r, 30))
    const row = store.get(submitted.body.taskId)
    expect(row?.status).toBe("cancelled")
  })
})
