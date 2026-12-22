import type {
  InstallToolBody,
  InstallToolResult,
  ToolsOverview,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const toolsApi = createDomainClient<"tools">()
const toolsApiFor = (hostId?: string) =>
  hostId ? createDomainClient<"tools">(hostId) : toolsApi

export const fetchToolsOverview = async (options?: {
  refresh?: boolean
  hostId?: string
}): Promise<ToolsOverview> =>
  unwrapResponse<ToolsOverview>(
    await toolsApiFor(options?.hostId).api.tools.overview.$get({
      query: options?.refresh ? { refresh: "true" } : {},
    })
  )

export const installTool = async (
  body: InstallToolBody,
  hostId?: string
): Promise<InstallToolResult> =>
  unwrapResponse<InstallToolResult>(
    await toolsApiFor(hostId).api.tools.install.$post({ json: body })
  )
