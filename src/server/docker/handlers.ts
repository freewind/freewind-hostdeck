import { invalidateCached } from "@server/common/collect"
import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import {
  type PublicErrorStatus,
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import {
  COLIMA_ACTION_KIND,
  type ColimaActionPayload,
} from "@server/docker/colima-task"
import {
  DOCKER_ACTION_KIND,
  type DockerActionPayload,
  dockerActionTargetOf,
} from "@server/docker/task"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  type DockerContainerActionBody,
  type DockerContainerCreated,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { dockerRoutes } from "@shared/api-contract/routes/docker"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import { DockerContainerCreatedSchema } from "@shared/api-contract/schemas/docker"
import { dockerColimaTaskTarget } from "@shared/task-targets"
import type { Context } from "hono"
import {
  DockerCommandError,
  dockerUnavailableMessage,
  isMissingContainerError,
  markDockerWritePending,
} from "./cli"
import type { DockerService } from "./service"

const statusOf = (error: DockerCommandError): PublicErrorStatus => {
  if (error.kind === "invalid_input") return 400
  if (error.kind === "permission_denied") return 403
  if (
    error.kind === "conflict" ||
    error.kind === "not_installed" ||
    error.kind === "daemon_unavailable"
  ) {
    return 409
  }
  if (isMissingContainerError(error)) return 404
  return 500
}

const messageOf = (error: DockerCommandError): string => {
  switch (error.kind) {
    case "invalid_input":
      return "容器标识不合法，请重新读取列表"
    case "not_installed":
    case "daemon_unavailable":
    case "permission_denied":
      return dockerUnavailableMessage(error.kind)
    case "conflict":
      return error.message || "当前状态冲突，请刷新后重试"
    case "timeout":
      return "Docker 命令执行超时，请稍后重试"
    default:
      return isMissingContainerError(error)
        ? "容器不存在，请重新读取列表"
        : `Docker 操作失败：${error.message || "未知错误"}`
  }
}

const normalizeDockerError = (error: unknown): unknown =>
  error instanceof DockerCommandError
    ? new PublicOperationError(statusOf(error), messageOf(error))
    : error

const failRead = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(normalizeDockerError(error))
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
    case 500:
      return c.json(mapped.body, 500)
  }
}

const failWrite = (c: Context<AppEnv>, error: unknown) =>
  respondPublicError(c, normalizeDockerError(error))

const containerActionPayload = (
  body: DockerContainerActionBody
): DockerActionPayload => {
  switch (body.action) {
    case "start":
      return {
        action: "containerStart",
        profile: body.profile,
        containerId: body.containerId,
      }
    case "stop":
      return {
        action: "containerStop",
        profile: body.profile,
        containerId: body.containerId,
        force: body.force,
      }
    case "restart":
      return {
        action: "containerRestart",
        profile: body.profile,
        containerId: body.containerId,
        force: body.force,
      }
    case "kill":
      return {
        action: "containerKill",
        profile: body.profile,
        containerId: body.containerId,
      }
  }
}

const invalidateDockerReads = (): void => {
  invalidateCached("docker:")
  markDockerWritePending()
}

const actionResponseOf = (result: unknown): ActionResponse => {
  const parsed = ActionResponseSchema.safeParse(result)
  if (!parsed.success) {
    throw new Error("动作结果不符合契约，无法作为完成结果返回")
  }
  return parsed.data
}

const submitDockerAction = async <TBody, TStatus extends 200 | 201>(
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: {
    payload: DockerActionPayload
    requestId: string
    completedStatus: TStatus
    parseCompleted: (result: unknown) => TBody
  }
) => {
  const outcome = await runtime.runner.submit<TBody>({
    kind: DOCKER_ACTION_KIND,
    target: dockerActionTargetOf(options.payload),
    payload: options.payload,
    requestId: options.requestId,
    toCompletedResponse: (result) => ({
      status: options.completedStatus,
      body: options.parseCompleted(result.result),
    }),
  })
  return respondTaskOutcome(c, outcome, options.completedStatus)
}

const submitContainerAction = (
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: { payload: DockerActionPayload; requestId: string }
) =>
  submitDockerAction(c, runtime, {
    ...options,
    completedStatus: 200,
    parseCompleted: actionResponseOf,
  })

const submitColimaAction = async (
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: { payload: ColimaActionPayload; requestId: string }
) => {
  const outcome = await runtime.runner.submit<ActionResponse>({
    kind: COLIMA_ACTION_KIND,
    target: dockerColimaTaskTarget(options.payload.profile),
    payload: options.payload,
    requestId: options.requestId,
    toCompletedResponse: (result) => ({
      status: 200,
      body: actionResponseOf(result.result),
    }),
  })
  return respondTaskOutcome(c, outcome, 200)
}

export const createDockerApp = (service: DockerService, runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(dockerRoutes.getDockerOverview, async (c) => {
      const { profile } = c.req.valid("query")
      try {
        return c.json(await service.getOverview(profile), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.listDockerContainers, async (c) => {
      const { profile } = c.req.valid("query")
      try {
        return c.json(await service.listContainers(profile), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.getDockerContainerLogs, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await service.getContainerLogs(query), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.listDockerImages, async (c) => {
      const { profile } = c.req.valid("query")
      try {
        return c.json(await service.listImages(profile), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.listDockerVolumes, async (c) => {
      const { profile } = c.req.valid("query")
      try {
        return c.json(await service.listVolumes(profile), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.listDockerNetworks, async (c) => {
      const { profile } = c.req.valid("query")
      try {
        return c.json(await service.listNetworks(profile), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.getDockerColimaStatus, async (c) => {
      const { profile } = c.req.valid("query")
      try {
        return c.json(await service.getColimaStatus(profile), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.listDockerVms, async (c) => {
      try {
        return c.json(await service.listVms(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.getDockerVmLogs, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(service.readVmLogs(query), 200)
      } catch (error) {
        const mapped = publicSystemError(normalizeDockerError(error))
        if (mapped.status === 404) return c.json(mapped.body, 404)
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.actOnDockerContainer, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        if (
          (await service.findContainer(body.containerId, body.profile)) === null
        ) {
          return c.json({ message: "容器不存在，请重新读取列表" }, 404)
        }
        return await submitContainerAction(c, runtime, {
          payload: containerActionPayload(body),
          requestId: headers[TASK_REQUEST_ID_HEADER],
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.commitDockerContainer, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        if (
          (await service.findContainer(body.containerId, body.profile)) === null
        ) {
          return c.json({ message: "容器不存在，请重新读取列表" }, 404)
        }
        return await submitContainerAction(c, runtime, {
          payload: {
            action: "containerCommit",
            profile: body.profile,
            containerId: body.containerId,
            image: body.image,
            comment: body.comment,
            pause: body.pause,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.updateDockerContainerRestartPolicy, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        if (
          (await service.findContainer(body.containerId, body.profile)) === null
        ) {
          return c.json({ message: "容器不存在，请重新读取列表" }, 404)
        }
        return await submitContainerAction(c, runtime, {
          payload: {
            action: "containerUpdateRestartPolicy",
            profile: body.profile,
            containerId: body.containerId,
            restartPolicy: body.restartPolicy,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.createDockerContainer, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        if (!(await service.imageExists(body.image, body.profile))) {
          return c.json(
            {
              message: "本地没有该镜像，请先在镜像页拉取",
              executionStatus: "not_started" as const,
            },
            409
          )
        }
        if (
          body.name !== undefined &&
          (await service.findContainer(body.name, body.profile)) !== null
        ) {
          return c.json(
            {
              message: `容器名 ${body.name} 已被占用，请换一个名字`,
              executionStatus: "not_started" as const,
            },
            409
          )
        }
        return await submitDockerAction<DockerContainerCreated, 201>(
          c,
          runtime,
          {
            payload: {
              action: "containerCreate",
              profile: body.profile,
              container: body,
            },
            requestId: headers[TASK_REQUEST_ID_HEADER],
            completedStatus: 201,
            parseCompleted: (result) => {
              const parsed = DockerContainerCreatedSchema.safeParse(result)
              if (!parsed.success) {
                throw new Error("新建容器结果不符合契约，无法作为完成结果返回")
              }
              return parsed.data
            },
          }
        )
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.pullDockerImage, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        return await submitDockerAction(c, runtime, {
          payload: {
            action: "imagePull",
            profile: body.profile,
            image: body.image,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          completedStatus: 200,
          parseCompleted: actionResponseOf,
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.tagDockerImage, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        if (body.source === body.target) {
          return c.json(
            {
              message: "新旧镜像名称相同，无需修改",
              executionStatus: "not_started" as const,
            },
            409
          )
        }
        if (!(await service.imageExists(body.source, body.profile))) {
          return c.json({ message: "原镜像不存在，请重新读取列表" }, 404)
        }
        return await submitDockerAction(c, runtime, {
          payload: {
            action: "imageTag",
            profile: body.profile,
            source: body.source,
            target: body.target,
            removeSource: body.removeSource,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          completedStatus: 200,
          parseCompleted: actionResponseOf,
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.removeDockerImage, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        return await submitDockerAction(c, runtime, {
          payload: {
            action: "imageRemove",
            profile: body.profile,
            imageId: body.imageId,
            force: body.force,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          completedStatus: 200,
          parseCompleted: actionResponseOf,
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.removeDockerVolume, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        return await submitDockerAction(c, runtime, {
          payload: {
            action: "volumeRemove",
            profile: body.profile,
            name: body.name,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          completedStatus: 200,
          parseCompleted: actionResponseOf,
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.removeDockerNetwork, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        return await submitDockerAction(c, runtime, {
          payload: {
            action: "networkRemove",
            profile: body.profile,
            networkId: body.networkId,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          completedStatus: 200,
          parseCompleted: actionResponseOf,
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.actOnDockerColima, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        const status = await service.getColimaStatus(body.profile)
        const label =
          body.profile && body.profile !== "default"
            ? `Colima「${body.profile}」`
            : "Colima"
        if (body.action === "start" && status.running) {
          return c.json(
            {
              message: `${label} 已在运行`,
              executionStatus: "not_started" as const,
            },
            409
          )
        }
        if (body.action !== "start" && !status.running) {
          return c.json(
            {
              message: `${label} 未在运行`,
              executionStatus: "not_started" as const,
            },
            409
          )
        }
        return await submitColimaAction(c, runtime, {
          payload: { action: body.action, profile: body.profile },
          requestId: headers[TASK_REQUEST_ID_HEADER],
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.updateDockerColimaAutoStart, async (c) => {
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        const message = await service.setColimaAutoStart(body.enabled)
        return c.json({ message }, 200)
      } catch (error) {
        return failWrite(c, error)
      }
    })
    .openapi(dockerRoutes.updateDockerContainerDisplayName, (c) => {
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        const updated = service.setContainerDisplayName(
          body.containerName,
          body.displayName
        )
        return c.json(updated, 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(dockerRoutes.removeDockerContainer, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        invalidateDockerReads()
        const container = await service.findContainer(
          body.containerId,
          body.profile
        )
        if (container === null) {
          return c.json({ message: "容器不存在，请重新读取列表" }, 404)
        }
        if (container.state === "running" && body.force !== true) {
          return c.json(
            {
              message: "容器正在运行，请先停止容器，或显式选择强制删除",
              executionStatus: "not_started" as const,
            },
            409
          )
        }
        return await submitContainerAction(c, runtime, {
          payload: {
            action: "containerRemove",
            profile: body.profile,
            containerId: body.containerId,
            force: body.force,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
        })
      } catch (error) {
        return failWrite(c, error)
      }
    })
