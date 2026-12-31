import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  DockerColimaActionBodySchema,
  DockerColimaAutoStartBodySchema,
  DockerColimaStatusSchema,
  DockerContainerActionBodySchema,
  DockerContainerCommitBodySchema,
  DockerContainerCreateBodySchema,
  DockerContainerCreatedSchema,
  DockerContainerDeleteBodySchema,
  DockerContainerDisplayNameBodySchema,
  DockerContainerDisplayNameResponseSchema,
  DockerContainerLogsQuerySchema,
  DockerContainerLogsResponseSchema,
  DockerContainerRestartPolicyBodySchema,
  DockerContainersResponseSchema,
  DockerImageDeleteBodySchema,
  DockerImagePullBodySchema,
  DockerImagesResponseSchema,
  DockerImageTagBodySchema,
  DockerNetworkDeleteBodySchema,
  DockerNetworksResponseSchema,
  DockerOverviewSchema,
  DockerProfileQuerySchema,
  DockerVmLogsQuerySchema,
  DockerVmLogsResponseSchema,
  DockerVmsResponseSchema,
  DockerVolumeDeleteBodySchema,
  DockerVolumesResponseSchema,
} from "../schemas/docker"

const actionResponses = {
  200: jsonContent(ActionResponseSchema, "操作完成"),
  202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
  ...errorResponses(409),
  ...commonErrorResponses,
} as const

export const dockerRoutes = {
  getDockerOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerOverview),
    summary: "获取 Docker 概览",
    request: { query: DockerProfileQuerySchema },
    responses: {
      200: jsonContent(DockerOverviewSchema, "Docker 概览"),
      ...commonErrorResponses,
    },
  }),
  listDockerContainers: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerContainers),
    summary: "获取容器列表",
    request: { query: DockerProfileQuerySchema },
    responses: {
      200: jsonContent(DockerContainersResponseSchema, "容器列表"),
      ...commonErrorResponses,
    },
  }),
  getDockerContainerLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerContainersLogs),
    summary: "获取容器日志",
    request: { query: DockerContainerLogsQuerySchema },
    responses: {
      200: jsonContent(DockerContainerLogsResponseSchema, "容器日志"),
      ...commonErrorResponses,
    },
  }),
  listDockerImages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerImages),
    summary: "获取镜像列表",
    request: { query: DockerProfileQuerySchema },
    responses: {
      200: jsonContent(DockerImagesResponseSchema, "镜像列表"),
      ...commonErrorResponses,
    },
  }),
  listDockerVolumes: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerVolumes),
    summary: "获取卷列表",
    request: { query: DockerProfileQuerySchema },
    responses: {
      200: jsonContent(DockerVolumesResponseSchema, "卷列表"),
      ...commonErrorResponses,
    },
  }),
  listDockerNetworks: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerNetworks),
    summary: "获取网络列表",
    request: { query: DockerProfileQuerySchema },
    responses: {
      200: jsonContent(DockerNetworksResponseSchema, "网络列表"),
      ...commonErrorResponses,
    },
  }),
  getDockerColimaStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerColima),
    summary: "获取 Colima 状态",
    request: { query: DockerProfileQuerySchema },
    responses: {
      200: jsonContent(DockerColimaStatusSchema, "Colima 状态"),
      ...commonErrorResponses,
    },
  }),
  listDockerVms: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerVms),
    summary: "获取本机虚拟机列表（Colima / Lima / QEMU）",
    responses: {
      200: jsonContent(DockerVmsResponseSchema, "虚拟机列表"),
      ...commonErrorResponses,
    },
  }),
  getDockerVmLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerVmLogs),
    summary: "获取虚拟机日志尾部内容",
    request: { query: DockerVmLogsQuerySchema },
    responses: {
      200: jsonContent(DockerVmLogsResponseSchema, "虚拟机日志"),
      ...errorResponses(404),
      ...commonErrorResponses,
    },
  }),
  createDockerContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerContainers),
    summary: "创建容器",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerCreateBodySchema),
    },
    responses: {
      201: jsonContent(DockerContainerCreatedSchema, "容器已创建"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnDockerContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerContainersAction),
    summary: "操作容器",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerActionBodySchema),
    },
    responses: actionResponses,
  }),
  commitDockerContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerContainersCommit),
    summary: "将容器生成本地镜像",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerCommitBodySchema),
    },
    responses: actionResponses,
  }),
  updateDockerContainerRestartPolicy: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.dockerContainersRestartPolicy),
    summary: "更新容器重启策略（开机自启）",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerRestartPolicyBodySchema),
    },
    responses: actionResponses,
  }),
  updateDockerContainerDisplayName: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.dockerContainersDisplayName),
    summary: "设置容器在 HostDeck 内的显示名",
    request: {
      body: jsonBody(DockerContainerDisplayNameBodySchema),
    },
    responses: {
      200: jsonContent(
        DockerContainerDisplayNameResponseSchema,
        "已更新容器显示名"
      ),
      ...commonErrorResponses,
    },
  }),
  removeDockerContainer: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerContainer),
    summary: "删除容器",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  pullDockerImage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerImagesPull),
    summary: "拉取镜像",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerImagePullBodySchema),
    },
    responses: actionResponses,
  }),
  tagDockerImage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerImagesTag),
    summary: "重命名镜像或添加标签",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerImageTagBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerImage: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerImage),
    summary: "删除镜像",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerImageDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerVolume: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerVolume),
    summary: "删除卷",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerVolumeDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerNetwork: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerNetwork),
    summary: "删除网络",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerNetworkDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  actOnDockerColima: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerColimaAction),
    summary: "操作 Colima",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerColimaActionBodySchema),
    },
    responses: actionResponses,
  }),
  updateDockerColimaAutoStart: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.dockerColimaAutoStart),
    summary: "设置 Colima 开机自启（macOS LaunchAgent）",
    request: {
      body: jsonBody(DockerColimaAutoStartBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新开机自启状态"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
} as const
