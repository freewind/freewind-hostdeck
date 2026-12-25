import type {
  ActionResponse,
  AndroidAvdActionBody,
  AndroidAvdCreateBody,
  AndroidAvdsResponse,
  AndroidLogsResponse,
  AndroidOverview,
  AndroidRedroidActionBody,
  AndroidRedroidResponse,
  AndroidRedroidStartBody,
  AndroidRedroidViewBody,
  AndroidRedroidVmActionBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const androidApi = createDomainClient<"android">()

export const fetchAndroidOverview = async (): Promise<AndroidOverview> =>
  unwrapResponse<AndroidOverview>(await androidApi.api.android.overview.$get())

export const fetchAndroidAvds = async (): Promise<AndroidAvdsResponse> =>
  unwrapResponse<AndroidAvdsResponse>(await androidApi.api.android.avds.$get())

export const createAndroidAvd = async (
  body: AndroidAvdCreateBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.avds.$post({ json: body })
  )

export const actOnAndroidAvd = async (
  body: AndroidAvdActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.avds.action.$post({ json: body })
  )

export const fetchAndroidAvdLogs = async (
  name: string,
  lines = 120
): Promise<AndroidLogsResponse> =>
  unwrapResponse<AndroidLogsResponse>(
    await androidApi.api.android.avds.logs.$get({
      query: { name, lines: String(lines) },
    })
  )

export const fetchAndroidRedroid = async (): Promise<AndroidRedroidResponse> =>
  unwrapResponse<AndroidRedroidResponse>(
    await androidApi.api.android.redroid.$get()
  )

export const actOnAndroidRedroidVm = async (
  body: AndroidRedroidVmActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.vm.$post({ json: body })
  )

export const startAndroidRedroidContainer = async (
  body: AndroidRedroidStartBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers.start.$post({ json: body })
  )

export const actOnAndroidRedroidContainer = async (
  body: AndroidRedroidActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers.action.$post({ json: body })
  )

export const viewAndroidRedroidContainer = async (
  body: AndroidRedroidViewBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers.view.$post({ json: body })
  )

export const fetchAndroidRedroidLogs = async (
  id: number,
  lines = 120
): Promise<AndroidLogsResponse> =>
  unwrapResponse<AndroidLogsResponse>(
    await androidApi.api.android.redroid.containers.logs.$get({
      query: { id: String(id), lines: String(lines) },
    })
  )
