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
  DockerColimaStatusSchema,
  DockerContainerActionBodySchema,
  DockerContainerCreateBodySchema,
  DockerContainerCreatedSchema,
  DockerContainerDeleteBodySchema,
  DockerContainerLogsQuerySchema,
  DockerContainerLogsResponseSchema,
  DockerContainersResponseSchema,
  DockerImageDeleteBodySchema,
  DockerImagePullBodySchema,
  DockerImagesResponseSchema,
  DockerNetworkDeleteBodySchema,
  DockerNetworksResponseSchema,
  DockerOverviewSchema,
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
    responses: {
      200: jsonContent(DockerOverviewSchema, "Docker 概览"),
      ...commonErrorResponses,
    },
  }),
  listDockerContainers: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerContainers),
    responses: {
      200: jsonContent(DockerContainersResponseSchema, "容器列表"),
      ...commonErrorResponses,
    },
  }),
  getDockerContainerLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerContainersLogs),
    request: { query: DockerContainerLogsQuerySchema },
    responses: {
      200: jsonContent(DockerContainerLogsResponseSchema, "容器日志"),
      ...commonErrorResponses,
    },
  }),
  listDockerImages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerImages),
    responses: {
      200: jsonContent(DockerImagesResponseSchema, "镜像列表"),
      ...commonErrorResponses,
    },
  }),
  listDockerVolumes: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerVolumes),
    responses: {
      200: jsonContent(DockerVolumesResponseSchema, "卷列表"),
      ...commonErrorResponses,
    },
  }),
  listDockerNetworks: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerNetworks),
    responses: {
      200: jsonContent(DockerNetworksResponseSchema, "网络列表"),
      ...commonErrorResponses,
    },
  }),
  getDockerColimaStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dockerColima),
    responses: {
      200: jsonContent(DockerColimaStatusSchema, "Colima 状态"),
      ...commonErrorResponses,
    },
  }),
  createDockerContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerContainers),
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
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerActionBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerContainer: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerContainer),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerContainerDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  pullDockerImage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerImagesPull),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerImagePullBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerImage: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerImage),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerImageDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerVolume: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerVolume),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerVolumeDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  removeDockerNetwork: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.dockerNetwork),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerNetworkDeleteBodySchema),
    },
    responses: actionResponses,
  }),
  actOnDockerColima: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.dockerColimaAction),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(DockerColimaActionBodySchema),
    },
    responses: actionResponses,
  }),
} as const
