import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { type AppHono, createDomainApp } from "@server/common/hono"
import { DATA_DIR } from "@server/env"
import { passwordVaultRoutes } from "@shared/api-contract/routes/password-vault"
import type { PasswordVaultMeta } from "@shared/api-contract/schemas/password-vault"
import { ApiPath } from "@shared/api-path"

export const PASSWORD_VAULT_FILE_NAME = "freewind-password-vault.enc"
export const ENCRYPTED_VAULT_FORMAT_ID = "freewind-password-encrypted-vault"

export const resolvePasswordVaultFile = (override?: string): string =>
  path.resolve(
    override ??
      process.env.HOSTDECK_PASSWORD_VAULT_FILE ??
      path.join(DATA_DIR, PASSWORD_VAULT_FILE_NAME)
  )

export const sha256Hex = (data: Buffer): string =>
  createHash("sha256").update(data).digest("hex")

export const normalizeIfMatch = (header: string | undefined): string | null => {
  if (!header) return null
  const trimmed = header.trim()
  if (!trimmed) return null
  return trimmed.replace(/^W\//, "").replace(/^"|"$/g, "")
}

export const isValidEncryptedVault = (raw: Buffer): boolean => {
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as {
      format?: unknown
      version?: unknown
      payload?: unknown
    }
    return (
      parsed !== null &&
      typeof parsed === "object" &&
      parsed.format === ENCRYPTED_VAULT_FORMAT_ID &&
      parsed.version === 1 &&
      typeof parsed.payload === "object" &&
      parsed.payload !== null
    )
  } catch {
    return false
  }
}

export const readPasswordVaultMeta = (filePath: string): PasswordVaultMeta => {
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

export const readPasswordVaultRaw = (
  filePath: string
): { buf: Buffer; etag: string; size: number; updatedAt: string } | null => {
  if (!fs.existsSync(filePath)) return null
  const buf = fs.readFileSync(filePath)
  const stat = fs.statSync(filePath)
  return {
    buf,
    etag: sha256Hex(buf),
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
  }
}

const writeVaultAtomic = (filePath: string, data: Buffer): boolean => {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const hadExisting = fs.existsSync(filePath)
  if (hadExisting) {
    fs.copyFileSync(filePath, `${filePath}.bak`)
    fs.chmodSync(`${filePath}.bak`, 0o600)
  }
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${randomUUID()}.tmp`
  )
  fs.writeFileSync(tmpPath, data, { mode: 0o600 })
  fs.renameSync(tmpPath, filePath)
  return hadExisting
}

export type PasswordVaultWriteResult =
  | {
      ok: true
      fileName: string
      etag: string
      previousEtag: string | null
      backedUp: boolean
      size: number
      updatedAt: string
    }
  | {
      ok: false
      status: 400 | 409
      message: string
      etag?: string | null
    }

/** 校验格式与 If-Match 乐观锁后，原子写入密文并保留旧版 .bak 备份。 */
export const writePasswordVaultWithIfMatch = (
  filePath: string,
  raw: Buffer,
  ifMatchHeader: string | undefined
): PasswordVaultWriteResult => {
  if (raw.length === 0) {
    return { ok: false, status: 400, message: "请求体不能为空" }
  }
  if (!isValidEncryptedVault(raw)) {
    return {
      ok: false,
      status: 400,
      message: `仅接受加密后的 ${PASSWORD_VAULT_FILE_NAME}（format=${ENCRYPTED_VAULT_FORMAT_ID}）`,
    }
  }

  const ifMatch = normalizeIfMatch(ifMatchHeader)
  const currentExists = fs.existsSync(filePath)
  const currentEtag = currentExists
    ? sha256Hex(fs.readFileSync(filePath))
    : null

  if (currentExists && ifMatch === null) {
    return {
      ok: false,
      status: 409,
      message:
        "远程已存在加密密码库文件，必须携带 If-Match ETag；日常多端同步请使用 Freewind Password App 的双向同步",
      etag: currentEtag,
    }
  }

  if (ifMatch !== null) {
    if (ifMatch === "none" && currentExists) {
      return {
        ok: false,
        status: 409,
        message: "远程已存在密码库文件，请先读取最新 ETag 或执行双向同步",
        etag: currentEtag,
      }
    }
    if (ifMatch !== "none" && ifMatch !== "*" && ifMatch !== currentEtag) {
      return {
        ok: false,
        status: 409,
        message: "远程密码库已更新，请先拉取合并或执行双向同步",
        etag: currentEtag,
      }
    }
  }

  const backedUp = writeVaultAtomic(filePath, raw)
  const stat = fs.statSync(filePath)
  const etag = sha256Hex(raw)
  return {
    ok: true,
    fileName: path.basename(filePath),
    etag,
    previousEtag: currentEtag,
    backedUp,
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
  }
}

export const createPasswordVaultApp = (filePathOverride?: string) =>
  createDomainApp().openapi(passwordVaultRoutes.passwordVaultMeta, (c) => {
    const filePath = resolvePasswordVaultFile(filePathOverride)
    return c.json(readPasswordVaultMeta(filePath), 200)
  })

export const registerPasswordVaultEndpoints = (
  app: AppHono,
  filePathOverride?: string
) => {
  app.get(ApiPath.passwordVault, (c) => {
    const filePath = resolvePasswordVaultFile(filePathOverride)
    const raw = readPasswordVaultRaw(filePath)
    if (!raw) {
      return c.json({ message: "尚未上传加密密码库文件" }, 404)
    }
    return new Response(new Uint8Array(raw.buf), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ETag: `"${raw.etag}"`,
        "X-Vault-Updated-At": raw.updatedAt,
        "Cache-Control": "no-store",
      },
    })
  })

  app.put(ApiPath.passwordVault, async (c) => {
    const filePath = resolvePasswordVaultFile(filePathOverride)
    const raw = Buffer.from(await c.req.arrayBuffer())
    const result = writePasswordVaultWithIfMatch(
      filePath,
      raw,
      c.req.header("if-match")
    )
    if (!result.ok) {
      if (result.status === 409) {
        return c.json(
          { message: result.message, etag: result.etag ?? null },
          409
        )
      }
      return c.json({ message: result.message }, 400)
    }
    c.header("ETag", `"${result.etag}"`)
    return c.json(
      {
        fileName: result.fileName,
        etag: result.etag,
        size: result.size,
        updatedAt: result.updatedAt,
      },
      200
    )
  })
}
