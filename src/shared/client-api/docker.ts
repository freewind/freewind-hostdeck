import type {
  ActionResponse,
  DockerColimaActionBody,
  DockerColimaAutoStartBody,
  DockerColimaStatus,
  DockerContainerActionBody,
  DockerContainerCommitBody,
  DockerContainerCreateBody,
  DockerContainerCreated,
  DockerContainerDeleteBody,
  DockerContainerDisplayNameBody,
  DockerContainerDisplayNameResponse,
  DockerContainerLogsQuery,
  DockerContainerLogsResponse,
  DockerContainerRestartPolicyBody,
  DockerContainersResponse,
  DockerImageDeleteBody,
  DockerImagePullBody,
  DockerImagesResponse,
  DockerImageTagBody,
  DockerNetworkDeleteBody,
  DockerNetworksResponse,
  DockerOverview,
  DockerVmLogsQuery,
  DockerVmLogsResponse,
  DockerVmsResponse,
  DockerVolumeDeleteBody,
  DockerVolumesResponse,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const dockerApi = createDomainClient<"docker">()
const scopedDockerApis = new Map<string, typeof dockerApi>()

const getDockerApi = (hostId?: string) => {
  if (!hostId) return dockerApi
  let client = scopedDockerApis.get(hostId)
  if (!client) {
    client = createDomainClient<"docker">(hostId)
    scopedDockerApis.set(hostId, client)
  }
  return client
}

// ---- 只读查询：数据只从后端读取，前端不缓存到本地 store ----

const profileQuery = (profile?: string) => (profile ? { profile } : {})

export const fetchDockerOverview = async (
  profile?: string
): Promise<DockerOverview> =>
  unwrapResponse<DockerOverview>(
    await dockerApi.api.docker.overview.$get({ query: profileQuery(profile) })
  )

export const fetchDockerContainers = async (
  hostId?: string,
  profile?: string
): Promise<DockerContainersResponse> =>
  unwrapResponse<DockerContainersResponse>(
    await getDockerApi(hostId).api.docker.containers.$get({
      query: profileQuery(profile),
    })
  )

/** 日志只按需读取：调用方决定 tail 与是否重新拉取。 */
export const fetchDockerContainerLogs = async (
  query: DockerContainerLogsQuery
): Promise<DockerContainerLogsResponse> =>
  unwrapResponse<DockerContainerLogsResponse>(
    await dockerApi.api.docker.containers.logs.$get({ query })
  )

export const fetchDockerImages = async (
  profile?: string
): Promise<DockerImagesResponse> =>
  unwrapResponse<DockerImagesResponse>(
    await dockerApi.api.docker.images.$get({ query: profileQuery(profile) })
  )

export const fetchDockerVolumes = async (
  profile?: string
): Promise<DockerVolumesResponse> =>
  unwrapResponse<DockerVolumesResponse>(
    await dockerApi.api.docker.volumes.$get({ query: profileQuery(profile) })
  )

export const fetchDockerNetworks = async (
  profile?: string
): Promise<DockerNetworksResponse> =>
  unwrapResponse<DockerNetworksResponse>(
    await dockerApi.api.docker.networks.$get({ query: profileQuery(profile) })
  )

export const fetchDockerColimaStatus = async (
  profile?: string
): Promise<DockerColimaStatus> =>
  unwrapResponse<DockerColimaStatus>(
    await dockerApi.api.docker.colima.$get({ query: profileQuery(profile) })
  )

export const fetchDockerVms = async (): Promise<DockerVmsResponse> =>
  unwrapResponse<DockerVmsResponse>(await dockerApi.api.docker.vms.$get())

export const fetchDockerVmLogs = async (
  query: DockerVmLogsQuery
): Promise<DockerVmLogsResponse> =>
  unwrapResponse<DockerVmLogsResponse>(
    await dockerApi.api.docker.vms.logs.$get({ query })
  )

/**
 * 容器动作都由请求标识驱动：服务端据此复用任务，重发不会变成第二次执行。
 * 命令执行完只说明命令跑完了，是否真的生效由列表重新读取确认。
 */
export const actOnDockerContainer = async (
  requestId: string,
  body: DockerContainerActionBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.containers.action.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 将容器提交为本地镜像（docker commit）；耗时较长时返回 202 受理回执。 */
export const commitDockerContainer = async (
  requestId: string,
  body: DockerContainerCommitBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.containers.commit.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 更新已有容器的重启策略（开机自启 / 常驻服务）。 */
export const updateDockerContainerRestartPolicy = async (
  requestId: string,
  body: DockerContainerRestartPolicyBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.containers["restart-policy"].$patch({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 更新容器在 HostDeck 内的显示名（存本机 SQLite，不影响 Docker 容器本身）。 */
export const updateDockerContainerDisplayName = async (
  body: DockerContainerDisplayNameBody
): Promise<DockerContainerDisplayNameResponse> =>
  unwrapResponse<DockerContainerDisplayNameResponse>(
    await dockerApi.api.docker.containers["display-name"].$patch({ json: body })
  )

/** 删除容器：运行中的容器不带 force 会被服务端拒绝（409），不会偷偷加 -f。 */
export const removeDockerContainer = async (
  requestId: string,
  body: DockerContainerDeleteBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.container.$delete({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 新建容器：成功返回 201 与新容器标识；耗时较长时返回 202 受理回执。 */
export const createDockerContainer = async (
  requestId: string,
  body: DockerContainerCreateBody
): Promise<Execution<DockerContainerCreated>> =>
  runExecution<DockerContainerCreated>(() =>
    dockerApi.api.docker.containers.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 拉取镜像：可能很慢，返回 200 完成或 202 受理回执。 */
export const pullDockerImage = async (
  requestId: string,
  body: DockerImagePullBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.images.pull.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 重命名镜像或添加新标签（docker tag，可选移除原标签）。 */
export const tagDockerImage = async (
  requestId: string,
  body: DockerImageTagBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.images.tag.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 删除镜像：被容器引用且未 force 时服务端返回 409，不会偷偷加 -f。 */
export const removeDockerImage = async (
  requestId: string,
  body: DockerImageDeleteBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.image.$delete({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 删除卷：被容器使用时服务端返回 409，不会强行删除。 */
export const removeDockerVolume = async (
  requestId: string,
  body: DockerVolumeDeleteBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.volume.$delete({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 删除网络：内置网络与仍有容器接入的网络都会返回 409。 */
export const removeDockerNetwork = async (
  requestId: string,
  body: DockerNetworkDeleteBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.network.$delete({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** Colima 动作：运行中再 start、未运行就 stop 会返回 409。 */
export const actOnDockerColima = async (
  requestId: string,
  body: DockerColimaActionBody
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    dockerApi.api.docker.colima.action.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

/** 切换 macOS Colima 开机自启（sh.brew.colima LaunchAgent）。 */
export const updateDockerColimaAutoStart = async (
  body: DockerColimaAutoStartBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await dockerApi.api.docker.colima["auto-start"].$patch({ json: body })
  )
