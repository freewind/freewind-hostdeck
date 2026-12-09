import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { OpenAPIHono } from "@hono/zod-openapi"
import { openApiRoutes } from "@shared/api-contract"
import { stringify } from "yaml"

const projectRoot = join(import.meta.dirname, "..")
const outputPath = join(projectRoot, "generated", "openapi.yaml")

const docApp = new OpenAPIHono()
for (const route of Object.values(openApiRoutes)) {
  docApp.openAPIRegistry.registerPath(route)
}

const document = docApp.getOpenAPI31Document({
  openapi: "3.1.0",
  info: {
    title: "Freewind Computer Manager",
    version: "0.0.1",
  },
  // 路由路径本身已含 /api 前缀，所以 server 用同源根路径。
  servers: [{ url: "/", description: "同源（dev 与生产都共用一个端口）" }],
})

mkdirSync(dirname(outputPath), { recursive: true })
writeFileSync(outputPath, stringify(document))

console.log(`已写出 ${outputPath}`)
