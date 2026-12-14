import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { TaskStore } from "@server/common/tasks/store"
import { createExecutorRegistry, taskExecutors } from "@server/tasks/executors"
import { createTaskRuntime } from "@server/tasks/runtime"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { afterEach, describe, expect, it } from "vitest"
import { MediaStore } from "./store"
import {
  buildVideoSampleFilter,
  collectVideoSampleInputs,
  computeSampleTimestamps,
  resolveMediaVideoSamplesDir,
  resolveUniqueSampleDir,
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
  it("等分时间点与滤镜构造保持与 video-samples 规则一致", () => {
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

  it("单视频目录直接同目录生成，多视频目录先建独立子目录并移入", async () => {
    const root = realpathSync(createTempDir("cm-vs-run-"))
    const singleDir = path.join(root, "single")
    const multiDir = path.join(root, "multi")
    mkdirSync(singleDir, { recursive: true })
    mkdirSync(multiDir, { recursive: true })
    // 预建同名目录验证自动追加 (2)
    mkdirSync(path.join(multiDir, "a"), { recursive: true })

    writeFileSync(path.join(singleDir, "solo.mp4"), "solo")
    writeFileSync(path.join(singleDir, "Sample-1.png"), "existing-png")
    writeFileSync(path.join(multiDir, "a.mp4"), "video-a")
    writeFileSync(path.join(multiDir, "b.mkv"), "video-b")
    writeFileSync(path.join(multiDir, ".hidden.mp4"), "ignored")
    writeFileSync(path.join(multiDir, "temp.part.mp4"), "ignored")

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
      ffmpegBin: "ffmpeg",
      ffprobeBin: "ffprobe",
      runExec: mockExec,
    })

    expect(outcome.partial).toBe(false)
    expect(outcome.result.totalVideos).toBe(3)
    expect(outcome.result.okVideos).toBe(3)
    expect(outcome.result.movedVideos).toBe(2)
    expect(outcome.result.skippedImages).toBe(1)
    expect(outcome.result.createdImages).toBe(8)

    // 单视频目录：保留原位，跳过 Sample-1.png，生成 Sample-2/3.png
    expect(existsSync(path.join(singleDir, "solo.mp4"))).toBe(true)
    expect(existsSync(path.join(singleDir, "Sample-2.png"))).toBe(true)
    expect(existsSync(path.join(singleDir, "Sample-3.png"))).toBe(true)

    // 多视频目录：a.mp4 因同名目录存在移入 a (2)/，b.mkv 移入 b/
    expect(existsSync(path.join(multiDir, "a (2)", "a.mp4"))).toBe(true)
    expect(existsSync(path.join(multiDir, "a (2)", "Sample-1.png"))).toBe(true)
    expect(existsSync(path.join(multiDir, "b", "b.mkv"))).toBe(true)
    expect(existsSync(path.join(multiDir, "b", "Sample-3.png"))).toBe(true)
  })

  it("resolveUniqueSampleDir 在目录冲突时递增编号", () => {
    const root = createTempDir("cm-vs-uniq-")
    mkdirSync(path.join(root, "clip"))
    mkdirSync(path.join(root, "clip (2)"))
    expect(resolveUniqueSampleDir(root, "clip")).toBe(
      path.join(root, "clip (3)")
    )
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
  })
})
