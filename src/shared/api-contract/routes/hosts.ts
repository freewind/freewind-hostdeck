import { ApiPath, toContractPath } from "@shared/api-path"
import { c } from "../init"
import { ActionResponseSchema, ApiErrorSchema } from "../schemas/common"
import {
  CreateHostBodySchema,
  HostBeaconResponseSchema,
  HostIdentityResponseSchema,
  HostIdPathParamsSchema,
  HostsDiscoverResponseSchema,
  HostsOverviewResponseSchema,
  HostTestResultSchema,
  LocalHostInfoSchema,
  RemoteHostSummarySchema,
  TestHostBodySchema,
  UpdateHostBodySchema,
  UpdateLocalHostBodySchema,
} from "../schemas/hosts"

const errorResponses = {
  400: ApiErrorSchema,
  404: ApiErrorSchema,
  409: ApiErrorSchema,
  500: ApiErrorSchema,
} as const

export const hostsRoutes = {
  listHosts: {
    method: "GET",
    path: toContractPath(ApiPath.hosts),
    responses: {
      200: HostsOverviewResponseSchema,
      500: ApiErrorSchema,
    },
  },
  updateLocalHost: {
    method: "PATCH",
    path: toContractPath(ApiPath.hostsLocal),
    body: UpdateLocalHostBodySchema,
    responses: {
      200: LocalHostInfoSchema,
      ...errorResponses,
    },
  },
  discoverHosts: {
    method: "POST",
    path: toContractPath(ApiPath.hostsDiscover),
    body: c.noBody(),
    responses: {
      200: HostsDiscoverResponseSchema,
      500: ApiErrorSchema,
    },
  },
  getHostBeacon: {
    method: "GET",
    path: toContractPath(ApiPath.hostsBeacon),
    responses: {
      200: HostBeaconResponseSchema,
      500: ApiErrorSchema,
    },
  },
  getHostSelf: {
    method: "GET",
    path: toContractPath(ApiPath.hostsSelf),
    responses: {
      200: HostIdentityResponseSchema,
      500: ApiErrorSchema,
    },
  },
  createHost: {
    method: "POST",
    path: toContractPath(ApiPath.hosts),
    body: CreateHostBodySchema,
    responses: {
      201: RemoteHostSummarySchema,
      ...errorResponses,
    },
  },
  updateHost: {
    method: "PATCH",
    path: toContractPath(ApiPath.host),
    pathParams: HostIdPathParamsSchema,
    body: UpdateHostBodySchema,
    responses: {
      200: RemoteHostSummarySchema,
      ...errorResponses,
    },
  },
  deleteHost: {
    method: "DELETE",
    path: toContractPath(ApiPath.host),
    pathParams: HostIdPathParamsSchema,
    responses: {
      200: ActionResponseSchema,
      ...errorResponses,
    },
  },
  testHostConnection: {
    method: "POST",
    path: toContractPath(ApiPath.hostsTest),
    body: TestHostBodySchema,
    responses: {
      200: HostTestResultSchema,
      ...errorResponses,
    },
  },
} as const
