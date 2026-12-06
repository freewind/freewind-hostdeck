import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildCrumbs,
  clampSearchQuery,
  type FileEntry,
  fileTaskTarget,
  findSnippet,
  isEditableTextFile,
  isHiddenTempEntryName,
  isSafeEntryName,
  matchFileName,
  parentPath,
  sortFileEntries,
  validateTransferPaths,
} from "../src/protocol"
import { FILES_LIMITS, FILES_TASK_STORAGE } from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/directory-sample.json"
)

describe("Files protocol & storage contracts", () => {
  it("校验单文件名安全与临时半成品过滤", () => {
    expect(isSafeEntryName("notes.md")).toBe(true)
    expect(isSafeEntryName("")).toBe(false)
    expect(isSafeEntryName(".")).toBe(false)
    expect(isSafeEntryName("..")).toBe(false)
    expect(isSafeEntryName("a/b")).toBe(false)
    expect(isSafeEntryName("a\\b")).toBe(false)

    expect(isHiddenTempEntryName("video.mp4.uploading.part")).toBe(true)
    expect(isHiddenTempEntryName(".foo.operation.part")).toBe(true)
    expect(isHiddenTempEntryName("video.mp4")).toBe(false)
  })

  it("识别可在线编辑文本文件并遵循大小上限", () => {
    expect(isEditableTextFile("Dockerfile")).toBe(true)
    expect(isEditableTextFile(".gitignore")).toBe(true)
    expect(isEditableTextFile("app.tsx")).toBe(true)
    expect(isEditableTextFile("archive.tar.gz")).toBe(false)
    expect(FILES_LIMITS.maxEditableBytes).toBe(2 * 1024 * 1024)
    expect(FILES_TASK_STORAGE.lockTarget).toBe("files:mutations")
  })

  it("校验目录样本排序、面包屑与父目录边界", () => {
    const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
      rootPath: string
      currentPath: string
      entries: FileEntry[]
    }
    const sorted = sortFileEntries(sample.entries, "size", true)
    expect(sorted[0]?.kind).toBe("dir")
    expect(sorted[1]?.name).toBe("archive.tar.gz")
    expect(sorted[2]?.name).toBe("README.md")

    expect(buildCrumbs(sample.rootPath, sample.currentPath)).toEqual([
      { name: "/Users/demo", path: "/Users/demo" },
      { name: "workspace", path: "/Users/demo/workspace" },
    ])
    expect(parentPath("/Users/demo", "/Users/demo")).toBe("/Users/demo")
    expect(parentPath("/Users/demo", "/Users/demo/workspace")).toBe(
      "/Users/demo"
    )
  })

  it("校验通配搜索、内容摘录截断与参数夹紧", () => {
    expect(matchFileName("App.test.ts", "*.ts", "wildcard", false)).toBe(true)
    expect(matchFileName("App.test.ts", "app.test.ts", "exact", true)).toBe(
      false
    )
    expect(matchFileName("App.test.ts", "test", "substring", false)).toBe(true)

    const hit = findSnippet("line1\nhello WORLD\nline3", "world", false)
    expect(hit).toEqual({ lineNumber: 2, text: "hello WORLD" })

    const clamped = clampSearchQuery({
      query: "x".repeat(300),
      maxDepth: 99,
      limit: 9999,
    })
    expect(clamped.query.length).toBe(256)
    expect(clamped.maxDepth).toBe(8)
    expect(clamped.limit).toBe(500)
  })

  it("校验传输路径禁止目标在源子树内或同目录，任务目标键序无关", () => {
    expect(
      validateTransferPaths(["/Users/demo/a"], "/Users/demo/a/sub")
    ).toMatchObject({ ok: false, code: "DESCENDANT_TRANSFER" })
    expect(
      validateTransferPaths(["/Users/demo/a.txt"], "/Users/demo")
    ).toMatchObject({ ok: false, code: "SAME_DIRECTORY_TRANSFER" })
    expect(
      validateTransferPaths(["/Users/demo/a.txt"], "/Users/demo/other")
    ).toEqual({ ok: true })

    expect(fileTaskTarget(["/b", "/a"])).toBe(fileTaskTarget(["/a", "/b"]))
  })
})
