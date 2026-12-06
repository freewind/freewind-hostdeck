import { publicSystemError } from "@server/common/public-error"
import type {
  ImportFlClashRuleSetBody,
  SelectFlClashProxyBody,
  SetFlClashModeBody,
  TestFlClashProxyDelayBody,
  UpsertFlClashRuleSetBody,
} from "@shared/api-contract"
import { contract } from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import type express from "express"
import {
  closeAllFlClashConnections,
  closeFlClashConnection,
  deleteFlClashRuleSet,
  getFlClashConnections,
  getFlClashProxies,
  getFlClashStatus,
  importFlClashRuleSet,
  listFlClashRuleSets,
  readFlClashAsn,
  readFlClashGeoip,
  readFlClashGeoipDb,
  readFlClashGeosite,
  readFlClashProviderFile,
  readFlClashProviders,
  readFlClashRouting,
  readFlClashRuleSetYaml,
  readFlClashRuntimeConfig,
  selectFlClashProxy,
  setFlClashMode,
  testFlClashProxyDelay,
  upsertFlClashRuleSet,
} from "./service"

export const flclashContract = {
  getFlClashStatus: contract.getFlClashStatus,
  setFlClashMode: contract.setFlClashMode,
  getFlClashProxies: contract.getFlClashProxies,
  selectFlClashProxy: contract.selectFlClashProxy,
  testFlClashProxyDelay: contract.testFlClashProxyDelay,
  getFlClashConnections: contract.getFlClashConnections,
  closeFlClashConnection: contract.closeFlClashConnection,
  closeAllFlClashConnections: contract.closeAllFlClashConnections,
  getFlClashProviders: contract.getFlClashProviders,
  getFlClashProviderFile: contract.getFlClashProviderFile,
  getFlClashRouting: contract.getFlClashRouting,
  getFlClashRuntimeConfig: contract.getFlClashRuntimeConfig,
  getFlClashRuleSets: contract.getFlClashRuleSets,
  upsertFlClashRuleSet: contract.upsertFlClashRuleSet,
  deleteFlClashRuleSet: contract.deleteFlClashRuleSet,
  importFlClashRuleSet: contract.importFlClashRuleSet,
  getFlClashGeosite: contract.getFlClashGeosite,
  getFlClashGeoip: contract.getFlClashGeoip,
  getFlClashGeoipDb: contract.getFlClashGeoipDb,
  getFlClashAsn: contract.getFlClashAsn,
}

export const flclashRouter = {
  getFlClashStatus: async () => ({
    status: 200 as const,
    body: await getFlClashStatus(),
  }),
  setFlClashMode: async ({ body }: { body: SetFlClashModeBody }) => {
    try {
      return {
        status: 200 as const,
        body: { message: await setFlClashMode(body.mode) },
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashProxies: async () => ({
    status: 200 as const,
    body: await getFlClashProxies(),
  }),
  selectFlClashProxy: async ({ body }: { body: SelectFlClashProxyBody }) => {
    try {
      return {
        status: 200 as const,
        body: { message: await selectFlClashProxy(body.group, body.member) },
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  testFlClashProxyDelay: async ({
    body,
  }: {
    body: TestFlClashProxyDelayBody
  }) => {
    try {
      return {
        status: 200 as const,
        body: await testFlClashProxyDelay(body),
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashConnections: async () => ({
    status: 200 as const,
    body: await getFlClashConnections(),
  }),
  closeFlClashConnection: async ({ params }: { params: { id: string } }) => {
    try {
      return {
        status: 200 as const,
        body: { message: await closeFlClashConnection(params.id) },
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  closeAllFlClashConnections: async () => {
    try {
      return {
        status: 200 as const,
        body: { message: await closeAllFlClashConnections() },
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashProviders: async () => {
    try {
      return { status: 200 as const, body: await readFlClashProviders() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashProviderFile: async ({ query }: { query: { id: string } }) => {
    try {
      return {
        status: 200 as const,
        body: await readFlClashProviderFile(query.id),
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashRouting: async () => {
    try {
      return { status: 200 as const, body: await readFlClashRouting() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashRuntimeConfig: async () => {
    try {
      return { status: 200 as const, body: await readFlClashRuntimeConfig() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashRuleSets: async () => ({
    status: 200 as const,
    body: listFlClashRuleSets(),
  }),
  upsertFlClashRuleSet: async ({
    params,
    body,
  }: {
    params: { slug: string }
    body: UpsertFlClashRuleSetBody
  }) => {
    try {
      return {
        status: 200 as const,
        body: await upsertFlClashRuleSet(params.slug, body),
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  deleteFlClashRuleSet: async ({ params }: { params: { slug: string } }) => {
    try {
      return {
        status: 200 as const,
        body: { message: await deleteFlClashRuleSet(params.slug) },
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  importFlClashRuleSet: async ({
    body,
  }: {
    body: ImportFlClashRuleSetBody
  }) => {
    try {
      return {
        status: 200 as const,
        body: await importFlClashRuleSet(body),
      }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashGeosite: async () => {
    try {
      return { status: 200 as const, body: await readFlClashGeosite() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashGeoip: async () => {
    try {
      return { status: 200 as const, body: await readFlClashGeoip() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashGeoipDb: async () => {
    try {
      return { status: 200 as const, body: await readFlClashGeoipDb() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
  getFlClashAsn: async () => {
    try {
      return { status: 200 as const, body: await readFlClashAsn() }
    } catch (error) {
      return publicSystemError(error)
    }
  },
}

/**
 * 传输例外端点：直接返回标准 Mihomo classical YAML（text/yaml），
 * 挂载在 auth.middleware 之后，供手机/局域网设备通过 Mihomo rule-providers header 鉴权拉取。
 */
export const registerFlClashRuleSetYamlEndpoint = (
  app: express.Express
): void => {
  app.get(ApiPath.flclashRuleSetYaml, (request, response) => {
    try {
      const slug = String(request.params.slug ?? "")
      const yamlText = readFlClashRuleSetYaml(slug)
      response
        .status(200)
        .setHeader("Content-Type", "text/yaml; charset=utf-8")
        .setHeader("Cache-Control", "no-store")
        .send(yamlText)
    } catch (error) {
      const handled = publicSystemError(error)
      response.status(handled.status).json(handled.body)
    }
  })
}
