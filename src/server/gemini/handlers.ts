import { createDomainApp, respondPublicError } from "@server/common/hono"
import { geminiRoutes } from "@shared/api-contract/routes/gemini"
import {
  exportGeminiSession,
  getGeminiOverview,
  listGeminiSessions,
  readGeminiConfigFile,
  saveGeminiConfigFile,
} from "./service"

export const createGeminiApp = () =>
  createDomainApp()
    .openapi(geminiRoutes.getGeminiOverview, async (c) => {
      try {
        return c.json(await getGeminiOverview(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(geminiRoutes.readGeminiFile, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readGeminiConfigFile(query.path), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(geminiRoutes.saveGeminiFile, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(
          await saveGeminiConfigFile(body.relativePath, body.content),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(geminiRoutes.listGeminiSessions, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(listGeminiSessions(query.source, query.q), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(geminiRoutes.exportGeminiSession, (c) => {
      const params = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(
          exportGeminiSession(params.source, params.id, query.format),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
