import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  NetworkActionResponseSchema,
  NetworkOverviewSchema,
  SetNetworkDnsBodySchema,
  SetNetworkIpv4BodySchema,
} from "../schemas/network"

const errors = errorResponses(400, 409, 500)

export const networkRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.networkOverview),
    summary: "获取网络概览",
    responses: {
      200: jsonContent(NetworkOverviewSchema, "网络概览"),
      ...errors,
    },
  }),
  setDns: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.networkDns),
    summary: "设置 DNS",
    request: { body: jsonBody(SetNetworkDnsBodySchema) },
    responses: {
      200: jsonContent(NetworkActionResponseSchema, "DNS 设置结果"),
      ...errors,
    },
  }),
  setIpv4: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.networkIpv4),
    summary: "设置 IPv4",
    request: { body: jsonBody(SetNetworkIpv4BodySchema) },
    responses: {
      200: jsonContent(NetworkActionResponseSchema, "IPv4 设置结果"),
      ...errors,
    },
  }),
} as const
