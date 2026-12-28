import type {
  ActionResponse,
  AddModemDhcpStaticBody,
  DeleteModemDhcpStaticBody,
  ModemConfigView,
  ModemOverview,
  ModemTestResult,
  SetModemLedBody,
  SetModemSecurityBody,
  TestModemConnectionBody,
  UpdateModemConfigBody,
  UpdateModemDhcpStaticBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const modemApi = createDomainClient<"modem">()

export const fetchModemOverview = async (): Promise<ModemOverview> =>
  unwrapResponse<ModemOverview>(await modemApi.api.modem.overview.$get())

export const fetchModemConfig = async (): Promise<ModemConfigView> =>
  unwrapResponse<ModemConfigView>(await modemApi.api.modem.config.$get())

export const updateModemConfig = async (
  input: UpdateModemConfigBody
): Promise<ModemConfigView> =>
  unwrapResponse<ModemConfigView>(
    await modemApi.api.modem.config.$put({ json: input })
  )

export const testModemConnection = async (
  input: TestModemConnectionBody = {}
): Promise<ModemTestResult> =>
  unwrapResponse<ModemTestResult>(
    await modemApi.api.modem.test.$post({ json: input })
  )

export const setModemSecurity = async (
  input: SetModemSecurityBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await modemApi.api.modem.security.$post({ json: input })
  )

export const setModemLed = async (
  input: SetModemLedBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await modemApi.api.modem.led.$post({ json: input })
  )

export const rebootModem = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(await modemApi.api.modem.reboot.$post())

export const addModemDhcpStatic = async (
  input: AddModemDhcpStaticBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await modemApi.api.modem["dhcp-static"].$post({ json: input })
  )

export const updateModemDhcpStatic = async (
  input: UpdateModemDhcpStaticBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await modemApi.api.modem["dhcp-static"].$put({ json: input })
  )

export const deleteModemDhcpStatic = async (
  input: DeleteModemDhcpStaticBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await modemApi.api.modem["dhcp-static"].delete.$post({ json: input })
  )
