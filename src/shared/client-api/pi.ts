import type {
  PiBenchmarkList,
  PiBenchmarkRequest,
  PiBenchmarkResult,
  PiDecisionsConfigMutation,
  PiDecisionsConfigResponse,
  PiDecisionsTestRequest,
  PiDecisionsTestResponse,
  PiModelsResponse,
  PiProviderInput,
  PiSettingsInput,
  PiSettingsResponse,
} from "@shared/api-contract"
import { TaskRequestIdSchema } from "@shared/api-contract/schemas/common"
import type {
  PiLabInput,
  PiLabResult,
} from "@shared/api-contract/schemas/pi-lab"
import {
  ApiRequestError,
  createDomainClient,
  newRequestId,
  readApiResult,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import type { Execution } from "./execution"
import { runExecution } from "./execution"

const piApi = createDomainClient<"pi">()
const scopedPiApis = new Map<string, typeof piApi>()

const getPiApi = (hostId?: string) => {
  if (!hostId) return piApi
  let client = scopedPiApis.get(hostId)
  if (!client) {
    client = createDomainClient<"pi">(hostId)
    scopedPiApis.set(hostId, client)
  }
  return client
}

export const startPiBenchmark = async (
  input: PiBenchmarkRequest,
  requestId = newRequestId()
): Promise<Execution<PiBenchmarkResult>> => {
  try {
    return await runExecution<PiBenchmarkResult>(() =>
      piApi.api.pi.benchmarks.$post({
        json: input,
        header: taskRequestHeaders(requestId),
      })
    )
  } catch (error) {
    if (error instanceof ApiRequestError && error.resultUnknown) {
      const body = error.responseBody
      const returnedId =
        typeof body === "object" && body !== null && "requestId" in body
          ? TaskRequestIdSchema.safeParse(body.requestId).data
          : undefined
      throw new ApiRequestError(
        error.message,
        error.status,
        error.responseBody,
        error,
        true,
        returnedId ?? requestId,
        error.requestUrl,
        error.method
      )
    }
    throw error
  }
}

export const fetchPiBenchmarks = async (
  signal?: AbortSignal
): Promise<PiBenchmarkList> =>
  unwrapResponse<PiBenchmarkList>(
    await piApi.api.pi.benchmarks.$get(
      undefined,
      signal ? { init: { signal } } : undefined
    )
  )

export const deletePiBenchmarks = async (ids: string[]) =>
  readApiResult(await piApi.api.pi.benchmarks.$delete({ json: { ids } }))

export const startPiLab = async (input: PiLabInput, requestId: string) =>
  runExecution<PiLabResult>(() =>
    piApi.api.pi.lab.runs.$post({
      json: input,
      header: taskRequestHeaders(requestId),
    })
  )
export const fetchPiLab = async (
  id: string,
  signal?: AbortSignal
): Promise<PiLabResult> =>
  unwrapResponse<PiLabResult>(
    await piApi.api.pi.lab.runs[":id"].$get(
      { param: { id } },
      signal ? { init: { signal } } : undefined
    )
  )
export const fetchPiLabRuns = async (): Promise<PiLabResult[]> =>
  (
    await unwrapResponse<{ runs: PiLabResult[] }>(
      await piApi.api.pi.lab.runs.$get()
    )
  ).runs
export const cancelPiLab = async (id: string) =>
  unwrapResponse(
    await piApi.api.pi.lab.runs[":id"].cancel.$post({
      param: { id },
      json: { id },
    })
  )
export const clearPiLab = async (sessionId: string) =>
  unwrapResponse(
    await piApi.api.pi.lab.session.$delete({ json: { sessionId } })
  )

export const fetchPiModelsForHost = async (
  hostId?: string
): Promise<PiModelsResponse> =>
  unwrapResponse<PiModelsResponse>(await getPiApi(hostId).api.pi.models.$get())

export const fetchPiModels = async (): Promise<PiModelsResponse> =>
  fetchPiModelsForHost()

export const addPiProvider = async (input: {
  providerId: string
  signature: string
  provider: PiProviderInput
}) => readApiResult(await piApi.api.pi.models.$post({ json: input }))

export const updatePiProvider = async (
  providerId: string,
  input: {
    providerId: string
    signature: string
    provider: PiProviderInput
  }
) =>
  readApiResult(
    await piApi.api.pi.providers[":providerId"].$put({
      param: { providerId },
      json: input,
    })
  )

export const fetchPiProviderApiKey = async (
  providerId: string
): Promise<{ apiKey: string | null }> =>
  unwrapResponse<{ apiKey: string | null }>(
    await piApi.api.pi.providers[":providerId"]["api-key"].$get({
      param: { providerId },
    })
  )

export const fetchPiSettings = async (): Promise<PiSettingsResponse> =>
  unwrapResponse<PiSettingsResponse>(await piApi.api.pi.settings.$get())

export const savePiSettings = async (input: PiSettingsInput) =>
  readApiResult(await piApi.api.pi.settings.$put({ json: input }))

export const deletePiProvider = async (input: {
  providerId: string
  signature: string
}) =>
  readApiResult(
    await piApi.api.pi.providers[":providerId"].$delete({
      param: { providerId: input.providerId },
      json: input,
    })
  )

export const fetchPiDecisions = async (): Promise<PiDecisionsConfigResponse> =>
  unwrapResponse<PiDecisionsConfigResponse>(await piApi.api.pi.decisions.$get())

export const savePiDecisions = async (
  input: PiDecisionsConfigMutation
): Promise<PiDecisionsConfigResponse> =>
  unwrapResponse<PiDecisionsConfigResponse>(
    await piApi.api.pi.decisions.$put({ json: input })
  )

export const fetchPiDecisionsApiKey = async (): Promise<{
  apiKey: string | null
}> =>
  unwrapResponse<{ apiKey: string | null }>(
    await piApi.api.pi.decisions["api-key"].$get()
  )

export const testPiDecisions = async (
  input: PiDecisionsTestRequest
): Promise<PiDecisionsTestResponse> =>
  unwrapResponse<PiDecisionsTestResponse>(
    await piApi.api.pi.decisions.test.$post({ json: input })
  )
