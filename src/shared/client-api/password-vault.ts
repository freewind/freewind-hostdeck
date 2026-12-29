import type {
  PasswordVaultMeta,
  PasswordVaultPutResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import {
  ApiRequestError,
  assertWriteOnline,
  createDomainClient,
  loggedFetch,
  readApiResult,
  unwrap,
  unwrapResponse,
} from "./client"
import { resolveTargetApiPath } from "./host-target"
import { beginWrite } from "./write-activity"

const PASSWORD_VAULT_WAIT_MS = 60_000
const DEFAULT_VAULT_FILE_NAME = "freewind-password-vault.enc"

const passwordVaultApi = createDomainClient<"passwordVault">()

/** 查询当前激活主机（或指定主机）上密文文件的元信息。 */
export const fetchPasswordVaultMeta = async (options?: {
  signal?: AbortSignal
  hostId?: string
}): Promise<PasswordVaultMeta> => {
  const client = options?.hostId
    ? createDomainClient<"passwordVault">(options.hostId)
    : passwordVaultApi
  return unwrapResponse<PasswordVaultMeta>(
    await client.api["password-vault"].meta.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )
}

/** 构造经当前激活主机（或指定主机）代理路由的密文下载链接。 */
export const downloadPasswordVaultUrl = (hostId?: string): string =>
  resolveTargetApiPath(ApiPath.passwordVault, hostId)

const normalizeIfMatchHeader = (
  ifMatch?: string | null
): string | undefined => {
  if (!ifMatch) return undefined
  const trimmed = ifMatch.trim()
  if (!trimmed) return undefined
  if (trimmed === "none" || trimmed === "*") return trimmed
  const clean = trimmed.replace(/^W\//, "").replace(/^"|"$/g, "")
  return clean ? `"${clean}"` : undefined
}

/** 下载密文文件原文，并携带响应 ETag 与更新时间。 */
export const downloadPasswordVault = async (options?: {
  signal?: AbortSignal
  hostId?: string
}): Promise<{
  blob: Blob
  fileName: string
  etag: string | null
  updatedAt: string | null
}> => {
  const response = await loggedFetch(
    downloadPasswordVaultUrl(options?.hostId),
    {
      credentials: "same-origin",
      signal: options?.signal,
    },
    {
      skipSlowLog: true,
      hostId: options?.hostId,
      rawPath: ApiPath.passwordVault,
    }
  )
  if (!response.ok) {
    const result = await readApiResult(response)
    unwrap(result)
  }
  const blob = await response.blob()
  const rawEtag = response.headers.get("etag")
  const etag = rawEtag
    ? rawEtag.replace(/^W\//, "").replace(/^"|"$/g, "")
    : null
  return {
    blob,
    fileName: DEFAULT_VAULT_FILE_NAME,
    etag,
    updatedAt: response.headers.get("x-vault-updated-at"),
  }
}

/**
 * 上传并覆盖密文文件（传输例外，raw JSON body）：
 * - 携带 `If-Match`（旧 ETag 或 `"none"`）做乐观锁防误覆盖；
 * - 400 表示格式不合法（拒绝明文），409 表示远程版本已变化（响应体含最新 etag）；
 * - 超时或断连时标记 `resultUnknown = true`，不自动重试。
 */
export const uploadPasswordVault = async (
  fileOrText: Blob | string,
  ifMatch?: string | null,
  options?: { signal?: AbortSignal; hostId?: string }
): Promise<PasswordVaultPutResponse> => {
  assertWriteOnline()
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
  })
  const formattedIfMatch = normalizeIfMatchHeader(ifMatch)
  if (formattedIfMatch) {
    headers.set("If-Match", formattedIfMatch)
  }

  const body =
    typeof fileOrText === "string" ? fileOrText : await fileOrText.text()

  const endWrite = beginWrite()
  try {
    const timeoutSignal = AbortSignal.timeout(PASSWORD_VAULT_WAIT_MS)
    const signal = options?.signal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal

    let response: Response
    const targetUrl = resolveTargetApiPath(
      ApiPath.passwordVault,
      options?.hostId
    )
    try {
      response = await loggedFetch(
        targetUrl,
        {
          method: "PUT",
          headers,
          body,
          credentials: "same-origin",
          signal,
        },
        {
          skipSlowLog: true,
          hostId: options?.hostId,
          rawPath: ApiPath.passwordVault,
        }
      )
    } catch (error) {
      const exceeded =
        timeoutSignal.aborted ||
        (error instanceof Error && error.name === "TimeoutError")
      throw new ApiRequestError(
        exceeded
          ? "等待上传响应超时，结果未知，请刷新核实"
          : "上传中断，结果未知，请刷新核实",
        null,
        undefined,
        error,
        true,
        null,
        targetUrl,
        "PUT"
      )
    }

    return unwrap<PasswordVaultPutResponse>(await readApiResult(response))
  } finally {
    endWrite()
  }
}
