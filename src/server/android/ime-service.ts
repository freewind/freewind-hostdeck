import { PublicOperationError } from "@server/common/public-error"
import type {
  AndroidImeActionResponse,
  AndroidImeInputBody,
  AndroidImeStatus,
  AndroidImeStatusQuery,
  AndroidImeSwitchBody,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"

const ANDROID_AGENT_DEFAULT_PORT = 51510
const IME_REQUEST_TIMEOUT_MS = 8_000

/** 从 `IP:PORT` 形态的 ADB 序列号推导同机 HostDeck Android Agent 地址。 */
export const deriveAndroidAgentUrl = (serial: string): string | null => {
  const match = serial.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/)
  return match ? `http://${match[1]}:${ANDROID_AGENT_DEFAULT_PORT}` : null
}

/** 校验并解析目标 Android Agent 根地址（显式 agentUrl 优先，否则按 IP:PORT 序列号推导）。 */
export const resolveAndroidAgentUrl = (target: {
  serial?: string
  agentUrl?: string
}): string => {
  const explicit = target.agentUrl?.trim()
  if (explicit) {
    let parsed: URL
    try {
      parsed = new URL(explicit)
    } catch {
      throw new PublicOperationError(400, `agentUrl 格式不合法：${explicit}`)
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new PublicOperationError(
        400,
        `agentUrl 仅支持 http/https 协议：${explicit}`
      )
    }
    return explicit.replace(/\/+$/, "")
  }
  const serial = target.serial?.trim()
  if (!serial) {
    throw new PublicOperationError(
      400,
      "请提供目标设备的 serial（IP:端口）或 agentUrl"
    )
  }
  const derived = deriveAndroidAgentUrl(serial)
  if (!derived) {
    throw new PublicOperationError(
      409,
      `设备 ${serial} 不是局域网 IP 连接，无法推导 HostDeck Android Agent 地址；请改用无线 ADB（IP:端口）或传入 agentUrl`
    )
  }
  return derived
}

const requestAndroidAgent = async <T>(
  baseUrl: string,
  path: string,
  init: RequestInit
): Promise<T> => {
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(IME_REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(
      409,
      `无法连接 Android Agent（${baseUrl}）：${detail}`
    )
  }

  let data: unknown = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    const serverMessage =
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : `Android Agent 请求失败（HTTP ${response.status}）`
    const status =
      response.status === 400 ||
      response.status === 403 ||
      response.status === 404 ||
      response.status === 409
        ? response.status
        : 409
    throw new PublicOperationError(status, serverMessage)
  }
  return data as T
}

export const readAndroidImeStatus = async (
  query: AndroidImeStatusQuery
): Promise<AndroidImeStatus> => {
  const baseUrl = resolveAndroidAgentUrl(query)
  return requestAndroidAgent<AndroidImeStatus>(
    baseUrl,
    ApiPath.androidAgentImeStatus,
    { method: "GET" }
  )
}

export const switchAndroidIme = async (
  body: AndroidImeSwitchBody
): Promise<AndroidImeActionResponse> => {
  const baseUrl = resolveAndroidAgentUrl(body)
  return requestAndroidAgent<AndroidImeActionResponse>(
    baseUrl,
    ApiPath.androidAgentImeSwitch,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: body.action }),
    }
  )
}

export const sendAndroidImeInput = async (
  body: AndroidImeInputBody
): Promise<AndroidImeActionResponse> => {
  const baseUrl = resolveAndroidAgentUrl(body)
  const { serial: _serial, agentUrl: _agentUrl, ...payload } = body
  return requestAndroidAgent<AndroidImeActionResponse>(
    baseUrl,
    ApiPath.androidAgentImeInput,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  )
}
