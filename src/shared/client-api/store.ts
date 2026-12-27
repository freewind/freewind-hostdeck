import type {
  StoreActionResponse,
  StoreApp,
  StoreCatalogResponse,
  StoreConfig,
  StoreInstallBody,
  StoreInstallResponse,
  StoreLocalStatusResponse,
  StoreStorageStatus,
  UpdateStoreConfigBody,
  UpsertStoreAppBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const storeApi = createDomainClient<"store">()
const storeApiFor = (hostId?: string) =>
  hostId ? createDomainClient<"store">(hostId) : storeApi

export type StoreConfigPayload = {
  config: StoreConfig
  storageStatus: StoreStorageStatus | null
}

export const fetchStoreConfig = async (): Promise<StoreConfigPayload> =>
  unwrapResponse<StoreConfigPayload>(await storeApi.api.store.config.$get())

export const updateStoreConfig = async (
  input: UpdateStoreConfigBody,
  hostId?: string
): Promise<StoreConfigPayload> =>
  unwrapResponse<StoreConfigPayload>(
    await storeApiFor(hostId).api.store.config.$put({ json: input })
  )

export const fetchStoreCatalog = async (): Promise<StoreCatalogResponse> =>
  unwrapResponse<StoreCatalogResponse>(await storeApi.api.store.catalog.$get())

export const upsertStoreApp = async (
  input: UpsertStoreAppBody
): Promise<StoreApp> =>
  unwrapResponse<StoreApp>(
    await storeApi.api.store.apps[":appId"].$put({
      param: { appId: input.id },
      json: input,
    })
  )

export const deleteStoreApp = async (
  appId: string
): Promise<StoreActionResponse> =>
  unwrapResponse<StoreActionResponse>(
    await storeApi.api.store.apps[":appId"].$delete({ param: { appId } })
  )

export const deleteStoreRelease = async (
  appId: string,
  releaseId: string
): Promise<StoreActionResponse> =>
  unwrapResponse<StoreActionResponse>(
    await storeApi.api.store.apps[":appId"].releases[":releaseId"].$delete({
      param: { appId, releaseId },
    })
  )

export const fetchStoreLocalStatus =
  async (): Promise<StoreLocalStatusResponse> =>
    unwrapResponse<StoreLocalStatusResponse>(
      await storeApi.api.store["local-status"].$get()
    )

export const installStoreRelease = async (
  input: StoreInstallBody,
  hostId?: string
): Promise<StoreInstallResponse> =>
  unwrapResponse<StoreInstallResponse>(
    await storeApiFor(hostId).api.store["local-install"].$post({ json: input })
  )
