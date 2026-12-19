import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { TaskStore } from "@server/common/tasks/store"
import type { FreewindFsIndexClient } from "@server/fs-index/client"
import { createExecutorRegistry, taskExecutors } from "@server/tasks/executors"
import { createTaskRuntime } from "@server/tasks/runtime"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { afterEach, describe, expect, it } from "vitest"
import { MediaStore } from "./store"
import {
  buildVideoSampleFilter,
  cleanupOrphanMediaSamples,
  clearAllMediaSamples,
  collectVideoSampleInputs,
  computeSampleTimestamps,
  computeVideoFingerprint,
  deleteMediaSampleGroup,
  getMediaSamplesMap,
  listMediaSamplesSummary,
  relinkMediaSamples,
  resolveMediaVideoSamplesDir,
  resolveSampleFilePath,
  runMediaVideoSamplesTask,
  type VideoSamplesExecFn,
} from "./video-samples"

const tempDirs: string[] = []

const createTempDir = (prefix: string): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("media video samples helpers", () => {
  it("等分时间点与滤镜构造保持稳定", () => {
    expect(computeSampleTimestamps(130, 12).map((n) => Math.round(n))).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
    ])
    expect(
      buildVideoSampleFilter(
        { duration: 60, width: 1920, height: 1080, sarNum: 1, sarDen: 1 },
        null
      )
    ).toBeNull()
    expect(
      buildVideoSampleFilter(
        { duration: 60, width: 1920, height: 1080, sarNum: 1, sarDen: 1 },
        1280
      )
    ).toBe("scale=1280:-2")
    expect(
      buildVideoSampleFilter(
        { duration: 60, width: 720, height: 480, sarNum: 4, sarDen: 3 },
        800
      )
    ).toBe("scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=800:-2")
  })

  it("内容抽样指纹对大小和头中尾内容敏感，且跨路径稳定", () => {
    const dir = createTempDir("cm-vs-fp-")
    const fileA = path.join(dir, "a.mp4")
    const fileB = path.join(dir, "b.mp4")
    const fileBig = path.join(dir, "big.mp4")

    writeFileSync(fileA, "hello-video-content")
    writeFileSync(fileB, "hello-video-content")
    expect(computeVideoFingerprint(fileA)).toBe(computeVideoFingerprint(fileB))

    // 大于 3MB 的文件只抽样头/中/尾各 1MB，并把总 size 纳入哈希
    const size = 4 * 1024 * 1024
    const buf = Buffer.alloc(size, 1)
    buf[0] = 2
    buf[Math.floor(size / 2)] = 3
    buf[size - 1] = 4
    writeFileSync(fileBig, buf)
    const fp1 = computeVideoFingerprint(fileBig)
    expect(fp1).toMatch(/^[0-9a-f]{24}$/)

    // 改中间字节指纹必须改变
    buf[Math.floor(size / 2)] = 9
    writeFileSync(fileBig, buf)
    expect(computeVideoFingerprint(fileBig)).not.toBe(fp1)
  })

  it("原地截帧写入媒体库托管目录，不移动原视频也不写原目录", async () => {
    const dbDir = createTempDir("cm-vs-db-")
    const samplesDir = createTempDir("cm-vs-samples-")
    const root = realpathSync(createTempDir("cm-vs-run-"))
    const singleDir = path.join(root, "single")
    const multiDir = path.join(root, "multi")
    mkdirSync(singleDir, { recursive: true })
    mkdirSync(multiDir, { recursive: true })

    const soloPath = path.join(singleDir, "solo.mp4")
    const aPath = path.join(multiDir, "a.mp4")
    const bPath = path.join(multiDir, "b.mkv")
    writeFileSync(soloPath, "solo-bytes")
    writeFileSync(aPath, "video-a-bytes")
    writeFileSync(bPath, "video-b-bytes")
    writeFileSync(path.join(multiDir, ".hidden.mp4"), "ignored")
    writeFileSync(path.join(multiDir, "temp.part.mp4"), "ignored")

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(root, "测试库")

    const collected = collectVideoSampleInputs(root)
    expect(collected).toHaveLength(3)

    const mockExec: VideoSamplesExecFn = async (bin, args) => {
      if (bin === "ffprobe") {
        return {
          ok: true,
          stdout: JSON.stringify({
            format: { duration: "100" },
            streams: [{ width: 1280, height: 720, sample_aspect_ratio: "1:1" }],
          }),
          stderr: "",
        }
      }
      const outPath = args[args.length - 1]
      if (outPath) {
        writeFileSync(outPath, "fake-png-bytes")
      }
      return { ok: true, stdout: "", stderr: "" }
    }

    const outcome = await runMediaVideoSamplesTask({
      dirPath: root,
      count: 3,
      jobs: 2,
      overwrite: false,
      report: () => {},
      store,
      samplesDir,
      ffmpegBin: "ffmpeg",
      ffprobeBin: "ffprobe",
      runExec: mockExec,
    })

    expect(outcome.partial).toBe(false)
    expect(outcome.result.totalVideos).toBe(3)
    expect(outcome.result.okVideos).toBe(3)
    expect(outcome.result.createdImages).toBe(9)

    // 原视频保持原位，原目录下没有生成任何 Sample-*.png
    expect(existsSync(soloPath)).toBe(true)
    expect(existsSync(aPath)).toBe(true)
    expect(existsSync(bPath)).toBe(true)
    expect(existsSync(path.join(singleDir, "Sample-1.png"))).toBe(false)
    expect(existsSync(path.join(multiDir, "a"))).toBe(false)

    // 托管目录中按指纹存放样图和 meta.json
    const soloFp = computeVideoFingerprint(soloPath)
    expect(existsSync(path.join(samplesDir, soloFp, "01.png"))).toBe(true)
    expect(existsSync(path.join(samplesDir, soloFp, "03.png"))).toBe(true)
    expect(existsSync(path.join(samplesDir, soloFp, "meta.json"))).toBe(true)

    const summary = listMediaSamplesSummary(store, samplesDir)
    expect(summary.groupCount).toBe(3)
    expect(summary.orphanCount).toBe(0)
    expect(summary.fileCount).toBe(9)

    const map = getMediaSamplesMap(store)
    expect(map.items.map((x) => x.videoPath).sort()).toEqual(
      [aPath, bPath, soloPath].sort()
    )

    // 安全路径校验
    expect(resolveSampleFilePath(soloFp, "01.png", samplesDir)).not.toBeNull()
    expect(resolveSampleFilePath(soloFp, "../01.png", samplesDir)).toBeNull()
    expect(resolveSampleFilePath("invalid", "01.png", samplesDir)).toBeNull()

    // 手动移动视频后标记为孤儿，并可通过 relink 自动找回
    const movedDir = path.join(root, "moved")
    mkdirSync(movedDir, { recursive: true })
    const movedSolo = path.join(movedDir, "solo-renamed.mp4")
    renameSync(soloPath, movedSolo)

    expect(listMediaSamplesSummary(store, samplesDir).orphanCount).toBe(1)

    const movedStat = statSync(movedSolo)
    const mockFsIndex = {
      status: async () => ({ ready: true, updated_at: Date.now() }),
      searchStream: async ({
        onItem,
      }: {
        onItem: (item: {
          path: string
          name: string
          size: number
          mtime_ms: number
        }) => void
      }) => {
        onItem({
          path: movedSolo,
          name: "solo-renamed.mp4",
          size: movedStat.size,
          mtime_ms: movedStat.mtimeMs,
        })
      },
    } as unknown as FreewindFsIndexClient

    const relinkRes = await relinkMediaSamples(store, {
      fsIndex: mockFsIndex,
      samplesDir,
    })
    expect(relinkRes.relinkedCount).toBe(1)
    expect(relinkRes.remainingOrphans).toBe(0)
    expect(store.getMediaSample(soloFp)?.videoPath).toBe(movedSolo)

    // 单组删除 + 孤儿清理 + 清空
    const delRes = deleteMediaSampleGroup(store, soloFp, samplesDir)
    expect(delRes.deletedGroups).toBe(1)
    expect(delRes.deletedFiles).toBeGreaterThanOrEqual(3)
    expect(existsSync(path.join(samplesDir, soloFp))).toBe(false)

    rmSync(aPath)
    const cleanupRes = cleanupOrphanMediaSamples(store, samplesDir)
    expect(cleanupRes.deletedGroups).toBe(1)

    const clearRes = clearAllMediaSamples(store, samplesDir)
    expect(clearRes.deletedGroups).toBe(1)
    expect(listMediaSamplesSummary(store, samplesDir).groupCount).toBe(0)
  })

  it("resolveMediaVideoSamplesDir 拒绝越权路径并允许已配置根目录与子目录", () => {
    const dbDir = createTempDir("cm-vs-db-")
    const mediaRoot = realpathSync(createTempDir("cm-vs-root-"))
    const subDir = path.join(mediaRoot, "sub")
    const outsideDir = realpathSync(createTempDir("cm-vs-out-"))
    mkdirSync(subDir, { recursive: true })

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(mediaRoot, "测试库")

    expect(resolveMediaVideoSamplesDir(store, mediaRoot)).toBe(mediaRoot)
    expect(resolveMediaVideoSamplesDir(store, subDir)).toBe(subDir)
    expect(() => resolveMediaVideoSamplesDir(store, outsideDir)).toThrow(
      /不在已配置的媒体库范围内/
    )
  })

  it("HTTP 端点校验目录范围并在空目录时直接返回 200 结果", async () => {
    const dbDir = createTempDir("cm-vs-http-db-")
    const mediaRoot = realpathSync(createTempDir("cm-vs-http-root-"))
    const outsideDir = realpathSync(createTempDir("cm-vs-http-out-"))

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(mediaRoot, "测试库")

    const registry = createExecutorRegistry(taskExecutors)
    const taskRuntime = createTaskRuntime({
      store: new TaskStore(path.join(dbDir, "tasks.sqlite3")),
      recoverInterrupted: false,
      host: {
        execute: async (task, context) => {
          const executor = registry.get(task.kind)
          if (!executor) throw new Error(`未登记的任务种类：${task.kind}`)
          const outcome = await executor.run(task.payload, {
            report: context.onProgress,
          })
          return {
            status: outcome.status ?? "done",
            result: outcome.result,
            message: outcome.message ?? null,
            error: outcome.error ?? null,
          }
        },
      },
    })

    const app = createApp({
      initializeBusiness: false,
      media: store,
      tasks: taskRuntime,
    })

    const forbidden = await app.request(
      "/api/media/directories/video-samples",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TASK_REQUEST_ID_HEADER]: "req-forbidden-0001",
        },
        body: JSON.stringify({ dirPath: outsideDir }),
      }
    )
    expect(forbidden.status).toBe(403)

    const okRes = await app.request("/api/media/directories/video-samples", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [TASK_REQUEST_ID_HEADER]: "req-empty-dir-0001",
      },
      body: JSON.stringify({ dirPath: mediaRoot, count: 6 }),
    })
    expect(okRes.status).toBe(200)
    const body = (await okRes.json()) as {
      totalVideos: number
      dirPath: string
    }
    expect(body.dirPath).toBe(mediaRoot)
    expect(body.totalVideos).toBe(0)

    const listRes = await app.request("/api/media/samples")
    expect(listRes.status).toBe(200)
    const listBody = (await listRes.json()) as { groupCount: number }
    expect(listBody.groupCount).toBe(0)
  })
})
