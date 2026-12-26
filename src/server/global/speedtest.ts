import { createDomainApp } from "@server/common/hono"
import {
  type FetchHostWithRelayOptions,
  fetchHostWithRelay,
  getCachedRelayOrigin,
} from "@server/hosts/relay"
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
  hostStore: HostStore,
  targetHost: string,
  targetPort: number,
  pingCount: number,
  signal?: AbortSignal
): Promise<{ samples: number[]; relayOrigin: string | null }> => {
  const url = buildProxyTargetUrl(targetHost, targetPort, ApiPath.health)
  const hadCachedRelay = getCachedRelayOrigin(new URL(url).origin) !== null
  const samples: number[] = []
  let relayOrigin: string | null = null
  let remaining = pingCount
  let usedProbe = false

  while (remaining > 0) {
    if (signal?.aborted) break
    const started = performance.now()
    try {
      const result = await fetchHostWithRelay(hostStore, url, {
        method: "GET",
        timeoutMs: PING_TIMEOUT_MS,
        signal,
        ...(relayOrigin ? { forceRelayOrigin: relayOrigin } : {}),
      })
      await result.response.arrayBuffer()
      if (!result.response.ok) {
        remaining -= 1
        continue
      }
      if (!usedProbe && !hadCachedRelay && result.relayOrigin) {
        // 首次直连失败回退中转时包含了探测超时，丢弃该样本并用已发现中转重测真实延迟
        usedProbe = true
        relayOrigin = result.relayOrigin
        continue
      }
      usedProbe = true
      relayOrigin = result.relayOrigin
      samples.push(Math.round((performance.now() - started) * 10) / 10)
    } catch {
      if (signal?.aborted) break
      // 单次丢包/超时忽略，全部失败时返回空数组
    }
    remaining -= 1
  }
  return { samples, relayOrigin }
}

const measureDownload = async (
  hostStore: HostStore,
  targetHost: string,
  targetPort: number,
  bytes: number,
  relayOrigin: string | null,
  signal?: AbortSignal
): Promise<SpeedtestTransfer> => {
  const url = buildProxyTargetUrl(
    targetHost,
    targetPort,
    `${ApiPath.speedtestDownload}?bytes=${bytes}`
  )
  const started = performance.now()
  const { response: res } = await fetchHostWithRelay(hostStore, url, {
    method: "GET",
    timeoutMs: TRANSFER_TIMEOUT_MS,
    signal,
    ...(relayOrigin ? { forceRelayOrigin: relayOrigin } : {}),
  })
  if (res.status === 404) {
    throw new Error("目标主机版本较旧，不支持下载测速接口")
  }
  if (!res.ok || !res.body) {
    throw new Error(`下载测速接口返回 HTTP ${res.status}`)
  }
  const reader = res.body.getReader()
  let received = 0
  while (true) {
    if (signal?.aborted) {
      void reader.cancel().catch(() => {})
      throw new DOMException("测速已取消", "AbortError")
    }
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
  }
  return calcTransfer(received, performance.now() - started)
}

const measureUpload = async (
  hostStore: HostStore,
  targetHost: string,
  targetPort: number,
  bytes: number,
  relayOrigin: string | null,
  signal?: AbortSignal
): Promise<SpeedtestTransfer> => {
  const url = buildProxyTargetUrl(
    targetHost,
    targetPort,
    ApiPath.speedtestUpload
  )
  const started = performance.now()
  const init: FetchHostWithRelayOptions & { duplex: "half" } = {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(bytes),
    },
    body: createPayloadStream(bytes),
    duplex: "half",
    timeoutMs: TRANSFER_TIMEOUT_MS,
    signal,
    ...(relayOrigin ? { forceRelayOrigin: relayOrigin } : {}),
  }
  const { response: res } = await fetchHostWithRelay(hostStore, url, init)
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
}

const runDirectSpeedtest = async (
  hostStore: HostStore,
  params: {
    sourceHostId: string
    sourceName: string
    targetHostId: string
    targetName: string
    targetHost: string
    targetPort: number
    bytes: number
    pingCount: number
    pingOnly: boolean
    signal?: AbortSignal
  }
): Promise<GlobalSpeedtestResult> => {
  const testedAt = Date.now()
  const targetAddress = `${params.targetHost}:${params.targetPort}`
  const { samples: pingSamplesMs, relayOrigin } = await measureHttpPing(
    hostStore,
    params.targetHost,
    params.targetPort,
    params.pingCount,
    params.signal
  )
  const pingMinMs = pingSamplesMs.length > 0 ? Math.min(...pingSamplesMs) : null
  const pingMaxMs = pingSamplesMs.length > 0 ? Math.max(...pingSamplesMs) : null
  const pingAvgMs =
    pingSamplesMs.length > 0
      ? Math.round(
          (pingSamplesMs.reduce((a, b) => a + b, 0) / pingSamplesMs.length) * 10
        ) / 10
      : null

  if (params.signal?.aborted) {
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
      error: "测速已取消",
    }
  }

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
      hostStore,
      params.targetHost,
      params.targetPort,
      params.bytes,
      relayOrigin,
      params.signal
    )
  } catch (error) {
    if (params.signal?.aborted) {
      errors.push("测速已取消")
    } else {
      errors.push(`下载失败：${formatError(error)}`)
    }
  }

  if (!params.signal?.aborted) {
    try {
      upload = await measureUpload(
        hostStore,
        params.targetHost,
        params.targetPort,
        params.bytes,
        relayOrigin,
        params.signal
      )
    } catch (error) {
      if (params.signal?.aborted) {
        errors.push("测速已取消")
      } else {
        errors.push(`上传失败：${formatError(error)}`)
      }
    }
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
export const createSpeedtestApp = (hostStore: HostStore) => {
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
      const result = await runDirectSpeedtest(hostStore, {
        sourceHostId: payload.sourceHostId ?? LOCAL_HOST_ID,
        sourceName: payload.sourceName ?? "remote",
        targetHostId: payload.targetHostId ?? "target",
        targetName: payload.targetName ?? payload.targetHost,
        targetHost: payload.targetHost,
        targetPort: payload.targetPort,
        bytes: clampBytes(payload.bytes),
        pingCount: Math.max(1, Math.min(20, payload.pingCount ?? 5)),
        pingOnly: payload.pingOnly === true,
        signal: c.req.raw.signal,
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
  body: GlobalSpeedtestBody,
  signal?: AbortSignal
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
    const data = await runDirectSpeedtest(hostStore, {
      sourceHostId: LOCAL_HOST_ID,
      sourceName: local.displayName,
      targetHostId: target.id,
      targetName: target.name,
      targetHost: target.host,
      targetPort: target.port,
      bytes: body.bytes,
      pingCount: body.pingCount,
      pingOnly: body.pingOnly,
      signal,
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
  const sourceOrigin = new URL(url).origin
  let forceRelayOrigin = getCachedRelayOrigin(sourceOrigin) ?? undefined
  if (!forceRelayOrigin) {
    // 无缓存时先用幂等 /api/health 探测是否需走 1 跳中转，避免 POST 直连超时后不能安全重试
    try {
      const probe = await fetchHostWithRelay(
        hostStore,
        buildProxyTargetUrl(source.host, source.port, ApiPath.health),
        { method: "GET", timeoutMs: PING_TIMEOUT_MS, signal }
      )
      void probe.response.body?.cancel().catch(() => {})
      if (probe.relayOrigin) {
        forceRelayOrigin = probe.relayOrigin
      }
    } catch {
      if (signal?.aborted) {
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
            error: "测速已取消",
          },
        }
      }
      // 探测失败仍按原路径请求，由下方错误分支返回原因
    }
  }
  try {
    const { response: res } = await fetchHostWithRelay(hostStore, url, {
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
      timeoutMs: REMOTE_RUN_TIMEOUT_MS,
      signal,
      ...(forceRelayOrigin ? { forceRelayOrigin } : {}),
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
  }
}
