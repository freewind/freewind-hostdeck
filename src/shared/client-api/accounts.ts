import type { AccountPlatformId } from "@shared/accounts"
import type {
  AccountBatchCheckinResponse,
  AccountBatchImportBody,
  AccountBatchImportResponse,
  AccountsExitStatsResponse,
  AccountsSettingsResponse,
  AccountsSummaryResponse,
  ChromeAssetScanResult,
  ChromeAssetSyncResponse,
  CreateGoogleAssetBody,
  CreatePlatformAssetBody,
  CreateQqAssetBody,
  GoogleAssetAccount,
  GoogleAssetListResponse,
  GoogleAssetLog,
  GoogleAssetOpenChromeResponse,
  PlatformAssetAccount,
  PlatformAssetListResponse,
  PlatformAssetLog,
  QqAssetAccount,
  QqAssetListResponse,
  QqAssetLog,
  TestChromeDirResponse,
  UpdateGoogleAssetBody,
  UpdatePlatformAssetBody,
  UpdateQqAssetBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const accountsApi = createDomainClient<"accounts">()

export type AccountsFilterParams = {
  q?: string
  status?: string
  health?: string
  service?: string
}

const buildFilterQuery = (filters?: AccountsFilterParams) => ({
  q: filters?.q || undefined,
  status:
    filters?.status && filters.status !== "all" ? filters.status : undefined,
  health:
    filters?.health && filters.health !== "all" ? filters.health : undefined,
  service:
    filters?.service && filters.service !== "all" ? filters.service : undefined,
})

export const fetchAccountsSummary =
  async (): Promise<AccountsSummaryResponse> =>
    unwrapResponse(await accountsApi.api.accounts.summary.$get())

export const fetchAccountsExitStats = async (options?: {
  hostId?: string
}): Promise<AccountsExitStatsResponse> => {
  const client = options?.hostId
    ? createDomainClient<"accounts">(options.hostId)
    : accountsApi
  return unwrapResponse(await client.api.accounts["exit-stats"].$get())
}

export const fetchAccountsSettings =
  async (): Promise<AccountsSettingsResponse> =>
    unwrapResponse(await accountsApi.api.accounts.settings.$get())

export const updateAccountsSettings = async (body: {
  chromeUserDataDir?: string
  defaultKeepaliveDays?: number
  warnBeforeDays?: number
}): Promise<AccountsSettingsResponse> =>
  unwrapResponse(await accountsApi.api.accounts.settings.$patch({ json: body }))

export const testAccountsChromeDir = async (
  chromeUserDataDir: string
): Promise<TestChromeDirResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.settings["test-chrome"].$post({
      json: { chromeUserDataDir },
    })
  )

// Google
export const fetchGoogleAssets = async (
  filters?: AccountsFilterParams
): Promise<GoogleAssetListResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.google.$get({
      query: buildFilterQuery(filters),
    })
  )

export const createGoogleAsset = async (
  body: CreateGoogleAssetBody
): Promise<{ account: GoogleAssetAccount }> =>
  unwrapResponse(await accountsApi.api.accounts.google.$post({ json: body }))

export const updateGoogleAsset = async (
  id: string,
  body: UpdateGoogleAssetBody
): Promise<{ account: GoogleAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.google[":id"].$patch({
      param: { id },
      json: body,
    })
  )

export const deleteGoogleAsset = async (id: string) =>
  unwrapResponse(
    await accountsApi.api.accounts.google[":id"].$delete({ param: { id } })
  )

export const importGoogleAssets = async (
  body: AccountBatchImportBody
): Promise<AccountBatchImportResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.google.import.$post({ json: body })
  )

export const checkinGoogleAsset = async (
  id: string,
  body: { note?: string; status?: GoogleAssetAccount["status"] } = {}
): Promise<{ account: GoogleAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.google[":id"].keepalive.$post({
      param: { id },
      json: { note: body.note ?? "", status: body.status },
    })
  )

export const batchCheckinGoogleAssets = async (body: {
  ids: string[]
  note?: string
}): Promise<AccountBatchCheckinResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.google["batch-keepalive"].$post({
      json: { ids: body.ids, note: body.note ?? "" },
    })
  )

export const openGoogleAssetInChrome = async (
  id: string,
  body: {
    profileDir?: string
    target?: "myaccount" | "gmail" | "googleOne"
  } = {}
): Promise<GoogleAssetOpenChromeResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.google[":id"]["open-chrome"].$post({
      param: { id },
      json: {
        profileDir: body.profileDir,
        target: body.target ?? "myaccount",
      },
    })
  )

export const fetchGoogleAssetLogs = async (options?: {
  accountId?: string
  limit?: number
}): Promise<{ logs: GoogleAssetLog[] }> =>
  unwrapResponse(
    await accountsApi.api.accounts.google.logs.$get({
      query: {
        accountId: options?.accountId,
        limit: options?.limit ? String(options.limit) : undefined,
      },
    })
  )

export const scanGoogleChromeProfiles =
  async (): Promise<ChromeAssetScanResult> =>
    unwrapResponse(await accountsApi.api.accounts.google.chrome.scan.$get())

export const syncGoogleChromeProfiles = async (
  emails?: string[]
): Promise<ChromeAssetSyncResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.google.chrome.sync.$post({
      json: { emails },
    })
  )

// QQ
export const fetchQqAssets = async (
  filters?: AccountsFilterParams
): Promise<QqAssetListResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.qq.$get({
      query: buildFilterQuery(filters),
    })
  )

export const createQqAsset = async (
  body: CreateQqAssetBody
): Promise<{ account: QqAssetAccount }> =>
  unwrapResponse(await accountsApi.api.accounts.qq.$post({ json: body }))

export const updateQqAsset = async (
  id: string,
  body: UpdateQqAssetBody
): Promise<{ account: QqAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.qq[":id"].$patch({
      param: { id },
      json: body,
    })
  )

export const deleteQqAsset = async (id: string) =>
  unwrapResponse(
    await accountsApi.api.accounts.qq[":id"].$delete({ param: { id } })
  )

export const importQqAssets = async (
  body: AccountBatchImportBody
): Promise<AccountBatchImportResponse> =>
  unwrapResponse(await accountsApi.api.accounts.qq.import.$post({ json: body }))

export const checkinQqAsset = async (
  id: string,
  body: { note?: string; status?: QqAssetAccount["status"] } = {}
): Promise<{ account: QqAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.qq[":id"].keepalive.$post({
      param: { id },
      json: { note: body.note ?? "", status: body.status },
    })
  )

export const batchCheckinQqAssets = async (body: {
  ids: string[]
  note?: string
}): Promise<AccountBatchCheckinResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.qq["batch-keepalive"].$post({
      json: { ids: body.ids, note: body.note ?? "" },
    })
  )

export const fetchQqAssetLogs = async (options?: {
  accountId?: string
  limit?: number
}): Promise<{ logs: QqAssetLog[] }> =>
  unwrapResponse(
    await accountsApi.api.accounts.qq.logs.$get({
      query: {
        accountId: options?.accountId,
        limit: options?.limit ? String(options.limit) : undefined,
      },
    })
  )

// 社交与开发平台
export const fetchPlatformAssets = async (
  platform: AccountPlatformId,
  filters?: AccountsFilterParams
): Promise<PlatformAssetListResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"].$get({
      param: { platform },
      query: buildFilterQuery(filters),
    })
  )

export const createPlatformAsset = async (
  platform: AccountPlatformId,
  body: CreatePlatformAssetBody
): Promise<{ account: PlatformAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"].$post({
      param: { platform },
      json: body,
    })
  )

export const updatePlatformAsset = async (
  platform: AccountPlatformId,
  id: string,
  body: UpdatePlatformAssetBody
): Promise<{ account: PlatformAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"][":id"].$patch({
      param: { platform, id },
      json: body,
    })
  )

export const deletePlatformAsset = async (
  platform: AccountPlatformId,
  id: string
) =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"][":id"].$delete({
      param: { platform, id },
    })
  )

export const importPlatformAssets = async (
  platform: AccountPlatformId,
  body: AccountBatchImportBody
): Promise<AccountBatchImportResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"].import.$post({
      param: { platform },
      json: body,
    })
  )

export const checkinPlatformAsset = async (
  platform: AccountPlatformId,
  id: string,
  body: { note?: string; status?: PlatformAssetAccount["status"] } = {}
): Promise<{ account: PlatformAssetAccount }> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"][
      ":id"
    ].keepalive.$post({
      param: { platform, id },
      json: { note: body.note ?? "", status: body.status },
    })
  )

export const batchCheckinPlatformAssets = async (
  platform: AccountPlatformId,
  body: { ids: string[]; note?: string }
): Promise<AccountBatchCheckinResponse> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"][
      "batch-keepalive"
    ].$post({
      param: { platform },
      json: { ids: body.ids, note: body.note ?? "" },
    })
  )

export const fetchPlatformAssetLogs = async (
  platform: AccountPlatformId,
  options?: { accountId?: string; limit?: number }
): Promise<{ logs: PlatformAssetLog[] }> =>
  unwrapResponse(
    await accountsApi.api.accounts.platforms[":platform"].logs.$get({
      param: { platform },
      query: {
        accountId: options?.accountId,
        limit: options?.limit ? String(options.limit) : undefined,
      },
    })
  )
