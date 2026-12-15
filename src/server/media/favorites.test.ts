import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { setMediaFavorites } from "./scanner"
import { MediaStore } from "./store"

const tempDirs: string[] = []

const createTempDir = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "media-favorite-test-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

const encodeId = (filePath: string): string =>
  Buffer.from(filePath, "utf8").toString("base64url")

describe("媒体库收藏", () => {
  it("仅接受媒体目录内的条目，并支持收藏与取消收藏", () => {
    const dir = createTempDir()
    const mediaRoot = path.join(dir, "media")
    const store = new MediaStore(
      path.join(dir, "settings.sqlite3"),
      path.join(dir, "cache.sqlite3")
    )
    const folder = store.addFolder(mediaRoot, "测试目录")
    const inside = path.join(folder.path, "photo.jpg")
    const outside = path.join(dir, "other.jpg")

    const added = setMediaFavorites(
      store,
      [encodeId(inside), encodeId(outside)],
      true
    )
    expect(added.favorite).toBe(true)
    // 越界条目被忽略，不会写入收藏表
    expect(added.updatedIds).toEqual([encodeId(inside)])
    expect(store.listFavoritePaths()).toEqual(new Set([inside]))
    expect(store.isFavorite(inside)).toBe(true)
    expect(store.isFavorite(outside)).toBe(false)

    setMediaFavorites(store, [encodeId(inside)], true)
    expect(store.listFavoritePaths().size).toBe(1)

    const removed = setMediaFavorites(store, [encodeId(inside)], false)
    expect(removed.updatedIds).toEqual([encodeId(inside)])
    expect(store.listFavoritePaths().size).toBe(0)
    expect(store.isFavorite(inside)).toBe(false)

    store.close()
  })
})
