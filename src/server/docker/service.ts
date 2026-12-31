import { cached } from "@server/common/collect"
import { logduck } from "@server/common/logduck/client"
import type {
  DockerColimaStatus,
  DockerContainer,
  DockerContainerDisplayNameResponse,
  DockerContainerLogsQuery,
  DockerContainerLogsResponse,
  DockerContainersResponse,
  DockerImagesResponse,
  DockerNetworksResponse,
  DockerOverview,
  DockerUnavailableReason,
  DockerVmLogsQuery,
  DockerVmLogsResponse,
  DockerVmsResponse,
  DockerVolumesResponse,
} from "@shared/api-contract"
import {
  type DockerCache,
  type DockerCli,
  DockerCommandError,
  dockerCli,
  dockerCliForProfile,
  dockerUnavailableMessage,
  dockerUnavailableReasonOf,
  isBuiltinNetwork,
  isDockerWriteGraceActive,
} from "./cli"
import { type DockerMetaStore, getDockerMetaStore } from "./meta-store"
import { listHostVms, readVmLogTail } from "./vms"

/**
 * service 只需要 cli 的这几个只读能力；测试可以只实现这些方法。
 * 依赖以参数传入而不是在内部直接引用单例，便于 handler 测试传受控替身。
 */
export type DockerServiceCli = Pick<
  DockerCli,
  | "getColimaStatus"
  | "setColimaAutoStart"
  | "getInfo"
  | "getDiskUsage"
  | "listContainers"
  | "listImages"
  | "listVolumes"
  | "listNetworks"
  | "getContainerLogs"
  | "inspectContainer"
  | "imageExists"
>

export type DockerService = ReturnType<typeof createDockerService>

/** colima 读取失败时的占位状态：概览仍然要能渲染。 */
const unavailableColima = (
  error: unknown,
  checkedAt: number
): DockerColimaStatus => {
  const notInstalled =
    error instanceof DockerCommandError && error.kind === "not_installed"
  return {
    installed: !notInstalled,
    running: false,
    status: notInstalled ? "未安装 colima" : "colima 状态未知",
    runtime: null,
    arch: null,
    cpus: null,
    memoryBytes: null,
    diskBytes: null,
    autoStart: null,
    checkedAt,
  }
}

/** colima status 単次约 0.7s，给的 TTL 只为挡掉页面轮询带来的重复进程。 */
const COLIMA_TTL = 5_000
const VMS_TTL = 5_000

const colimaCacheKey = (profile?: string): string =>
  profile ? `docker:p:${profile}:colima-status` : "docker:colima-status"

export const createDockerService = (
  cli: DockerServiceCli = dockerCli,
  /** 测试可传不做缓存的替身，避免用例之间串数据。 */
  cache: DockerCache = cached,
  metaStore: Pick<
    DockerMetaStore,
    "listDisplayNames" | "setDisplayName"
  > = getDockerMetaStore(),
  options: {
    resolveCli?: (profile?: string) => DockerServiceCli
    listVms?: () => Promise<DockerVmsResponse>
    readVmLogs?: (query: DockerVmLogsQuery) => DockerVmLogsResponse
  } = {}
) => {
  const resolveCli = (profile?: string): DockerServiceCli => {
    const normalized = profile?.trim()
    if (!normalized) return cli
    if (options.resolveCli) return options.resolveCli(normalized)
    return cli === dockerCli ? dockerCliForProfile(normalized) : cli
  }

  const readColimaStatus = (profile?: string): Promise<DockerColimaStatus> => {
    if (process.platform === "linux") {
      return Promise.resolve({
        installed: false,
        running: false,
        status: "Linux 原生 Docker（无需 Colima）",
        runtime: "docker",
        arch: null,
        cpus: null,
        memoryBytes: null,
        diskBytes: null,
        autoStart: null,
        checkedAt: Date.now(),
      })
    }
    const targetCli = resolveCli(profile)
    const normalized = profile?.trim() || undefined
    // 写宽限期内直接读真实状态：Colima 动作也可能在子进程里执行
    return isDockerWriteGraceActive()
      ? targetCli.getColimaStatus(normalized)
      : cache(colimaCacheKey(normalized), COLIMA_TTL, () =>
          targetCli.getColimaStatus(normalized)
        )
  }

  /**
   * 仅把未安装 / 未运行 / 无权限视作可返回的预期环境状态（200 + available:false）；
   * 超时与未知异常继续记录日志并抛出，不掩盖真实故障。
   */
  const readListOrUnavailable = async <TResult extends object>(
    load: () => Promise<TResult>,
    empty: TResult,
    label: string
  ): Promise<
    TResult & {
      available: boolean
      unavailableReason: DockerUnavailableReason | null
      unavailableMessage: string | null
    }
  > => {
    try {
      return {
        ...(await load()),
        available: true,
        unavailableReason: null,
        unavailableMessage: null,
      }
    } catch (error) {
      const reason = dockerUnavailableReasonOf(error)
      if (reason) {
        return {
          ...empty,
          available: false,
          unavailableReason: reason,
          unavailableMessage: dockerUnavailableMessage(reason),
        }
      }
      logduck.error(
        `读取 Docker ${label}失败：${error instanceof Error ? error.message : String(error)}`,
        { tag: "docker" }
      )
      throw error
    }
  }

  /**
   * Docker 未安装、未运行或无权限时返回 available:false 与具体原因；
   * 其它异常（如命令超时、解析失败）记录日志并向上抛出，不掩盖故障。
   */
  const getOverview = async (profile?: string): Promise<DockerOverview> => {
    const checkedAt = Date.now()
    const targetCli = resolveCli(profile)
    const colima = await readColimaStatus(profile).catch((error: unknown) => {
      if (
        error instanceof DockerCommandError &&
        (error.kind === "not_installed" || error.kind === "conflict")
      ) {
        return unavailableColima(error, checkedAt)
      }
      logduck.error(
        `读取 Colima 状态失败：${error instanceof Error ? error.message : String(error)}`,
        { tag: "docker" }
      )
      throw error
    })
    try {
      const [info, containers, images, volumes, networks, diskUsage] =
        await Promise.all([
          targetCli.getInfo(),
          targetCli.listContainers(),
          targetCli.listImages(),
          targetCli.listVolumes(),
          targetCli.listNetworks(),
          targetCli.getDiskUsage().catch((error: unknown) => {
            logduck.warn(
              `读取 Docker 磁盘占用失败：${error instanceof Error ? error.message : String(error)}`,
              { tag: "docker" }
            )
            return new Map<string, number>()
          }),
        ])
      const running = containers.filter(
        (item) => item.state === "running"
      ).length
      const paused = containers.filter((item) => item.state === "paused").length
      const total = containers.length
      return {
        available: true,
        unavailableReason: null,
        unavailableMessage: null,
        version: info.serverVersion || null,
        colima,
        containers: {
          total,
          running,
          paused,
          // 除运行与暂停外的都算停止（created/restarting/exited/dead）
          stopped: Math.max(0, total - running - paused),
        },
        images: {
          total: images.length,
          // system df 的 Images 行已去重共享层；读不到时退回各镜像大小之和
          sizeBytes:
            diskUsage.get("Images") ??
            images.reduce((sum, item) => sum + item.sizeBytes, 0),
        },
        volumes: { total: volumes.length },
        networks: { total: networks.length },
        checkedAt,
      }
    } catch (error) {
      const reason = dockerUnavailableReasonOf(error)
      if (reason) {
        return {
          available: false,
          unavailableReason: reason,
          unavailableMessage: dockerUnavailableMessage(reason),
          version: null,
          colima,
          containers: { total: 0, running: 0, paused: 0, stopped: 0 },
          images: { total: 0, sizeBytes: 0 },
          volumes: { total: 0 },
          networks: { total: 0 },
          checkedAt,
        }
      }
      logduck.error(
        `读取 Docker 概览失败：${error instanceof Error ? error.message : String(error)}`,
        { tag: "docker" }
      )
      throw error
    }
  }

  const listContainers = (
    profile?: string
  ): Promise<DockerContainersResponse> =>
    readListOrUnavailable(
      async () => {
        const [rawContainers, displayNames] = await Promise.all([
          resolveCli(profile).listContainers(),
          Promise.resolve(metaStore.listDisplayNames()),
        ])
        return {
          containers: rawContainers.map((container) => ({
            ...container,
            displayName: displayNames.get(container.name) ?? null,
          })),
          // 被跳过的容器由 cli 的 inspect 降级逻辑内部消化，这里没有需要上报的条目
          skipped: [],
        }
      },
      { containers: [], skipped: [] },
      "容器列表"
    )

  const setContainerDisplayName = (
    containerName: string,
    displayName: string
  ): DockerContainerDisplayNameResponse =>
    metaStore.setDisplayName(containerName, displayName)

  const listImages = (profile?: string): Promise<DockerImagesResponse> =>
    readListOrUnavailable(
      async () => ({ images: await resolveCli(profile).listImages() }),
      { images: [] },
      "镜像列表"
    )

  const listVolumes = (profile?: string): Promise<DockerVolumesResponse> =>
    readListOrUnavailable(
      async () => ({ volumes: await resolveCli(profile).listVolumes() }),
      { volumes: [] },
      "卷列表"
    )

  const listNetworks = (profile?: string): Promise<DockerNetworksResponse> =>
    readListOrUnavailable(
      async () => ({
        // 内置网络的判定只留在 cli 一处，前端不硬编码 bridge/host/none
        networks: (await resolveCli(profile).listNetworks()).map((network) => ({
          ...network,
          builtin: isBuiltinNetwork(network.name),
        })),
      }),
      { networks: [] },
      "网络列表"
    )

  const getContainerLogs = (
    query: DockerContainerLogsQuery
  ): Promise<DockerContainerLogsResponse> =>
    resolveCli(query.profile).getContainerLogs(query.containerId, {
      tail: query.tail,
      since: query.since,
    })

  const getColimaStatus = (profile?: string): Promise<DockerColimaStatus> =>
    readColimaStatus(profile)

  const setColimaAutoStart = (enabled: boolean): Promise<string> =>
    cli.setColimaAutoStart(enabled)

  const listVms = (): Promise<DockerVmsResponse> => {
    const loader = options.listVms ?? listHostVms
    return isDockerWriteGraceActive()
      ? loader()
      : cache("docker:vms", VMS_TTL, loader)
  }

  const readVmLogs = (query: DockerVmLogsQuery): DockerVmLogsResponse =>
    (options.readVmLogs ?? readVmLogTail)(query)

  /** 写操作前的目标核实：读单个容器的真实状态，读不经过列表缓存。 */
  const findContainer = async (
    containerId: string,
    profile?: string
  ): Promise<DockerContainer | null> => {
    const container = await resolveCli(profile).inspectContainer(containerId)
    if (!container) return null
    const displayName = metaStore.listDisplayNames().get(container.name) ?? null
    return { ...container, displayName }
  }

  /** 本地是否已有该镜像；没有就不要交给 docker run（它会偷偷联网拉取）。 */
  const imageExists = (image: string, profile?: string): Promise<boolean> =>
    resolveCli(profile).imageExists(image)

  return {
    getOverview,
    listContainers,
    setContainerDisplayName,
    listImages,
    listVolumes,
    listNetworks,
    getContainerLogs,
    getColimaStatus,
    setColimaAutoStart,
    listVms,
    readVmLogs,
    findContainer,
    imageExists,
  }
}
