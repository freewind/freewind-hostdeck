import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { HostStore } from "@server/hosts/store"
import { FILE_SYNC_TRASH_DIR_NAME } from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  archiveLocalExtras,
  executeFileSyncSpace,
  planSourceToTargetDiff,
  previewFileSyncSpace,
  shouldIgnoreSyncRelativePath,
} from "./engine"
import { createFileSyncRuntime } from "./scheduler"
import { FileSyncStore } from "./store"

describe("file-sync", () => {
  let tmpDir: string
  let store: FileSyncStore
  let hostStore: HostStore

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "hostdeck-file-sync-test-"))
    store = new FileSyncStore(path.join(tmpDir, "settings.sqlite3"))
    hostStore = new HostStore(path.join(tmpDir, "hosts.sqlite3"))
  })

  afterEach(async () => {
    store.close()
    hostStore.close()
    await rm(tmpDir, { recursive: true, force: true })
  })

  it("ignores trash dir, .DS_Store and temp upload suffixes", () => {
    expect(
      shouldIgnoreSyncRelativePath(`${FILE_SYNC_TRASH_DIR_NAME}/a.jpg`)
    ).toBe(true)
    expect(
      shouldIgnoreSyncRelativePath(`sub/${FILE_SYNC_TRASH_DIR_NAME}/a.jpg`)
    ).toBe(true)
    expect(shouldIgnoreSyncRelativePath("photos/.DS_Store")).toBe(true)
    expect(shouldIgnoreSyncRelativePath("video.mp4.uploading.part")).toBe(true)
    expect(shouldIgnoreSyncRelativePath("video.mp4.operation.part")).toBe(true)
    expect(shouldIgnoreSyncRelativePath("2026/family.jpg")).toBe(false)
  })

  it("plans incremental add/update/skip/archive diffs with 2s mtime tolerance", () => {
    const plan = planSourceToTargetDiff({
      source: {
        dirs: ["2026"],
        files: [
          {
            sourcePath: "/s/new.jpg",
            relativePath: "new.jpg",
            size: 10,
            modified: 100,
          },
          {
            sourcePath: "/s/same.jpg",
            relativePath: "same.jpg",
            size: 20,
            modified: 101,
          },
          {
            sourcePath: "/s/newer.jpg",
            relativePath: "newer.jpg",
            size: 20,
            modified: 110,
          },
          {
            sourcePath: "/s/resized.jpg",
            relativePath: "resized.jpg",
            size: 25,
            modified: 100,
          },
        ],
      },
      targetFiles: [
        {
          sourcePath: "/t/same.jpg",
          relativePath: "same.jpg",
          size: 20,
          modified: 100,
        },
        {
          sourcePath: "/t/newer.jpg",
          relativePath: "newer.jpg",
          size: 20,
          modified: 100,
        },
        {
          sourcePath: "/t/resized.jpg",
          relativePath: "resized.jpg",
          size: 20,
          modified: 100,
        },
        {
          sourcePath: "/t/extra.jpg",
          relativePath: "extra.jpg",
          size: 5,
          modified: 90,
        },
      ],
      deleteExtra: true,
    })

    expect(plan.toAdd.map((f) => f.relativePath)).toEqual(["new.jpg"])
    expect(plan.toUpdate.map((f) => f.relativePath)).toEqual([
      "newer.jpg",
      "resized.jpg",
    ])
    expect(plan.skippedCount).toBe(1)
    expect(plan.toArchive.map((f) => f.relativePath)).toEqual(["extra.jpg"])
    expect(plan.bytesPlanned).toBe(10 + 20 + 25)

    const noDeletePlan = planSourceToTargetDiff({
      source: { dirs: [], files: [] },
      targetFiles: [
        {
          sourcePath: "/t/keep.jpg",
          relativePath: "keep.jpg",
          size: 5,
          modified: 90,
        },
      ],
      deleteExtra: false,
    })
    expect(noDeletePlan.toArchive).toEqual([])
  })

  it("rejects overlapping same-host source and target paths and duplicate source names", () => {
    const src = path.join(tmpDir, "photos")
    expect(() =>
      store.createSpace({
        name: "重叠测试",
        note: "",
        sourceHostId: LOCAL_HOST_ID,
        sourceDirs: [{ id: "s1", name: "photos", path: src }],
        targets: [
          {
            id: "t1",
            hostId: LOCAL_HOST_ID,
            path: path.join(src, "nested"),
            sourceDirIds: [],
            flat: false,
            deleteExtra: false,
          },
        ],
        autoEnabled: false,
        intervalMinutes: 60,
      })
    ).toThrow(/不能与源目录/)

    expect(() =>
      store.createSpace({
        name: "重名测试",
        note: "",
        sourceHostId: LOCAL_HOST_ID,
        sourceDirs: [
          { id: "s1", name: "photos", path: path.join(tmpDir, "d1") },
          { id: "s2", name: "Photos", path: path.join(tmpDir, "d2") },
        ],
        targets: [
          {
            id: "t1",
            hostId: LOCAL_HOST_ID,
            path: path.join(tmpDir, "bk"),
            sourceDirIds: [],
            flat: false,
            deleteExtra: false,
          },
        ],
        autoEnabled: false,
        intervalMinutes: 60,
      })
    ).toThrow(/不能重复/)
  })

  it("backs up multiple source dirs to multiple target dirs (one-way) and safely archives extras", async () => {
    const photosSrc = path.join(tmpDir, "disk1-photos")
    const videosSrc = path.join(tmpDir, "disk2-videos")
    const backupA = path.join(tmpDir, "backup-diskA")
    const backupB = path.join(tmpDir, "backup-diskB")

    await mkdir(path.join(photosSrc, "2026"), { recursive: true })
    await mkdir(videosSrc, { recursive: true })
    await mkdir(backupA, { recursive: true })
    await mkdir(backupB, { recursive: true })

    await writeFile(path.join(photosSrc, "2026", "a.jpg"), "photo-v1")
    await writeFile(path.join(videosSrc, "clip.mp4"), "video-v1")

    const space = store.createSpace({
      name: "家庭资料",
      note: "双盘备份",
      sourceHostId: LOCAL_HOST_ID,
      sourceDirs: [
        { id: "src-photos", name: "照片", path: photosSrc },
        { id: "src-videos", name: "视频", path: videosSrc },
      ],
      targets: [
        // backupA 接收全部源目录，默认仅增改不删
        {
          id: "t-a",
          hostId: LOCAL_HOST_ID,
          path: backupA,
          sourceDirIds: [],
          flat: false,
          deleteExtra: false,
        },
        // backupB 只接收「照片」，平铺写入，并开启多余文件回收
        {
          id: "t-b",
          hostId: LOCAL_HOST_ID,
          path: backupB,
          sourceDirIds: ["src-photos"],
          flat: true,
          deleteExtra: true,
        },
      ],
      autoEnabled: false,
      intervalMinutes: 60,
    })

    // 预览差异只读不写入
    const preview = await previewFileSyncSpace({ hostStore, space })
    expect(preview.totals.added).toBe(3)
    expect(preview.totals.archived).toBe(0)

    // 执行首次单向同步
    const run1 = await executeFileSyncSpace({
      hostStore,
      space,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    })
    expect(run1.status).toBe("done")
    expect(run1.counts.added).toBe(3)
    expect(
      await readFile(path.join(backupA, "照片", "2026", "a.jpg"), "utf8")
    ).toBe("photo-v1")
    expect(await readFile(path.join(backupA, "视频", "clip.mp4"), "utf8")).toBe(
      "video-v1"
    )
    expect(await readFile(path.join(backupB, "2026", "a.jpg"), "utf8")).toBe(
      "photo-v1"
    )

    // 修改源端文件并删除旧文件，同时往目标端写入一个额外文件验证单向保护
    await writeFile(path.join(photosSrc, "2026", "a.jpg"), "photo-v2-updated")
    const future = new Date(Date.now() + 10_000)
    await utimes(path.join(photosSrc, "2026", "a.jpg"), future, future)
    await writeFile(path.join(backupA, "照片", "target-only.txt"), "keep-me")
    await writeFile(path.join(backupB, "obsolete.txt"), "archive-me")

    const run2 = await executeFileSyncSpace({
      hostStore,
      space,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    })
    expect(run2.status).toBe("done")
    expect(run2.counts.updated).toBe(2)
    expect(run2.counts.skipped).toBe(1) // clip.mp4 unchanged
    expect(run2.counts.archived).toBe(1) // obsolete.txt moved on backupB
    // backupA 关闭 deleteExtra，保留 target-only.txt
    expect(
      await readFile(path.join(backupA, "照片", "target-only.txt"), "utf8")
    ).toBe("keep-me")
    // backupB 的多余文件被移入回收区而非永久删除，且主电脑不受影响
    expect(
      await stat(path.join(backupB, FILE_SYNC_TRASH_DIR_NAME)).then(() => true)
    ).toBe(true)
    expect(await readFile(path.join(photosSrc, "2026", "a.jpg"), "utf8")).toBe(
      "photo-v2-updated"
    )
  })

  it("protects target backups from archival when source directory is missing", async () => {
    const missingSrc = path.join(tmpDir, "unmounted-disk")
    const backup = path.join(tmpDir, "backup")
    await mkdir(path.join(backup, "photos"), { recursive: true })
    await writeFile(path.join(backup, "photos", "precious.jpg"), "keep-forever")

    const space = store.createSpace({
      name: "掉盘保护",
      note: "",
      sourceHostId: LOCAL_HOST_ID,
      sourceDirs: [{ id: "s1", name: "photos", path: missingSrc }],
      targets: [
        {
          id: "t1",
          hostId: LOCAL_HOST_ID,
          path: backup,
          sourceDirIds: [],
          flat: false,
          deleteExtra: true,
        },
      ],
      autoEnabled: false,
      intervalMinutes: 60,
    })

    const run = await executeFileSyncSpace({
      hostStore,
      space,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    })
    expect(run.status).toBe("failed")
    expect(run.counts.archived).toBe(0)
    expect(
      await readFile(path.join(backup, "photos", "precious.jpg"), "utf8")
    ).toBe("keep-forever")
  })

  it("archiveLocalExtras rejects path traversal and moves valid files", async () => {
    const root = path.join(tmpDir, "archive-target")
    await mkdir(path.join(root, "sub"), { recursive: true })
    await writeFile(path.join(root, "sub", "old.txt"), "old")
    await writeFile(path.join(tmpDir, "outside.txt"), "safe")

    const res = await archiveLocalExtras({
      targetPath: root,
      relativePaths: ["sub/old.txt", "../outside.txt"],
      stamp: "20261228-190000",
    })
    expect(res.archived).toBe(1)
    expect(res.skipped).toBe(1)
    expect(await readFile(path.join(tmpDir, "outside.txt"), "utf8")).toBe(
      "safe"
    )
    expect(
      await readFile(
        path.join(
          root,
          FILE_SYNC_TRASH_DIR_NAME,
          "20261228-190000",
          "sub",
          "old.txt"
        ),
        "utf8"
      )
    ).toBe("old")
  })

  it("supports CRUD endpoints and recovers stale running records", async () => {
    const runtime = createFileSyncRuntime(hostStore, store)
    const app = createApp({
      initializeBusiness: false,
      hosts: hostStore,
      fileSync: runtime,
    })

    const createRes = await app.request(ApiPath.fileSyncSpaces, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "API 测试空间",
        note: "",
        sourceHostId: LOCAL_HOST_ID,
        sourceDirs: [
          { id: "s1", name: "docs", path: path.join(tmpDir, "docs") },
        ],
        targets: [
          {
            id: "t1",
            hostId: LOCAL_HOST_ID,
            path: path.join(tmpDir, "dst"),
            sourceDirIds: [],
            flat: false,
            deleteExtra: false,
          },
        ],
        autoEnabled: true,
        intervalMinutes: 30,
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      id: string
      autoEnabled: boolean
    }
    expect(created.autoEnabled).toBe(true)

    const listRes = await app.request(ApiPath.fileSyncSpaces)
    expect(listRes.status).toBe(200)
    const listed = (await listRes.json()) as {
      spaces: { space: { id: string } }[]
    }
    expect(listed.spaces.map((item) => item.space.id)).toEqual([created.id])

    // 模拟崩溃残留 running 记录并验证启动恢复
    const space = store.getSpace(created.id)
    expect(space).not.toBeNull()
    if (!space) throw new Error("expected created space")
    store.createRun({ space, trigger: "auto", targetId: null })
    expect(store.recoverStaleRuns()).toBe(1)
    expect(store.getLatestRun(created.id)?.status).toBe("unknown")

    const delRes = await app.request(
      ApiPath.fileSyncSpace.replace(":spaceId", created.id),
      { method: "DELETE" }
    )
    expect(delRes.status).toBe(200)
  })
})
