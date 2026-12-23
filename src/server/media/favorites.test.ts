import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMediaFavorites, setMediaTrashed } from "./scanner"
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
  it.each(["favorite", "trash"] as const)(
    "%s 接口一次批量处理大量条目，重复与越界 ID 不计入成功数",
    async (flag) => {
      const dir = createTempDir()
      const root = path.join(dir, "media")
      const store = new MediaStore(
        path.join(dir, "settings.sqlite3"),
        path.join(dir, "cache.sqlite3")
      )
      try {
        store.addFolder(root, "测试目录")
        const ids = Array.from({ length: 1200 }, (_, i) =>
          encodeId(path.join(root, `${i}.jpg`))
        )
        const app = createApp({ initializeBusiness: false, media: store })
        const write = vi.spyOn(
          store,
          flag === "favorite" ? "setFavorites" : "setTrashed"
        )
        const response = await app.request(`/api/media/items/${flag}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ids: [...ids, ids[0], encodeId(path.join(dir, "outside.jpg"))],
            [flag === "favorite" ? "favorite" : "trashed"]: true,
          }),
        })
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({
          updatedIds: ids,
          [flag === "favorite" ? "favorite" : "trashed"]: true,
        })
        expect(write).toHaveBeenCalledTimes(1)
        expect(
          flag === "favorite"
            ? store.listFavoritePaths().size
            : store.listTrashPaths().size
        ).toBe(1200)
        const clear = flag === "favorite" ? setMediaFavorites : setMediaTrashed
        expect(clear(store, ids, false).updatedIds).toEqual(ids)
        expect(
          flag === "favorite"
            ? store.listFavoritePaths().size
            : store.listTrashPaths().size
        ).toBe(0)
      } finally {
        store.close()
      }
    }
  )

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
