import { createHash } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  buildArtifactRelativePath,
  resolveArtifactAbsPath,
  sanitizePathSegment,
} from "./storage"
import { StoreRepository } from "./store"

describe("store storage helpers", () => {
  it("sanitizes segments for vfat compatibility", () => {
    expect(sanitizePathSegment("Freewind App: 1.0+abc")).toBe(
      "Freewind-App-1.0-abc"
    )
    expect(
      buildArtifactRelativePath({
        appId: "freewind-launcher",
        platform: "darwin",
        arch: "arm64",
        version: "0.3.0+abc1234",
        buildCode: 42,
        filename: "Freewind Launcher.app.zip",
      })
    ).toBe(
      "freewind-launcher/darwin-arm64/42-0.3.0-abc1234-Freewind-Launcher.app.zip"
    )
  })

  it("rejects path traversal", () => {
    expect(() =>
      resolveArtifactAbsPath("/tmp/store-root", "../escape.apk")
    ).toThrow(/越界/)
  })
})

describe("store repository and HTTP endpoints", () => {
  let tmpDir: string
  let dbPath: string
  let storageDir: string
  let repo: StoreRepository

  beforeEach(async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "hostdeck-store-test-"))
    dbPath = path.join(tmpDir, "settings.sqlite3")
    storageDir = path.join(tmpDir, "artifacts")
    repo = new StoreRepository(dbPath)
  })

  afterEach(async () => {
    repo.close()
    await fsp.rm(tmpDir, { recursive: true, force: true })
  })

  it("rejects artifact upload when host is not configured as source", async () => {
    const app = createApp({ store: repo, initializeBusiness: false })
    const res = await app.request(
      "/api/store/apps/demo-app/artifacts?platform=android&arch=arm64&version=1.0.0&buildCode=1&filename=demo.apk&kind=android-apk",
      { method: "POST", body: "fake-apk-bytes" }
    )
    expect(res.status).toBe(409)
  })

  it("uploads, verifies sha256, downloads, and prunes old versions", async () => {
    repo.updateConfig({
      isSource: true,
      storageDir,
      keepVersions: 2,
    })
    const app = createApp({ store: repo, initializeBusiness: false })

    // 上传 3 个版本，应该只保留最新 2 个
    const payload = Buffer.from("hello-freewind-apk-binary-payload")
    const sha = createHash("sha256").update(payload).digest("hex")

    const badRes = await app.request(
      "/api/store/apps/demo-app/artifacts?platform=android&arch=arm64&version=1.0.0&buildCode=1&filename=demo.apk&kind=android-apk&sha256=deadbeef",
      { method: "POST", body: payload }
    )
    expect(badRes.status).toBe(400)

    let lastReleaseId = ""
    for (const buildCode of [1, 2, 3]) {
      const res = await app.request(
        `/api/store/apps/demo-app/artifacts?platform=android&arch=arm64&version=1.0.${buildCode}&buildCode=${buildCode}&filename=demo.apk&kind=android-apk&name=Demo%20App&packageName=com.freewind.demo&sha256=${sha}`,
        { method: "POST", body: payload }
      )
      expect(res.status).toBe(201)
      const body = (await res.json()) as {
        release: { id: string }
        pruned: number
      }
      lastReleaseId = body.release.id
      if (buildCode === 3) {
        expect(body.pruned).toBe(1)
      }
    }

    const catalogRes = await app.request("/api/store/catalog")
    expect(catalogRes.status).toBe(200)
    const catalog = (await catalogRes.json()) as {
      sourceMode: string
      apps: { id: string; releases: { buildCode: number }[] }[]
    }
    expect(catalog.sourceMode).toBe("local")
    expect(catalog.apps[0]?.releases.map((r) => r.buildCode)).toEqual([3, 2])

    const dlRes = await app.request(`/api/store/artifacts/${lastReleaseId}`)
    expect(dlRes.status).toBe(200)
    expect(dlRes.headers.get("x-store-sha256")).toBe(sha)
    expect(Buffer.from(await dlRes.arrayBuffer()).equals(payload)).toBe(true)

    const delRes = await app.request("/api/store/apps/demo-app", {
      method: "DELETE",
    })
    expect(delRes.status).toBe(200)
    expect(fs.existsSync(path.join(storageDir, "demo-app"))).toBe(true)
    const remainingFiles = await fsp.readdir(
      path.join(storageDir, "demo-app", "android-arm64")
    )
    expect(remainingFiles).toEqual([])
  })
})
