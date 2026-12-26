import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { type AppHono, createDomainApp } from "@server/common/hono"
import { DATA_DIR } from "@server/env"
import { passwordVaultRoutes } from "@shared/api-contract/routes/password-vault"
import type { PasswordVaultMeta } from "@shared/api-contract/schemas/password-vault"
import { ApiPath } from "@shared/api-path"

export const PASSWORD_VAULT_FILE_NAME = "freewind-password-vault.enc"
const ENCRYPTED_FORMAT_ID = "freewind-password-encrypted-vault"

const resolveVaultFile = (override?: string): string =>
  path.resolve(
    override ??
      process.env.HOSTDECK_PASSWORD_VAULT_FILE ??
      path.join(DATA_DIR, PASSWORD_VAULT_FILE_NAME)
  )

const sha256Hex = (data: Buffer): string =>
  createHash("sha256").update(data).digest("hex")

const normalizeIfMatch = (header: string | undefined): string | null => {
  if (!header) return null
  const trimmed = header.trim()
  if (!trimmed) return null
  return trimmed.replace(/^W\//, "").replace(/^"|"$/g, "")
}

const isValidEncryptedVault = (raw: Buffer): boolean => {
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as {
      format?: unknown
      version?: unknown
      payload?: unknown
    }
    return (
      parsed !== null &&
      typeof parsed === "object" &&
      parsed.format === ENCRYPTED_FORMAT_ID &&
      parsed.version === 1 &&
      typeof parsed.payload === "object" &&
      parsed.payload !== null
    )
  } catch {
    return false
  }
}

const readVaultMeta = (filePath: string): PasswordVaultMeta => {
  if (!fs.existsSync(filePath)) {
    return {
      exists: false,
      fileName: path.basename(filePath),
      etag: null,
      size: 0,
      updatedAt: null,
    }
  }
  const stat = fs.statSync(filePath)
  const buf = fs.readFileSync(filePath)
  return {
    exists: true,
    fileName: path.basename(filePath),
    etag: sha256Hex(buf),
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
  }
}

const writeVaultAtomic = (filePath: string, data: Buffer): void => {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  if (fs.existsSync(filePath)) {
    fs.copyFileSync(filePath, `${filePath}.bak`)
    fs.chmodSync(`${filePath}.bak`, 0o600)
  }
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${randomUUID()}.tmp`
  )
  fs.writeFileSync(tmpPath, data, { mode: 0o600 })
  fs.renameSync(tmpPath, filePath)
}

export const createPasswordVaultApp = (filePathOverride?: string) =>
  createDomainApp().openapi(passwordVaultRoutes.passwordVaultMeta, (c) => {
    const filePath = resolveVaultFile(filePathOverride)
    return c.json(readVaultMeta(filePath), 200)
  })

export const registerPasswordVaultEndpoints = (
  app: AppHono,
  filePathOverride?: string
) => {
  app.get(ApiPath.passwordVault, (c) => {
    const filePath = resolveVaultFile(filePathOverride)
    if (!fs.existsSync(filePath)) {
      return c.json({ message: "尚未上传加密密码库文件" }, 404)
    }
    const buf = fs.readFileSync(filePath)
    const etag = sha256Hex(buf)
    const stat = fs.statSync(filePath)
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ETag: `"${etag}"`,
        "X-Vault-Updated-At": stat.mtime.toISOString(),
        "Cache-Control": "no-store",
      },
    })
  })

  app.put(ApiPath.passwordVault, async (c) => {
    const filePath = resolveVaultFile(filePathOverride)
    const raw = Buffer.from(await c.req.arrayBuffer())
    if (raw.length === 0) {
      return c.json({ message: "请求体不能为空" }, 400)
    }
    if (!isValidEncryptedVault(raw)) {
      return c.json(
        {
          message: `仅接受加密后的 ${PASSWORD_VAULT_FILE_NAME}（format=${ENCRYPTED_FORMAT_ID}）`,
        },
        400
      )
    }

    const ifMatch = normalizeIfMatch(c.req.header("if-match"))
    const currentExists = fs.existsSync(filePath)
    const currentEtag = currentExists
      ? sha256Hex(fs.readFileSync(filePath))
      : null

    if (ifMatch !== null) {
      if (ifMatch === "none" && currentExists) {
        return c.json(
          { message: "远程已存在密码库文件，请先拉取合并", etag: currentEtag },
          409
        )
      }
      if (ifMatch !== "none" && ifMatch !== "*" && ifMatch !== currentEtag) {
        return c.json(
          { message: "远程密码库已更新，请先拉取合并", etag: currentEtag },
          409
        )
      }
    }

    writeVaultAtomic(filePath, raw)
    const stat = fs.statSync(filePath)
    const etag = sha256Hex(raw)
    c.header("ETag", `"${etag}"`)
    return c.json(
      {
        fileName: path.basename(filePath),
        etag,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
      },
      200
    )
  })
}
