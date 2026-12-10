import type {
  GeminiExportFormat,
  GeminiFileContentResponse,
  GeminiOverviewResponse,
  GeminiSaveFileBody,
  GeminiSessionExportResponse,
  GeminiSessionSource,
  GeminiSessionsResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const geminiApi = createDomainClient<"gemini">()

export const fetchGeminiOverview = async (): Promise<GeminiOverviewResponse> =>
  unwrapResponse<GeminiOverviewResponse>(
    await geminiApi.api.gemini.overview.$get()
  )

export const fetchGeminiFile = async (
  relativePath: string
): Promise<GeminiFileContentResponse> =>
  unwrapResponse<GeminiFileContentResponse>(
    await geminiApi.api.gemini.file.$get({
      query: { path: relativePath },
    })
  )

export const saveGeminiFile = async (
  body: GeminiSaveFileBody
): Promise<GeminiFileContentResponse> =>
  unwrapResponse<GeminiFileContentResponse>(
    await geminiApi.api.gemini.file.$put({ json: body })
  )

export const fetchGeminiSessions = async (
  source: GeminiSessionSource,
  q?: string
): Promise<GeminiSessionsResponse> =>
  unwrapResponse<GeminiSessionsResponse>(
    await geminiApi.api.gemini.sessions.$get({
      query: {
        source,
        ...(q?.trim() ? { q: q.trim() } : {}),
      },
    })
  )

export const exportGeminiSession = async (
  source: GeminiSessionSource,
  id: string,
  format: GeminiExportFormat
): Promise<GeminiSessionExportResponse> =>
  unwrapResponse<GeminiSessionExportResponse>(
    await geminiApi.api.gemini.sessions[":source"][":id"].export.$get({
      param: { source, id },
      query: { format },
    })
  )
