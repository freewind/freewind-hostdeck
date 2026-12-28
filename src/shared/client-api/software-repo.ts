import type { SoftwareRepoOverview } from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, unwrap } from "./client"
import { resolveTargetApiPath } from "./host-target"

const softwareRepoApi = createDomainClient<"softwareRepo">()

export const fetchSoftwareRepo = async (options?: {
  hostId?: string
  signal?: AbortSignal
}): Promise<SoftwareRepoOverview> => {
  const client = options?.hostId
    ? createDomainClient<"softwareRepo">(options.hostId)
    : softwareRepoApi
  return unwrap(
    await client.api["software-repo"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )
}

/** 构造经当前激活主机代理路由的安装包流式下载链接。 */
export const buildSoftwareRepoDownloadUrl = (
  relativePath: string,
  hostId?: string
): string => {
  const query = new URLSearchParams({ path: relativePath })
  return resolveTargetApiPath(
    `${ApiPath.softwareRepoDownload}?${query}`,
    hostId
  )
}
