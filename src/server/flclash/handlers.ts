import { type AppEnv, type AppHono, createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { flclashRoutes } from "@shared/api-contract/routes/flclash"
import { ApiPath } from "@shared/api-path"
import type { Context } from "hono"
import {
  applyFlClashProfile,
  deleteFlClashBuilderProxyGroup,
  deleteFlClashBuilderSubscription,
  deleteFlClashProfile,
  getFlClashBuilderOverview,
  importFlClashBuilderFromRuntime,
  previewFlClashProfile,
  upsertFlClashBuilderProxyGroup,
  upsertFlClashBuilderSubscription,
  upsertFlClashProfile,
} from "./builder"
import {
  getFlClashLanSubscriptionStatus,
  serveFlClashLanSubscriptionYaml,
  updateFlClashLanSubscription,
} from "./lan-subscription"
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
  restartFlClashService,
  selectFlClashProxy,
  setFlClashMode,
  testFlClashProxyDelay,
  unpinFlClashProxy,
  updateFlClashProviders,
  upsertFlClashRuleSet,
} from "./service"

const respondNotFoundOrInternal = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  return mapped.status === 404
    ? c.json(mapped.body, 404)
    : c.json(mapped.body, 500)
}

const respondProviderFileError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 404:
      return c.json(mapped.body, 404)
    default:
      return c.json(mapped.body, 500)
  }
}

const respondMutationError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
      return c.json(mapped.body, 409)
    case 500:
      return c.json(mapped.body, 500)
  }
}

export const createFlClashApp = () =>
  createDomainApp()
    .openapi(flclashRoutes.getFlClashStatus, async (c) => {
      try {
        return c.json(await getFlClashStatus(), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(flclashRoutes.restartFlClash, async (c) => {
      try {
        return c.json({ message: await restartFlClashService() }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.setFlClashMode, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json({ message: await setFlClashMode(body.mode) }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashProxies, async (c) => {
      try {
        return c.json(await getFlClashProxies(), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(flclashRoutes.selectFlClashProxy, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(
          { message: await selectFlClashProxy(body.group, body.member) },
          200
        )
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.unpinFlClashProxy, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json({ message: await unpinFlClashProxy(body.group) }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.testFlClashProxyDelay, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await testFlClashProxyDelay(body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashConnections, async (c) => {
      try {
        return c.json(await getFlClashConnections(), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(flclashRoutes.closeFlClashConnection, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json({ message: await closeFlClashConnection(params.id) }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.closeAllFlClashConnections, async (c) => {
      try {
        return c.json({ message: await closeAllFlClashConnections() }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashProviders, async (c) => {
      try {
        return c.json(await readFlClashProviders(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.updateFlClashProviders, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await updateFlClashProviders(body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashProviderFile, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readFlClashProviderFile(query.id), 200)
      } catch (error) {
        return respondProviderFileError(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashRouting, async (c) => {
      try {
        return c.json(await readFlClashRouting(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashRuntimeConfig, async (c) => {
      try {
        return c.json(await readFlClashRuntimeConfig(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashRuleSets, (c) =>
      c.json(listFlClashRuleSets(), 200)
    )
    .openapi(flclashRoutes.upsertFlClashRuleSet, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await upsertFlClashRuleSet(params.slug, body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.deleteFlClashRuleSet, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json({ message: await deleteFlClashRuleSet(params.slug) }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.importFlClashRuleSet, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await importFlClashRuleSet(body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashGeosite, async (c) => {
      try {
        return c.json(await readFlClashGeosite(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashGeoip, async (c) => {
      try {
        return c.json(await readFlClashGeoip(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashGeoipDb, async (c) => {
      try {
        return c.json(await readFlClashGeoipDb(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashAsn, async (c) => {
      try {
        return c.json(await readFlClashAsn(), 200)
      } catch (error) {
        return respondNotFoundOrInternal(c, error)
      }
    })
    .openapi(flclashRoutes.getFlClashLanSubscription, async (c) => {
      try {
        return c.json(
          await getFlClashLanSubscriptionStatus({
            hostHeader: c.req.header("host"),
          }),
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(flclashRoutes.getFlClashBuilder, (c) => {
      try {
        return c.json(getFlClashBuilderOverview(), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(flclashRoutes.importFlClashBuilderRuntime, async (c) => {
      try {
        return c.json(await importFlClashBuilderFromRuntime(), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.upsertFlClashSubscription, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(upsertFlClashBuilderSubscription(body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.deleteFlClashSubscription, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(
          { message: deleteFlClashBuilderSubscription(query.id) },
          200
        )
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.upsertFlClashProxyGroup, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(upsertFlClashBuilderProxyGroup(body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.deleteFlClashProxyGroup, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(
          { message: deleteFlClashBuilderProxyGroup(query.name) },
          200
        )
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.upsertFlClashProfile, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(upsertFlClashProfile(params.id, body), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.deleteFlClashProfile, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json({ message: deleteFlClashProfile(params.id) }, 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.previewFlClashProfile, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(await previewFlClashProfile(params.id), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.applyFlClashProfile, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(await applyFlClashProfile(params.id), 200)
      } catch (error) {
        return respondMutationError(c, error)
      }
    })
    .openapi(flclashRoutes.updateFlClashLanSubscription, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(
          await updateFlClashLanSubscription(body.action, {
            hostHeader: c.req.header("host"),
          }),
          200
        )
      } catch (error) {
        return respondMutationError(c, error)
      }
    })

/**
 * 传输例外端点：直接返回标准 Mihomo classical YAML（text/yaml），
 * 供手机/局域网设备通过 Mihomo rule-providers 拉取。
 */
export const registerFlClashRuleSetYamlEndpoint = (app: AppHono): void => {
  app.get(ApiPath.flclashRuleSetYaml, (c) => {
    try {
      const slug = c.req.param("slug") ?? ""
      const yamlText = readFlClashRuleSetYaml(slug)
      return c.text(yamlText, 200, {
        "Content-Type": "text/yaml; charset=utf-8",
        "Cache-Control": "no-store",
      })
    } catch (error) {
      const handled = publicSystemError(error)
      return c.json(handled.body, handled.status)
    }
  })

  app.get(ApiPath.flclashLanSubYaml, async (c) => {
    try {
      const file = c.req.param("file") ?? ""
      const result = await serveFlClashLanSubscriptionYaml(file, {
        hostHeader: c.req.header("host"),
      })
      return c.text(result.yaml, 200, {
        "Content-Type": "text/yaml; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Disposition": `inline; filename="${result.filename}"`,
        "Profile-Update-Interval": "24",
      })
    } catch (error) {
      const handled = publicSystemError(error)
      return c.json(handled.body, handled.status)
    }
  })
}
