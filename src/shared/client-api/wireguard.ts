import type {
  ActionResponse,
  WireguardOverview,
  WireguardPingBody,
  WireguardPingResult,
  WireguardRestartInterfaceBody,
  WireguardTopology,
  WireguardUnbanBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const wireguardApi = createDomainClient<"wireguard">()

export const fetchWireguardOverview = async (): Promise<WireguardOverview> =>
  unwrapResponse<WireguardOverview>(
    await wireguardApi.api.wireguard.overview.$get()
  )

export const fetchWireguardTopology = async (): Promise<WireguardTopology> =>
  unwrapResponse<WireguardTopology>(
    await wireguardApi.api.wireguard.topology.$get()
  )

export const pingWireguardPeer = async (
  input: WireguardPingBody
): Promise<WireguardPingResult> =>
  unwrapResponse<WireguardPingResult>(
    await wireguardApi.api.wireguard.ping.$post({ json: input })
  )

export const restartWireguardInterface = async (
  input: WireguardRestartInterfaceBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await wireguardApi.api.wireguard.interface.restart.$post({ json: input })
  )

export const restartXrayService = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await wireguardApi.api.wireguard.xray.restart.$post()
  )

export const restartHysteria2Service = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await wireguardApi.api.wireguard.hysteria2.restart.$post()
  )

export const unbanFail2banIp = async (
  input: WireguardUnbanBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await wireguardApi.api.wireguard.fail2ban.unban.$post({ json: input })
  )

/** 全局视图定向操作：显式指定目标 hostId，经控制端同源代理发往单台主机。 */
export const unbanFail2banIpOnHost = async (
  hostId: string,
  input: WireguardUnbanBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await createDomainClient<"wireguard">(
      hostId
    ).api.wireguard.fail2ban.unban.$post({
      json: input,
    })
  )

export const restartXrayServiceOnHost = async (
  hostId: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await createDomainClient<"wireguard">(
      hostId
    ).api.wireguard.xray.restart.$post()
  )

export const restartHysteria2ServiceOnHost = async (
  hostId: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await createDomainClient<"wireguard">(
      hostId
    ).api.wireguard.hysteria2.restart.$post()
  )

export const restartWireguardInterfaceOnHost = async (
  hostId: string,
  input: WireguardRestartInterfaceBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await createDomainClient<"wireguard">(
      hostId
    ).api.wireguard.interface.restart.$post({
      json: input,
    })
  )
