import type {
  CreateScheduleJobBodySchema,
  RunSystemCrontabBodySchema,
  RunSystemCrontabResponseSchema,
  ScheduleJobListResponseSchema,
  ScheduleJobSchema,
  SchedulePreviewBodySchema,
  SchedulePreviewResponseSchema,
  ScheduleRunAcceptedSchema,
  ScheduleRunDetailSchema,
  ScheduleRunsResponseSchema,
  SystemCrontabSchema,
  SystemSchedulesResponseSchema,
  UpdateScheduleJobBodySchema,
} from "@shared/api-contract/schemas/schedules"
import type { z } from "zod"
import { createDomainClient, unwrapResponse } from "./client"

const schedulesApi = createDomainClient<"schedules">()

export type ScheduleJob = z.infer<typeof ScheduleJobSchema>
export type ScheduleJobListResponse = z.infer<
  typeof ScheduleJobListResponseSchema
>
export type CreateScheduleJobBody = z.input<typeof CreateScheduleJobBodySchema>
export type UpdateScheduleJobBody = z.input<typeof UpdateScheduleJobBodySchema>
export type ScheduleRunDetail = z.infer<typeof ScheduleRunDetailSchema>
export type ScheduleRunsResponse = z.infer<typeof ScheduleRunsResponseSchema>
export type ScheduleRunAccepted = z.infer<typeof ScheduleRunAcceptedSchema>
export type SchedulePreviewBody = z.input<typeof SchedulePreviewBodySchema>
export type SchedulePreviewResponse = z.infer<
  typeof SchedulePreviewResponseSchema
>
export type SystemSchedulesResponse = z.infer<
  typeof SystemSchedulesResponseSchema
>
export type SystemCrontab = z.infer<typeof SystemCrontabSchema>
export type RunSystemCrontabBody = z.input<typeof RunSystemCrontabBodySchema>
export type RunSystemCrontabResponse = z.infer<
  typeof RunSystemCrontabResponseSchema
>

export const fetchSchedules = async (): Promise<ScheduleJobListResponse> =>
  unwrapResponse<ScheduleJobListResponse>(
    await schedulesApi.api.schedules.$get()
  )

export const createScheduleJob = async (
  body: CreateScheduleJobBody
): Promise<ScheduleJob> =>
  unwrapResponse<ScheduleJob>(
    await schedulesApi.api.schedules.$post({ json: body })
  )

export const updateScheduleJob = async (
  id: string,
  body: UpdateScheduleJobBody
): Promise<ScheduleJob> =>
  unwrapResponse<ScheduleJob>(
    await schedulesApi.api.schedules[":id"].$patch({
      param: { id },
      json: body,
    })
  )

export const deleteScheduleJob = async (id: string): Promise<void> => {
  const res = await schedulesApi.api.schedules[":id"].$delete({ param: { id } })
  if (!res.ok) {
    await unwrapResponse<never>(res)
  }
}

export const runScheduleJobNow = async (
  id: string
): Promise<ScheduleRunAccepted> =>
  unwrapResponse<ScheduleRunAccepted>(
    await schedulesApi.api.schedules[":id"].run.$post({ param: { id } })
  )

export const fetchScheduleRuns = async (
  id: string,
  limit = 50
): Promise<ScheduleRunsResponse> =>
  unwrapResponse<ScheduleRunsResponse>(
    await schedulesApi.api.schedules[":id"].runs.$get({
      param: { id },
      query: { limit: String(limit) },
    })
  )

export const fetchRecentScheduleRuns = async (
  limit = 50
): Promise<ScheduleRunsResponse> =>
  unwrapResponse<ScheduleRunsResponse>(
    await schedulesApi.api.schedules.runs.$get({
      query: { limit: String(limit) },
    })
  )

export const fetchScheduleRunDetail = async (
  runId: string
): Promise<ScheduleRunDetail> =>
  unwrapResponse<ScheduleRunDetail>(
    await schedulesApi.api.schedules.runs[":runId"].$get({
      param: { runId },
    })
  )

export const previewScheduleExpression = async (
  body: SchedulePreviewBody
): Promise<SchedulePreviewResponse> =>
  unwrapResponse<SchedulePreviewResponse>(
    await schedulesApi.api.schedules.preview.$post({ json: body })
  )

export const fetchSystemSchedules =
  async (): Promise<SystemSchedulesResponse> =>
    unwrapResponse<SystemSchedulesResponse>(
      await schedulesApi.api.schedules.system.$get()
    )

export const saveSystemCrontab = async (raw: string): Promise<SystemCrontab> =>
  unwrapResponse<SystemCrontab>(
    await schedulesApi.api.schedules.system.crontab.$put({ json: { raw } })
  )

export const runSystemCrontabCommand = async (
  body: RunSystemCrontabBody
): Promise<RunSystemCrontabResponse> =>
  unwrapResponse<RunSystemCrontabResponse>(
    await schedulesApi.api.schedules.system.crontab.run.$post({ json: body })
  )
