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
  DockerVolumesResponse,
} from "@shared/api-contract"
import {
  type DockerCache,
  type DockerCli,
  DockerCommandError,
  dockerCli,
  isBuiltinNetwork,
  isDockerWriteGraceActive,
} from "./cli"
import { type DockerMetaStore, getDockerMetaStore } from "./meta-store"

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

const COLIMA_CACHE_KEY = "docker:colima-status"

export const createDockerService = (
  cli: DockerServiceCli = dockerCli,
  /** 测试可传不做缓存的替身，避免用例之间串数据。 */
  cache: DockerCache = cached,
  metaStore: Pick<
    DockerMetaStore,
    "listDisplayNames" | "setDisplayName"
  > = getDockerMetaStore()
) => {
  const readColimaStatus = (): Promise<DockerColimaStatus> => {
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
    // 写宽限期内直接读真实状态：Colima 动作也可能在子进程里执行
    return isDockerWriteGraceActive()
      ? cli.getColimaStatus()
      : cache(COLIMA_CACHE_KEY, COLIMA_TTL, () => cli.getColimaStatus())
  }

  /**
   * Colima 未安装或未运行时返回 available:false 以便界面展示引导或启动入口；
   * 其它异常（如命令超时、权限错误）记录日志并向上抛出，不掩盖故障。
   */
  const getOverview = async (): Promise<DockerOverview> => {
    const checkedAt = Date.now()
    const colima = await readColimaStatus().catch((error: unknown) => {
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
          cli.getInfo(),
          cli.listContainers(),
          cli.listImages(),
          cli.listVolumes(),
          cli.listNetworks(),
          cli.getDiskUsage().catch((error: unknown) => {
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
      if (
        error instanceof DockerCommandError &&
        (error.kind === "not_installed" || error.kind === "daemon_unavailable")
      ) {
        return {
          available: false,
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

  const listContainers = async (): Promise<DockerContainersResponse> => {
    const [rawContainers, displayNames] = await Promise.all([
      cli.listContainers(),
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
  }

  const setContainerDisplayName = (
    containerName: string,
    displayName: string
  ): DockerContainerDisplayNameResponse =>
    metaStore.setDisplayName(containerName, displayName)

  const listImages = async (): Promise<DockerImagesResponse> => ({
    images: await cli.listImages(),
  })

  const listVolumes = async (): Promise<DockerVolumesResponse> => ({
    volumes: await cli.listVolumes(),
  })

  const listNetworks = async (): Promise<DockerNetworksResponse> => ({
    // 内置网络的判定只留在 cli 一处，前端不硬编码 bridge/host/none
    networks: (await cli.listNetworks()).map((network) => ({
      ...network,
      builtin: isBuiltinNetwork(network.name),
    })),
  })

  const getContainerLogs = (
    query: DockerContainerLogsQuery
  ): Promise<DockerContainerLogsResponse> =>
    cli.getContainerLogs(query.containerId, {
      tail: query.tail,
      since: query.since,
    })

  const getColimaStatus = (): Promise<DockerColimaStatus> => readColimaStatus()

  const setColimaAutoStart = (enabled: boolean): Promise<string> =>
    cli.setColimaAutoStart(enabled)

  /** 写操作前的目标核实：读单个容器的真实状态，读不经过列表缓存。 */
  const findContainer = async (
    containerId: string
  ): Promise<DockerContainer | null> => {
    const container = await cli.inspectContainer(containerId)
    if (!container) return null
    const displayName = metaStore.listDisplayNames().get(container.name) ?? null
    return { ...container, displayName }
  }

  /** 本地是否已有该镜像；没有就不要交给 docker run（它会偷偷联网拉取）。 */
  const imageExists = (image: string): Promise<boolean> =>
    cli.imageExists(image)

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
    findContainer,
    imageExists,
  }
}
