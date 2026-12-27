import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createDomainApp } from "@server/common/hono"
import { afterEach, describe, expect, it } from "vitest"
import {
  createPasswordVaultApp,
  PASSWORD_VAULT_FILE_NAME,
  registerPasswordVaultEndpoints,
} from "./handlers"

const sampleEncrypted = (marker: string) =>
  JSON.stringify({
    format: "freewind-password-encrypted-vault",
    version: 1,
    kdf: {
      algorithm: "argon2id",
      mem_kib: 65536,
      iterations: 3,
      parallelism: 1,
      salt: "c2FsdHNhbHRzYWx0",
    },
    cipher: "xchacha20-poly1305",
    wrapped_dek_by_password: { nonce: "n1", ciphertext: "c1" },
    wrapped_dek_by_recovery: { nonce: "n2", ciphertext: "c2" },
    payload: { nonce: "n3", ciphertext: marker },
  })

describe("password-vault endpoints", () => {
  const dirs: string[] = []

  const setup = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-pwv-"))
    dirs.push(dir)
    const file = path.join(dir, PASSWORD_VAULT_FILE_NAME)
    const app = createDomainApp()
    app.route("/", createPasswordVaultApp(file))
    registerPasswordVaultEndpoints(app, file)
    return { dir, file, app }
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("handles missing file, upload, meta, download, backup, and optimistic locking", async () => {
    const { file, app } = setup()

    // 初始不存在
    const meta0 = await app.request("/api/password-vault/meta")
    expect(meta0.status).toBe(200)
    expect(await meta0.json()).toEqual({
      exists: false,
      fileName: PASSWORD_VAULT_FILE_NAME,
      etag: null,
      size: 0,
      updatedAt: null,
    })

    const get0 = await app.request("/api/password-vault")
    expect(get0.status).toBe(404)

    // 拒绝明文或非法文件
    const badPut = await app.request("/api/password-vault", {
      method: "PUT",
      body: JSON.stringify({ version: 1, entries: [] }),
    })
    expect(badPut.status).toBe(400)

    // 首次上传（带 If-Match: none）
    const v1 = sampleEncrypted("payload-v1")
    const put1 = await app.request("/api/password-vault", {
      method: "PUT",
      headers: { "If-Match": "none" },
      body: v1,
    })
    expect(put1.status).toBe(200)
    const put1Body = (await put1.json()) as { etag: string; fileName: string }
    expect(put1Body.fileName).toBe(PASSWORD_VAULT_FILE_NAME)
    expect(fs.existsSync(file)).toBe(true)

    // 重复 If-Match: none 应 409 冲突
    const conflictNone = await app.request("/api/password-vault", {
      method: "PUT",
      headers: { "If-Match": "none" },
      body: sampleEncrypted("payload-v2"),
    })
    expect(conflictNone.status).toBe(409)

    // 已有文件时省略 If-Match 应 409 拒绝无条件覆盖
    const conflictMissing = await app.request("/api/password-vault", {
      method: "PUT",
      body: sampleEncrypted("payload-v2"),
    })
    expect(conflictMissing.status).toBe(409)

    // 过期 ETag 应 409
    const conflictOld = await app.request("/api/password-vault", {
      method: "PUT",
      headers: { "If-Match": `"deadbeef"` },
      body: sampleEncrypted("payload-v2"),
    })
    expect(conflictOld.status).toBe(409)

    // 正确 ETag 更新成功并保留 .bak 备份
    const v2 = sampleEncrypted("payload-v2")
    const put2 = await app.request("/api/password-vault", {
      method: "PUT",
      headers: { "If-Match": `"${put1Body.etag}"` },
      body: v2,
    })
    expect(put2.status).toBe(200)
    expect(fs.readFileSync(`${file}.bak`, "utf8")).toBe(v1)

    // 下载校验 ETag 与内容
    const get2 = await app.request("/api/password-vault")
    expect(get2.status).toBe(200)
    expect(await get2.text()).toBe(v2)
    expect(get2.headers.get("etag")).toBe(put2.headers.get("etag"))
  })
})
