import { createDomainApp } from "@server/common/hono"
import type { HostStore } from "@server/hosts/store"
import type {
  GlobalSpeedtestBody,
  GlobalSpeedtestResult,
  SpeedtestTransfer,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const CHUNK_SIZE = 64 * 1024
const REUSABLE_CHUNK = new Uint8Array(CHUNK_SIZE)
const MIN_BYTES = 1024 * 1024
const MAX_BYTES = 512 * 1024 * 1024
const DEFAULT_BYTES = 100 * 1024 * 1024
const TRANSFER_TIMEOUT_MS = 120_000
const PING_TIMEOUT_MS = 5_000
const REMOTE_RUN_TIMEOUT_MS = 260_000

const clampBytes = (raw: number | undefined): number => {
  if (!Number.isFinite(raw)) return DEFAULT_BYTES
  return Math.max(MIN_BYTES, Math.min(MAX_BYTES, Math.floor(raw as number)))
}

const calcTransfer = (bytes: number, durationMs: number): SpeedtestTransfer => {
  const safeMs = Math.max(1, durationMs)
  const seconds = safeMs / 1000
  return {
    bytes,
    durationMs: Math.round(safeMs),
    mbps: Math.round(((bytes * 8) / seconds / 1_000_000) * 100) / 100,
    mBytesPerSec: Math.round((bytes / (1024 * 1024) / seconds) * 100) / 100,
  }
}

const createPayloadStream = (
  totalBytes: number
): ReadableStream<Uint8Array> => {
  let remaining = totalBytes
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (remaining <= 0) {
        controller.close()
        return
      }
      const size = Math.min(CHUNK_SIZE, remaining)
      controller.enqueue(
        size === CHUNK_SIZE ? REUSABLE_CHUNK : REUSABLE_CHUNK.subarray(0, size)
      )
      remaining -= size
    },
  })
}

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "测速超时"
    }
    return error.message
  }
  return "测速失败"
}

const measureHttpPing = async (
  targetHost: string,
  targetPort: number,
  pingCount: number
): Promise<number[]> => {
  const url = buildProxyTargetUrl(targetHost, targetPort, ApiPath.health)
  const samples: number[] = []
  for (let i = 0; i < pingCount; i += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS)
    const started = performance.now()
    try {
      const res = await fetch(url, { method: "GET", signal: controller.signal })
      await res.arrayBuffer()
      if (res.ok) {
        samples.push(Math.round((performance.now() - started) * 10) / 10)
      }
    } catch {
      // 单次丢包/超时忽略，全部失败时返回空数组
    } finally {
      clearTimeout(timer)
    }
  }
  return samples
}

const measureDownload = async (
  targetHost: string,
  targetPort: number,
  bytes: number
): Promise<SpeedtestTransfer> => {
  const url = buildProxyTargetUrl(
    targetHost,
    targetPort,
    `${ApiPath.speedtestDownload}?bytes=${bytes}`
  )
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRANSFER_TIMEOUT_MS)
  const started = performance.now()
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal })
    if (res.status === 404) {
      throw new Error("目标主机版本较旧，不支持下载测速接口")
    }
    if (!res.ok || !res.body) {
      throw new Error(`下载测速接口返回 HTTP ${res.status}`)
    }
    const reader = res.body.getReader()
    let received = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
    }
    return calcTransfer(received, performance.now() - started)
  } finally {
    clearTimeout(timer)
  }
}

const measureUpload = async (
  targetHost: string,
  targetPort: number,
  bytes: number
): Promise<SpeedtestTransfer> => {
  const url = buildProxyTargetUrl(
    targetHost,
    targetPort,
    ApiPath.speedtestUpload
  )
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRANSFER_TIMEOUT_MS)
  const started = performance.now()
  try {
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bytes),
      },
      body: createPayloadStream(bytes),
      duplex: "half",
      signal: controller.signal,
    }
    const res = await fetch(url, init)
    if (res.status === 404) {
      throw new Error("目标主机版本较旧，不支持上传测速接口")
    }
    if (!res.ok) {
      throw new Error(`上传测速接口返回 HTTP ${res.status}`)
    }
    const data = (await res.json()) as { bytes?: number }
    const confirmedBytes =
      typeof data.bytes === "number" && data.bytes > 0 ? data.bytes : bytes
    return calcTransfer(confirmedBytes, performance.now() - started)
  } finally {
    clearTimeout(timer)
  }
}

const runDirectSpeedtest = async (params: {
  sourceHostId: string
  sourceName: string
  targetHostId: string
  targetName: string
  targetHost: string
  targetPort: number
  bytes: number
  pingCount: number
  pingOnly: boolean
}): Promise<GlobalSpeedtestResult> => {
  const testedAt = Date.now()
  const targetAddress = `${params.targetHost}:${params.targetPort}`
  const pingSamplesMs = await measureHttpPing(
    params.targetHost,
    params.targetPort,
    params.pingCount
  )
  const pingMinMs = pingSamplesMs.length > 0 ? Math.min(...pingSamplesMs) : null
  const pingMaxMs = pingSamplesMs.length > 0 ? Math.max(...pingSamplesMs) : null
  const pingAvgMs =
    pingSamplesMs.length > 0
      ? Math.round(
          (pingSamplesMs.reduce((a, b) => a + b, 0) / pingSamplesMs.length) * 10
        ) / 10
      : null

  if (pingSamplesMs.length === 0) {
    return {
      testedAt,
      sourceHostId: params.sourceHostId,
      sourceName: params.sourceName,
      targetHostId: params.targetHostId,
      targetName: params.targetName,
      targetAddress,
      pingSamplesMs: [],
      pingMinMs: null,
      pingAvgMs: null,
      pingMaxMs: null,
      download: null,
      upload: null,
      error: "目标主机 Ping 全部失败（不可达或超时）",
    }
  }

  if (params.pingOnly) {
    return {
      testedAt,
      sourceHostId: params.sourceHostId,
      sourceName: params.sourceName,
      targetHostId: params.targetHostId,
      targetName: params.targetName,
      targetAddress,
      pingSamplesMs,
      pingMinMs,
      pingAvgMs,
      pingMaxMs,
      download: null,
      upload: null,
      error: null,
    }
  }

  const errors: string[] = []
  let download: SpeedtestTransfer | null = null
  let upload: SpeedtestTransfer | null = null

  try {
    download = await measureDownload(
      params.targetHost,
      params.targetPort,
      params.bytes
    )
  } catch (error) {
    errors.push(`下载失败：${formatError(error)}`)
  }

  try {
    upload = await measureUpload(
      params.targetHost,
      params.targetPort,
      params.bytes
    )
  } catch (error) {
    errors.push(`上传失败：${formatError(error)}`)
  }

  return {
    testedAt,
    sourceHostId: params.sourceHostId,
    sourceName: params.sourceName,
    targetHostId: params.targetHostId,
    targetName: params.targetName,
    targetAddress,
    pingSamplesMs,
    pingMinMs,
    pingAvgMs,
    pingMaxMs,
    download,
    upload,
    error: errors.length > 0 ? errors.join("；") : null,
  }
}

/** 挂在每个 HostDeck 节点上的流式测速端点（无磁盘 IO、不占用大块内存）。 */
export const createSpeedtestApp = () => {
  const app = createDomainApp()

  app.get(ApiPath.speedtestDownload, (c) => {
    const raw = Number(c.req.query("bytes"))
    const totalBytes = clampBytes(
      Number.isFinite(raw) && raw > 0 ? raw : undefined
    )
    return new Response(createPayloadStream(totalBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(totalBytes),
        "Cache-Control": "no-store",
      },
    })
  })

  app.post(ApiPath.speedtestUpload, async (c) => {
    const started = performance.now()
    let received = 0
    const body = c.req.raw.body
    if (body) {
      const reader = body.getReader()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
      }
    }
    return c.json(calcTransfer(received, performance.now() - started), 200)
  })

  app.post(ApiPath.speedtestRun, async (c) => {
    try {
      const payload = (await c.req.json()) as {
        sourceHostId?: string
        sourceName?: string
        targetHostId?: string
        targetName?: string
        targetHost: string
        targetPort: number
        bytes?: number
        pingCount?: number
        pingOnly?: boolean
      }
      if (!payload.targetHost || !Number.isInteger(payload.targetPort)) {
        return c.json({ message: "缺少目标主机地址或端口" }, 400)
      }
      const result = await runDirectSpeedtest({
        sourceHostId: payload.sourceHostId ?? LOCAL_HOST_ID,
        sourceName: payload.sourceName ?? "remote",
        targetHostId: payload.targetHostId ?? "target",
        targetName: payload.targetName ?? payload.targetHost,
        targetHost: payload.targetHost,
        targetPort: payload.targetPort,
        bytes: clampBytes(payload.bytes),
        pingCount: Math.max(1, Math.min(20, payload.pingCount ?? 5)),
        pingOnly: payload.pingOnly === true,
      })
      return c.json(result, 200)
    } catch (error) {
      return c.json({ message: formatError(error) }, 500)
    }
  })

  return app
}

export const executeGlobalSpeedtest = async (
  hostStore: HostStore,
  body: GlobalSpeedtestBody
): Promise<
  | { status: 200; data: GlobalSpeedtestResult }
  | { status: 400 | 404; message: string }
> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts()

  const target = remotes.find((h) => h.id === body.targetHostId)
  if (!target) {
    return { status: 404, message: "目标主机不存在" }
  }
  if (body.sourceHostId === body.targetHostId) {
    return { status: 400, message: "源主机与目标主机不能相同" }
  }

  if (body.sourceHostId === LOCAL_HOST_ID) {
    const data = await runDirectSpeedtest({
      sourceHostId: LOCAL_HOST_ID,
      sourceName: local.displayName,
      targetHostId: target.id,
      targetName: target.name,
      targetHost: target.host,
      targetPort: target.port,
      bytes: body.bytes,
      pingCount: body.pingCount,
      pingOnly: body.pingOnly,
    })
    return { status: 200, data }
  }

  const source = remotes.find((h) => h.id === body.sourceHostId)
  if (!source) {
    return { status: 404, message: "源主机不存在" }
  }

  const url = buildProxyTargetUrl(
    source.host,
    source.port,
    ApiPath.speedtestRun
  )
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_RUN_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceHostId: source.id,
        sourceName: source.name,
        targetHostId: target.id,
        targetName: target.name,
        targetHost: target.host,
        targetPort: target.port,
        bytes: body.bytes,
        pingCount: body.pingCount,
        pingOnly: body.pingOnly,
      }),
      signal: controller.signal,
    })
    if (res.status === 404) {
      return {
        status: 200,
        data: {
          testedAt: Date.now(),
          sourceHostId: source.id,
          sourceName: source.name,
          targetHostId: target.id,
          targetName: target.name,
          targetAddress: `${target.host}:${target.port}`,
          pingSamplesMs: [],
          pingMinMs: null,
          pingAvgMs: null,
          pingMaxMs: null,
          download: null,
          upload: null,
          error: "源主机 HostDeck 版本较旧，不支持代跑测速（请先升级该主机）",
        },
      }
    }
    if (!res.ok) {
      const errText = await res.text()
      return {
        status: 200,
        data: {
          testedAt: Date.now(),
          sourceHostId: source.id,
          sourceName: source.name,
          targetHostId: target.id,
          targetName: target.name,
          targetAddress: `${target.host}:${target.port}`,
          pingSamplesMs: [],
          pingMinMs: null,
          pingAvgMs: null,
          pingMaxMs: null,
          download: null,
          upload: null,
          error: `源主机返回 HTTP ${res.status}${errText ? `：${errText.slice(0, 120)}` : ""}`,
        },
      }
    }
    const data = (await res.json()) as GlobalSpeedtestResult
    return { status: 200, data }
  } catch (error) {
    return {
      status: 200,
      data: {
        testedAt: Date.now(),
        sourceHostId: source.id,
        sourceName: source.name,
        targetHostId: target.id,
        targetName: target.name,
        targetAddress: `${target.host}:${target.port}`,
        pingSamplesMs: [],
        pingMinMs: null,
        pingAvgMs: null,
        pingMaxMs: null,
        download: null,
        upload: null,
        error: `无法联系源主机：${formatError(error)}`,
      },
    }
  } finally {
    clearTimeout(timer)
  }
}
