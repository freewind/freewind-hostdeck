import {
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { toTaskHttpResponse } from "@server/common/tasks/response"
import type { TaskRuntime } from "@server/tasks/runtime"
import { TASK_KINDS, TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { piRoutes } from "@shared/api-contract/routes/pi"
import {
  PiBenchmarkRequestSchema,
  PiBenchmarkResultSchema,
} from "@shared/api-contract/schemas/pi"
import { PiLabResultSchema } from "@shared/api-contract/schemas/pi-lab"
import {
  deletePiBenchmarks,
  listPiBenchmarks,
  MAX_BENCHMARK_TIMEOUT_MS,
  piBenchmarkErrorMessage,
  piBenchmarkTarget,
} from "./benchmark"
import {
  addPiProvider,
  deletePiProvider,
  getPiSettings,
  listPiModels,
  readPiProviderApiKey,
  savePiSettings,
  updatePiProvider,
} from "./config"
import {
  getPiDecisionsConfig,
  readPiDecisionsApiKey,
  savePiDecisionsConfig,
  testPiDecisionsConfig,
} from "./decisions"
import {
  cancelLabRun,
  clearLabSession,
  labTarget,
  listLabRuns,
  readLabRun,
} from "./lab"

export const createPiApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(piRoutes.startPiLab, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const payload = { ...body, requestId: headers[TASK_REQUEST_ID_HEADER] }
        const outcome = await runtime.runner.submit({
          kind: TASK_KINDS.piLab,
          target: labTarget(payload),
          payload,
          requestId: payload.requestId,
          toCompletedResponse: (result) => ({
            status: 200,
            body: PiLabResultSchema.parse(result.result),
          }),
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.listPiLab, (c) => {
      try {
        return c.json({ runs: listLabRuns() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.readPiLab, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(readLabRun(params.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.cancelPiLab, (c) => {
      const params = c.req.valid("param")
      try {
        cancelLabRun(params.id)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.clearPiLab, (c) => {
      const body = c.req.valid("json")
      try {
        clearLabSession(body.sessionId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.readPiProviderApiKey, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(await readPiProviderApiKey(params.providerId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.listPiModels, async (c) => {
      try {
        return c.json(await listPiModels(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.addPiProvider, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await addPiProvider(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.updatePiProvider, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await updatePiProvider(params.providerId, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.getPiSettings, async (c) => {
      try {
        return c.json(await getPiSettings(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.savePiSettings, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await savePiSettings(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.deletePiProvider, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        await deletePiProvider(params.providerId, body)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.startPiBenchmark, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const parsed = PiBenchmarkRequestSchema.safeParse(body)
        if (!parsed.success) {
          return c.json({ message: "测速参数无效" }, 400)
        }
        const models = await listPiModels()
        const provider = models.providers.find(
          (item) => item.id === parsed.data.providerId
        )
        const model = provider?.provider.models.find(
          (item) => item.id === parsed.data.modelId
        )
        if (!provider || !model) {
          return c.json({ message: "Pi Provider 或模型不存在" }, 404)
        }
        if (!model.maxTokens) {
          return c.json(
            { message: "所选模型未声明 maxTokens，无法安全发起测速" },
            400
          )
        }
        if (
          !Number.isInteger(parsed.data.timeoutMs) ||
          parsed.data.timeoutMs > MAX_BENCHMARK_TIMEOUT_MS
        ) {
          return c.json({ message: "测速时限超过允许上限" }, 400)
        }
        const target = piBenchmarkTarget(
          parsed.data.providerId,
          parsed.data.modelId
        )
        const requestId = headers[TASK_REQUEST_ID_HEADER]
        const outcome = await runtime.runner.submit({
          kind: TASK_KINDS.piBenchmark,
          target,
          lockTarget: target,
          requestId,
          payload: { ...parsed.data, requestId, maxTokens: model.maxTokens },
          toCompletedResponse: (task) => ({
            status: 200,
            body: PiBenchmarkResultSchema.parse(task.result),
          }),
        })
        const response = toTaskHttpResponse(outcome, 200)
        if (response.status === 409 && outcome.kind === "unknown") {
          return c.json(
            {
              ...response.body,
              message: piBenchmarkErrorMessage(null),
              requestId,
            },
            409
          )
        }
        switch (response.status) {
          case 200:
            return c.json(response.body, 200)
          case 202:
            return c.json(response.body, 202)
          case 400:
            return c.json(response.body, 400)
          case 403:
            return c.json(response.body, 403)
          case 404:
            return c.json(response.body, 404)
          case 409:
            return c.json(response.body, 409)
          case 500:
            return c.json(response.body, 500)
        }
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.listPiBenchmarks, (c) => {
      try {
        return c.json({ benchmarks: listPiBenchmarks() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.deletePiBenchmarks, (c) => {
      const body = c.req.valid("json")
      try {
        deletePiBenchmarks(body)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.getPiDecisions, async (c) => {
      try {
        return c.json(await getPiDecisionsConfig(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.savePiDecisions, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await savePiDecisionsConfig(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.readPiDecisionsApiKey, async (c) => {
      try {
        return c.json(await readPiDecisionsApiKey(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(piRoutes.testPiDecisions, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await testPiDecisionsConfig(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
