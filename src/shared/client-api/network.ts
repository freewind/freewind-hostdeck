import type {
  NetworkActionResponse,
  NetworkOverview,
  SetNetworkDnsBody,
  SetNetworkIpv4Body,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const networkApi = createDomainClient<"network">()

export const fetchNetworkOverview = async (): Promise<NetworkOverview> =>
  unwrapResponse<NetworkOverview>(await networkApi.api.network.overview.$get())

export const setNetworkDns = async (
  input: SetNetworkDnsBody
): Promise<NetworkActionResponse> =>
  unwrapResponse<NetworkActionResponse>(
    await networkApi.api.network.dns.$post({ json: input })
  )

export const setNetworkIpv4 = async (
  input: SetNetworkIpv4Body
): Promise<NetworkActionResponse> =>
  unwrapResponse<NetworkActionResponse>(
    await networkApi.api.network.ipv4.$post({ json: input })
  )
