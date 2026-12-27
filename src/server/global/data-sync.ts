import {
  fetchHostWithRelay,
  fetchRemoteJsonWithRelay,
} from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import {
  applyIncomingSyncSnapshot,
  buildLocalSyncSnapshot,
  computeHostConfigDigest,
} from "@server/hosts/sync"
import {
  isValidEncryptedVault,
  PASSWORD_VAULT_FILE_NAME,
  readPasswordVaultMeta,
  readPasswordVaultRaw,
  resolvePasswordVaultFile,
  sha256Hex,
  writePasswordVaultWithIfMatch,
} from "@server/password-vault/handlers"
import type {
  GlobalDataSyncExecuteBody,
  GlobalDataSyncExecuteResult,
  GlobalDataSyncHostNode,
  GlobalDataSyncItem,
  GlobalDataSyncItemStatus,
  GlobalDataSyncResponse,
  GlobalDataSyncTargetResult,
  HostSyncSnapshot,
  PasswordVaultMeta,
  PasswordVaultPutResponse,
  PutHostSyncResponse,
} from "@shared/api-contract"
import { HostSyncSnapshotSchema } from "@shared/api-contract/schemas/hosts"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 15_000

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

const isNetworkFailure = (error: unknown): boolean => {
  if (!(error instanceof Error)) return true
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    error.name === "TypeError"
  )
}

const summarizeSyncStatus = (
  nodes: readonly GlobalDataSyncHostNode[]
): {
  status: GlobalDataSyncItemStatus
  recommendedSourceHostId: string | null
} => {
  const usable = nodes.filter((node) => node.reachable && node.supported)
  const existing = usable.filter((node) => node.exists && node.etag)
  if (existing.length === 0) {
    return { status: "empty", recommendedSourceHostId: null }
  }

  const distinctEtags = new Set(existing.map((node) => node.etag))
  const hasMissing = usable.some((node) => !node.exists)

  // 按 updatedAt 降序找最新时间戳；若同时间出现不同摘要分叉，不替用户擅自推荐
  const withTime = existing.map((node) => ({
    node,
    ms: node.updatedAt ? Date.parse(node.updatedAt) : Number.NaN,
  }))
  const maxMs = withTime.reduce(
    (max, item) => (Number.isFinite(item.ms) && item.ms > max ? item.ms : max),
    -1
  )
  const newest =
    maxMs >= 0
      ? withTime.filter((item) => item.ms === maxMs).map((item) => item.node)
      : existing
  const newestEtags = new Set(newest.map((node) => node.etag))
  const recommendedSourceHostId =
    newestEtags.size === 1 ? (newest[0]?.id ?? null) : null

  if (distinctEtags.size > 1) {
    return { status: "diverged", recommendedSourceHostId }
  }
  if (hasMissing) {
    return { status: "partial", recommendedSourceHostId }
  }
  return { status: "synced", recommendedSourceHostId }
}

const formatHostSnapshotSummary = (snapshot: HostSyncSnapshot): string => {
  const enabledCount = snapshot.hosts.filter((item) => item.enabled).length
  return `共 ${snapshot.hosts.length} 台主机（启用 ${enabledCount}）`
}

const hostSnapshotByteSize = (snapshot: HostSyncSnapshot): number =>
  Buffer.byteLength(
    JSON.stringify({ hosts: snapshot.hosts, hostOrder: snapshot.hostOrder })
  )

const fetchRemoteVaultMeta = async (
  hostStore: HostStore,
  host: {
    id: string
    name: string
    host: string
    port: number
    icon: string | null
    iconColor: string | null
  }
): Promise<GlobalDataSyncHostNode> => {
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
    icon: host.icon,
    iconColor: host.iconColor,
  }
  const url = buildProxyTargetUrl(
    host.host,
    host.port,
    ApiPath.passwordVaultMeta
  )
  try {
    const result = await fetchRemoteJsonWithRelay<PasswordVaultMeta>(
      hostStore,
      url,
      REMOTE_TIMEOUT_MS
    )
    if (result.data !== null) {
      return {
        ...base,
        reachable: true,
        supported: true,
        error: null,
        relayOrigin: result.relayOrigin,
        exists: result.data.exists,
        fileName: result.data.fileName,
        etag: result.data.etag,
        size: result.data.size,
        summary: null,
        updatedAt: result.data.updatedAt,
      }
    }
    return {
      ...base,
      reachable: true,
      supported: result.status !== 404,
      error:
        result.status === 404
          ? "未支持密码库同步接口（可能版本较旧）"
          : `HTTP ${result.status}`,
      relayOrigin: result.relayOrigin,
      exists: false,
      fileName: null,
      etag: null,
      size: 0,
      summary: null,
      updatedAt: null,
    }
  } catch (error) {
    return {
      ...base,
      reachable: !isNetworkFailure(error),
      supported: true,
      error: formatError(error),
      relayOrigin: null,
      exists: false,
      fileName: null,
      etag: null,
      size: 0,
      summary: null,
      updatedAt: null,
    }
  }
}

const fetchRemoteHostConfigNode = async (
  hostStore: HostStore,
  host: {
    id: string
    name: string
    host: string
    port: number
    icon: string | null
    iconColor: string | null
  }
): Promise<GlobalDataSyncHostNode> => {
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
    icon: host.icon,
    iconColor: host.iconColor,
  }
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.hostsSync)
  try {
    const result = await fetchRemoteJsonWithRelay<unknown>(
      hostStore,
      url,
      REMOTE_TIMEOUT_MS
    )
    if (result.data !== null) {
      const parsed = HostSyncSnapshotSchema.safeParse(result.data)
      if (!parsed.success) {
        return {
          ...base,
          reachable: true,
          supported: false,
          error: "远端主机同步快照格式过旧，请先升级该节点 HostDeck",
          relayOrigin: result.relayOrigin,
          exists: false,
          fileName: null,
          etag: null,
          size: 0,
          summary: null,
          updatedAt: null,
        }
      }
      const snapshot = parsed.data
      return {
        ...base,
        reachable: true,
        supported: true,
        error: null,
        relayOrigin: result.relayOrigin,
        exists: true,
        fileName: "host-config.json",
        etag: snapshot.digest,
        size: hostSnapshotByteSize(snapshot),
        summary: formatHostSnapshotSummary(snapshot),
        updatedAt: new Date(snapshot.updatedAt).toISOString(),
      }
    }
    return {
      ...base,
      reachable: true,
      supported: result.status !== 404,
      error:
        result.status === 404
          ? "未支持主机配置同步接口（可能版本较旧）"
          : `HTTP ${result.status}`,
      relayOrigin: result.relayOrigin,
      exists: false,
      fileName: null,
      etag: null,
      size: 0,
      summary: null,
      updatedAt: null,
    }
  } catch (error) {
    return {
      ...base,
      reachable: !isNetworkFailure(error),
      supported: true,
      error: formatError(error),
      relayOrigin: null,
      exists: false,
      fileName: null,
      etag: null,
      size: 0,
      summary: null,
      updatedAt: null,
    }
  }
}

export const collectGlobalDataSync = async (
  hostStore: HostStore,
  options?: {
    port?: number
    passwordVaultFileOverride?: string
  }
): Promise<GlobalDataSyncResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  const localFile = resolvePasswordVaultFile(options?.passwordVaultFileOverride)
  const localPort = options?.port ?? Number(process.env.PORT ?? 51510)

  const localVaultMeta = readPasswordVaultMeta(localFile)
  const localVaultNode: GlobalDataSyncHostNode = {
    id: LOCAL_HOST_ID,
    name: local.displayName,
    isLocal: true,
    hostAddress: null,
    reachable: true,
    supported: true,
    error: null,
    relayOrigin: null,
    exists: localVaultMeta.exists,
    fileName: localVaultMeta.fileName,
    etag: localVaultMeta.etag,
    size: localVaultMeta.size,
    summary: null,
    updatedAt: localVaultMeta.updatedAt,
    icon: local.icon,
    iconColor: local.iconColor,
  }

  const localHostSnapshot = await buildLocalSyncSnapshot(hostStore, localPort)
  const localHostConfigNode: GlobalDataSyncHostNode = {
    id: LOCAL_HOST_ID,
    name: local.displayName,
    isLocal: true,
    hostAddress: null,
    reachable: true,
    supported: true,
    error: null,
    relayOrigin: null,
    exists: true,
    fileName: "host-config.json",
    etag: localHostSnapshot.digest,
    size: hostSnapshotByteSize(localHostSnapshot),
    summary: formatHostSnapshotSummary(localHostSnapshot),
    updatedAt: new Date(localHostSnapshot.updatedAt).toISOString(),
    icon: local.icon,
    iconColor: local.iconColor,
  }

  const [remoteVaultNodes, remoteHostConfigNodes] = await Promise.all([
    Promise.all(remotes.map((host) => fetchRemoteVaultMeta(hostStore, host))),
    Promise.all(
      remotes.map((host) => fetchRemoteHostConfigNode(hostStore, host))
    ),
  ])

  const sortedVaultHosts = hostStore.sortWithLocal(
    [localVaultNode, ...remoteVaultNodes],
    local,
    remotes
  )
  const vaultSummary = summarizeSyncStatus(sortedVaultHosts)

  const sortedConfigHosts = hostStore.sortWithLocal(
    [localHostConfigNode, ...remoteHostConfigNodes],
    local,
    remotes
  )
  const configSummary = summarizeSyncStatus(sortedConfigHosts)

  const passwordVaultItem: GlobalDataSyncItem = {
    key: "password-vault",
    label: "密码库密文",
    description: `同步 data/${PASSWORD_VAULT_FILE_NAME}（端到端加密文件）。仅搬运密文、绝不碰明文密钥；写入前强制校验源与目标 ETag 乐观锁，覆盖前自动保留 .bak 备份。`,
    fileName: PASSWORD_VAULT_FILE_NAME,
    status: vaultSummary.status,
    recommendedSourceHostId: vaultSummary.recommendedSourceHostId,
    hosts: sortedVaultHosts,
  }

  const hostConfigItem: GlobalDataSyncItem = {
    key: "host-config",
    label: "主机配置信息",
    description:
      "同步主机清单、名称、图标、到期时间与全局排序。按规范化内容计算 SHA-256 摘要对比（不再依赖单机自增版本号）；覆盖前校验源与目标摘要，拒绝静默覆盖冲突。",
    fileName: "host-config.json",
    status: configSummary.status,
    recommendedSourceHostId: configSummary.recommendedSourceHostId,
    hosts: sortedConfigHosts,
  }

  return {
    sampledAt: Date.now(),
    items: [passwordVaultItem, hostConfigItem],
  }
}

export type GlobalDataSyncOutcome =
  | { status: 200; data: GlobalDataSyncExecuteResult }
  | { status: 400 | 404 | 409 | 502; message: string }

const parseErrorBody = async (
  response: Response
): Promise<{
  message: string | null
  etag: string | null
  digest: string | null
}> => {
  try {
    const parsed = (await response.json()) as {
      message?: unknown
      etag?: unknown
      digest?: unknown
    }
    return {
      message:
        typeof parsed.message === "string" && parsed.message.trim()
          ? parsed.message.trim()
          : null,
      etag:
        typeof parsed.etag === "string" && parsed.etag.trim()
          ? parsed.etag.trim()
          : null,
      digest:
        typeof parsed.digest === "string" && parsed.digest.trim()
          ? parsed.digest.trim()
          : null,
    }
  } catch {
    return { message: null, etag: null, digest: null }
  }
}

const pushVaultToTarget = async (params: {
  hostStore: HostStore
  localFile: string
  target: {
    id: string
    name: string
    isLocal: boolean
    host?: string
    port?: number
  }
  sourceBuf: Buffer
  sourceEtag: string
  expectedEtag: string | null | undefined
}): Promise<GlobalDataSyncTargetResult> => {
  const { target, sourceBuf, sourceEtag, expectedEtag } = params
  const base = {
    hostId: target.id,
    hostName: target.name,
    isLocal: target.isLocal,
  }

  if (expectedEtag === undefined) {
    return {
      ...base,
      outcome: "failed",
      previousEtag: null,
      verifiedEtag: null,
      backedUp: false,
      message: "缺少确认时的目标 ETag 基线，已拒绝写入",
    }
  }

  if (expectedEtag === sourceEtag) {
    return {
      ...base,
      outcome: "skipped",
      previousEtag: expectedEtag,
      verifiedEtag: expectedEtag,
      backedUp: false,
      message: "已是同一版本，跳过写入",
    }
  }

  const ifMatchHeader = expectedEtag === null ? "none" : `"${expectedEtag}"`

  if (target.isLocal) {
    const writeRes = writePasswordVaultWithIfMatch(
      params.localFile,
      sourceBuf,
      ifMatchHeader
    )
    if (!writeRes.ok) {
      return {
        ...base,
        outcome: writeRes.status === 409 ? "conflict" : "failed",
        previousEtag: writeRes.etag ?? expectedEtag,
        verifiedEtag: writeRes.etag ?? null,
        backedUp: false,
        message: writeRes.message,
      }
    }
    const verify = readPasswordVaultRaw(params.localFile)
    if (!verify || verify.etag !== sourceEtag) {
      return {
        ...base,
        outcome: "failed",
        previousEtag: writeRes.previousEtag,
        verifiedEtag: verify?.etag ?? null,
        backedUp: writeRes.backedUp,
        message: "写入后磁盘读回 ETag 校验不一致",
      }
    }
    return {
      ...base,
      outcome: "succeeded",
      previousEtag: writeRes.previousEtag,
      verifiedEtag: verify.etag,
      backedUp: writeRes.backedUp,
      message: writeRes.backedUp
        ? "已覆盖并保留 .bak，ETag 校验一致"
        : "已首次写入，ETag 校验一致",
    }
  }

  if (!target.host || !target.port) {
    return {
      ...base,
      outcome: "failed",
      previousEtag: expectedEtag,
      verifiedEtag: null,
      backedUp: false,
      message: "目标主机地址无效",
    }
  }

  const url = buildProxyTargetUrl(
    target.host,
    target.port,
    ApiPath.passwordVault
  )
  let response: Response
  try {
    const res = await fetchHostWithRelay(params.hostStore, url, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "If-Match": ifMatchHeader,
      },
      body: new Uint8Array(sourceBuf),
      timeoutMs: REMOTE_TIMEOUT_MS,
    })
    response = res.response
  } catch (error) {
    const message = formatError(error)
    const isUnknown = !isNetworkFailure(error) || message === "连接超时"
    return {
      ...base,
      outcome: isUnknown ? "unknown" : "failed",
      previousEtag: expectedEtag,
      verifiedEtag: null,
      backedUp: false,
      message: isUnknown
        ? `同步结果未知（${message}），请刷新核实目标 ETag`
        : `连接目标主机失败：${message}`,
    }
  }

  if (response.status === 409) {
    const body = await parseErrorBody(response)
    return {
      ...base,
      outcome: "conflict",
      previousEtag: body.etag ?? expectedEtag,
      verifiedEtag: body.etag,
      backedUp: false,
      message: body.message ?? "目标密文已被其他设备修改，已拒绝覆盖",
    }
  }

  if (!response.ok) {
    const body = await parseErrorBody(response)
    return {
      ...base,
      outcome: "failed",
      previousEtag: expectedEtag,
      verifiedEtag: null,
      backedUp: false,
      message: body.message ?? `HTTP ${response.status}`,
    }
  }

  let putResult: PasswordVaultPutResponse
  try {
    putResult = (await response.json()) as PasswordVaultPutResponse
  } catch {
    return {
      ...base,
      outcome: "unknown",
      previousEtag: expectedEtag,
      verifiedEtag: null,
      backedUp: false,
      message: "目标返回非 JSON 响应，请刷新核实 ETag",
    }
  }

  if (putResult.etag !== sourceEtag) {
    return {
      ...base,
      outcome: "failed",
      previousEtag: expectedEtag,
      verifiedEtag: putResult.etag,
      backedUp: expectedEtag !== null,
      message: "目标返回 ETag 与源密文不一致，请立即检查",
    }
  }

  return {
    ...base,
    outcome: "succeeded",
    previousEtag: expectedEtag,
    verifiedEtag: putResult.etag,
    backedUp: expectedEtag !== null,
    message:
      expectedEtag !== null
        ? "已覆盖并保留 .bak，ETag 校验一致"
        : "已首次写入，ETag 校验一致",
  }
}

const pushHostConfigToTarget = async (params: {
  hostStore: HostStore
  localPort: number
  target: {
    id: string
    name: string
    isLocal: boolean
    host?: string
    port?: number
  }
  snapshot: HostSyncSnapshot
  expectedDigest: string | null | undefined
}): Promise<GlobalDataSyncTargetResult> => {
  const { target, snapshot, expectedDigest } = params
  const base = {
    hostId: target.id,
    hostName: target.name,
    isLocal: target.isLocal,
  }

  if (expectedDigest === undefined || expectedDigest === null) {
    return {
      ...base,
      outcome: "failed",
      previousEtag: null,
      verifiedEtag: null,
      backedUp: false,
      message: "缺少确认时的目标配置摘要基线，已拒绝写入",
    }
  }

  if (expectedDigest === snapshot.digest) {
    return {
      ...base,
      outcome: "skipped",
      previousEtag: expectedDigest,
      verifiedEtag: expectedDigest,
      backedUp: false,
      message: "配置摘要一致，跳过写入",
    }
  }

  if (target.isLocal) {
    const result = await applyIncomingSyncSnapshot(
      params.hostStore,
      params.localPort,
      snapshot,
      expectedDigest
    )
    if (!result.ok) {
      return {
        ...base,
        outcome: result.status === 409 ? "conflict" : "failed",
        previousEtag: result.digest,
        verifiedEtag: result.digest,
        backedUp: false,
        message: result.message,
      }
    }
    return {
      ...base,
      outcome: result.applied ? "succeeded" : "skipped",
      previousEtag: result.previousDigest,
      verifiedEtag: result.digest,
      backedUp: false,
      message:
        result.digest === snapshot.digest
          ? "已原子写入主机配置，摘要校验一致"
          : "已写入主机配置，但本机重算摘要与源不同（可能主网卡 IP 不一致）",
    }
  }

  if (!target.host || !target.port) {
    return {
      ...base,
      outcome: "failed",
      previousEtag: expectedDigest,
      verifiedEtag: null,
      backedUp: false,
      message: "目标主机地址无效",
    }
  }

  const url = buildProxyTargetUrl(target.host, target.port, ApiPath.hostsSync)
  let response: Response
  try {
    const res = await fetchHostWithRelay(params.hostStore, url, {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ snapshot, expectedDigest }),
      timeoutMs: REMOTE_TIMEOUT_MS,
    })
    response = res.response
  } catch (error) {
    const message = formatError(error)
    const isUnknown = !isNetworkFailure(error) || message === "连接超时"
    return {
      ...base,
      outcome: isUnknown ? "unknown" : "failed",
      previousEtag: expectedDigest,
      verifiedEtag: null,
      backedUp: false,
      message: isUnknown
        ? `同步结果未知（${message}），请刷新核实目标摘要`
        : `连接目标主机失败：${message}`,
    }
  }

  if (response.status === 409) {
    const body = await parseErrorBody(response)
    return {
      ...base,
      outcome: "conflict",
      previousEtag: body.digest ?? expectedDigest,
      verifiedEtag: body.digest,
      backedUp: false,
      message: body.message ?? "目标配置已被修改，已拒绝覆盖",
    }
  }

  if (!response.ok) {
    const body = await parseErrorBody(response)
    return {
      ...base,
      outcome: "failed",
      previousEtag: expectedDigest,
      verifiedEtag: null,
      backedUp: false,
      message: body.message ?? `HTTP ${response.status}`,
    }
  }

  let putResult: PutHostSyncResponse
  try {
    putResult = (await response.json()) as PutHostSyncResponse
  } catch {
    return {
      ...base,
      outcome: "unknown",
      previousEtag: expectedDigest,
      verifiedEtag: null,
      backedUp: false,
      message: "目标返回非 JSON 响应，请刷新核实摘要",
    }
  }

  return {
    ...base,
    outcome: putResult.applied ? "succeeded" : "skipped",
    previousEtag: putResult.previousDigest,
    verifiedEtag: putResult.digest,
    backedUp: false,
    message:
      putResult.digest === snapshot.digest
        ? "已原子写入主机配置，摘要校验一致"
        : "已写入主机配置，但远端重算摘要与源不同（可能主网卡 IP 不一致）",
  }
}

export const executeGlobalDataSync = async (
  hostStore: HostStore,
  body: GlobalDataSyncExecuteBody,
  options?: {
    port?: number
    passwordVaultFileOverride?: string
  }
): Promise<GlobalDataSyncOutcome> => {
  const startedAt = Date.now()
  const uniqueTargets = [...new Set(body.targetHostIds)]
  if (uniqueTargets.length === 0) {
    return { status: 400, message: "请至少选择一台目标主机" }
  }
  if (uniqueTargets.includes(body.sourceHostId)) {
    return { status: 400, message: "目标主机不能包含源主机" }
  }

  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  const localFile = resolvePasswordVaultFile(options?.passwordVaultFileOverride)
  const localPort = options?.port ?? Number(process.env.PORT ?? 51510)

  const resolveHost = (hostId: string) => {
    if (hostId === LOCAL_HOST_ID) {
      return { id: LOCAL_HOST_ID, name: local.displayName, isLocal: true }
    }
    const found = remotes.find((item) => item.id === hostId)
    if (!found) return null
    return {
      id: found.id,
      name: found.name,
      isLocal: false,
      host: found.host,
      port: found.port,
    }
  }

  const source = resolveHost(body.sourceHostId)
  if (!source) {
    return { status: 404, message: "源主机不存在或未启用" }
  }

  const targets = uniqueTargets.map((id) => resolveHost(id))
  const missingIdx = targets.indexOf(null)
  if (missingIdx !== -1) {
    return {
      status: 404,
      message: `目标主机不存在或未启用：${uniqueTargets[missingIdx]}`,
    }
  }
  const resolvedTargets = targets.filter((item) => item !== null)

  let targetResults: GlobalDataSyncTargetResult[]
  let sourceEtag: string
  let sourceSize: number

  if (body.itemKey === "host-config") {
    let sourceSnapshot: HostSyncSnapshot
    if (source.isLocal) {
      sourceSnapshot = await buildLocalSyncSnapshot(hostStore, localPort)
    } else if (source.host && source.port) {
      const url = buildProxyTargetUrl(
        source.host,
        source.port,
        ApiPath.hostsSync
      )
      try {
        const { response } = await fetchHostWithRelay(hostStore, url, {
          method: "GET",
          timeoutMs: REMOTE_TIMEOUT_MS,
        })
        if (!response.ok) {
          return {
            status: 502,
            message: `读取源主机配置快照失败（HTTP ${response.status}）`,
          }
        }
        const parsed = HostSyncSnapshotSchema.safeParse(await response.json())
        if (!parsed.success) {
          return {
            status: 400,
            message: "源主机配置快照格式过旧，请先升级源节点 HostDeck",
          }
        }
        sourceSnapshot = parsed.data
      } catch (error) {
        return {
          status: 502,
          message: `连接源主机读取配置失败：${formatError(error)}`,
        }
      }
    } else {
      return { status: 400, message: "源主机地址无效" }
    }

    const recomputedDigest = computeHostConfigDigest(
      sourceSnapshot.hosts,
      sourceSnapshot.hostOrder
    )
    if (recomputedDigest !== sourceSnapshot.digest) {
      return {
        status: 400,
        message: "源主机配置快照摘要校验失败，已中止同步",
      }
    }
    if (sourceSnapshot.digest !== body.expectedSourceEtag) {
      return {
        status: 409,
        message:
          "源主机配置在确认后已发生变化（摘要不匹配），已中止同步，请刷新重新确认",
      }
    }

    sourceEtag = sourceSnapshot.digest
    sourceSize = hostSnapshotByteSize(sourceSnapshot)
    targetResults = await Promise.all(
      resolvedTargets.map((target) =>
        pushHostConfigToTarget({
          hostStore,
          localPort,
          target,
          snapshot: sourceSnapshot,
          expectedDigest: Object.hasOwn(body.targetExpectedEtags, target.id)
            ? body.targetExpectedEtags[target.id]
            : undefined,
        })
      )
    )
  } else {
    let sourceBuf: Buffer
    if (source.isLocal) {
      const raw = readPasswordVaultRaw(localFile)
      if (!raw) {
        return { status: 409, message: "源主机当前尚无密文文件，请刷新后重试" }
      }
      sourceBuf = raw.buf
    } else if (source.host && source.port) {
      const url = buildProxyTargetUrl(
        source.host,
        source.port,
        ApiPath.passwordVault
      )
      try {
        const { response } = await fetchHostWithRelay(hostStore, url, {
          method: "GET",
          timeoutMs: REMOTE_TIMEOUT_MS,
        })
        if (response.status === 404) {
          return {
            status: 409,
            message: "源主机密文文件已不存在或未支持同步接口",
          }
        }
        if (!response.ok) {
          return {
            status: 502,
            message: `读取源主机密文失败（HTTP ${response.status}）`,
          }
        }
        sourceBuf = Buffer.from(await response.arrayBuffer())
      } catch (error) {
        return {
          status: 502,
          message: `连接源主机读取密文失败：${formatError(error)}`,
        }
      }
    } else {
      return { status: 400, message: "源主机地址无效" }
    }

    if (!isValidEncryptedVault(sourceBuf)) {
      return {
        status: 400,
        message: `源主机文件不是合法的加密 ${PASSWORD_VAULT_FILE_NAME}，已中止同步`,
      }
    }

    sourceEtag = sha256Hex(sourceBuf)
    sourceSize = sourceBuf.length
    if (sourceEtag !== body.expectedSourceEtag) {
      return {
        status: 409,
        message:
          "源主机密文在确认后已发生变化（ETag 不匹配），已中止同步，请刷新重新确认",
      }
    }

    targetResults = await Promise.all(
      resolvedTargets.map((target) =>
        pushVaultToTarget({
          hostStore,
          localFile,
          target,
          sourceBuf,
          sourceEtag,
          expectedEtag: Object.hasOwn(body.targetExpectedEtags, target.id)
            ? body.targetExpectedEtags[target.id]
            : undefined,
        })
      )
    )
  }

  const okCount = targetResults.filter(
    (item) => item.outcome === "succeeded" || item.outcome === "skipped"
  ).length
  const status =
    okCount === targetResults.length
      ? "succeeded"
      : okCount === 0
        ? "failed"
        : "partial"

  return {
    status: 200,
    data: {
      itemKey: body.itemKey,
      sourceHostId: source.id,
      sourceHostName: source.name,
      sourceEtag,
      sourceSize,
      status,
      startedAt,
      finishedAt: Date.now(),
      targets: targetResults,
    },
  }
}
