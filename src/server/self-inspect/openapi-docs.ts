import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import type { AppHono } from "../common/hono"
import { PROJECT_ROOT } from "../env"

const OPENAPI_PATH = resolve(PROJECT_ROOT, "generated", "openapi.yaml")
const COMPONENT_DOCS_PATH = resolve(PROJECT_ROOT, "dist", "component-docs.json")

const INDEX_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>HostDeck API Reference</title>
    <style>
      body { margin: 0; }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
    <script>
      Scalar.createApiReference('#app', {
        url: '/api-docs/openapi.yaml',
        theme: 'default',
        layout: 'modern',
        defaultHttpClient: {
          targetKey: 'js',
          clientKey: 'fetch',
        },
      })
    </script>
  </body>
</html>`

/** 在 Hono 服务端挂载 Scalar API Reference 与 generated/openapi.yaml，开发与生产同源可用。 */
export const registerOpenApiDocsEndpoint = (app: AppHono): void => {
  app.get("/api-docs/openapi.yaml", (c) => {
    if (!existsSync(OPENAPI_PATH)) {
      return c.text(
        "generated/openapi.yaml 不存在，请先运行 pnpm generate:openapi",
        404
      )
    }
    const content = readFileSync(OPENAPI_PATH, "utf8")
    return c.body(content, 200, {
      "Content-Type": "application/yaml; charset=utf-8",
    })
  })

  app.get("/api-docs/components.json", (c) => {
    if (!existsSync(COMPONENT_DOCS_PATH)) {
      return c.json(
        {
          error:
            "dist/component-docs.json 不存在，请先运行 pnpm generate:components",
        },
        404
      )
    }
    const content = readFileSync(COMPONENT_DOCS_PATH, "utf8")
    return c.body(content, 200, {
      "Content-Type": "application/json; charset=utf-8",
    })
  })

  app.get("/api-docs", (c) => c.html(INDEX_HTML))
  app.get("/api-docs/", (c) => c.html(INDEX_HTML))
}
