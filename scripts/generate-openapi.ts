import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { OpenAPIHono } from "@hono/zod-openapi"
import { openApiRoutes } from "@shared/api-contract"
import { FEATURE_KEYS, FEATURE_LABELS } from "@shared/features"
import { stringify } from "yaml"

const projectRoot = join(import.meta.dirname, "..")
const outputPath = join(projectRoot, "generated", "openapi.yaml")

const EXTRA_TAG_ORDER = [
  "AI 助手",
  "协作",
  "后台任务",
  "磁盘与端口",
  "系统配置与监控",
] as const

/** 根据路径前缀把接口归入对应页面（功能域）标签，与前端侧栏菜单保持一致。 */
const resolvePageTag = (path: string): string => {
  const segments = path.split("/").filter(Boolean)
  const domain = segments[0] === "api" ? segments[1] : segments[0]
  if (!domain) return "系统配置与监控"

  const prefixToTag: Record<string, string> = {
    dashboard: FEATURE_LABELS.overview,
    overview: FEATURE_LABELS.overview,
    files: FEATURE_LABELS.files,
    "fs-index": FEATURE_LABELS["fs-index"],
    processes: FEATURE_LABELS.processes,
    traffic: FEATURE_LABELS.traffic,
    media: FEATURE_LABELS.media,
    pi: FEATURE_LABELS.pi,
    "pi-daemon": FEATURE_LABELS["pi-daemon"],
    gemini: FEATURE_LABELS.gemini,
    "ai-topics": FEATURE_LABELS["ai-topics"],
    "ai-topic": FEATURE_LABELS["ai-topics"],
    "ai-call": FEATURE_LABELS["ai-call"],
    "ai-assistant": "AI 助手",
    "mcp-servers": FEATURE_LABELS["mcp-servers"],
    "mcp-bridge": FEATURE_LABELS["mcp-bridge"],
    frp: FEATURE_LABELS.frp,
    caddy: FEATURE_LABELS.caddy,
    flclash: FEATURE_LABELS.flclash,
    "mihomo-traffic": FEATURE_LABELS.flclash,
    "system-services": FEATURE_LABELS["system-services"],
    docker: FEATURE_LABELS.docker,
    database: FEATURE_LABELS.database,
    "database-backups": FEATURE_LABELS.database,
    hardware: FEATURE_LABELS.hardware,
    cleanup: FEATURE_LABELS.cleanup,
    network: FEATURE_LABELS.network,
    apps: FEATURE_LABELS.apps,
    firewall: FEATURE_LABELS.firewall,
    permissions: FEATURE_LABELS.permissions,
    certificates: FEATURE_LABELS.certificates,
    hosts: FEATURE_LABELS.hosts,
    "self-inspect": FEATURE_LABELS["self-inspect"],
    collaboration: "协作",
    tasks: "后台任务",
    disks: "磁盘与端口",
    ports: "磁盘与端口",
    health: "系统配置与监控",
    logduck: "系统配置与监控",
    "server-config": "系统配置与监控",
  }

  return prefixToTag[domain] ?? "系统配置与监控"
}

const docApp = new OpenAPIHono()
const usedTags = new Set<string>()
for (const route of Object.values(openApiRoutes)) {
  const pageTag = resolvePageTag(route.path)
  usedTags.add(pageTag)
  docApp.openAPIRegistry.registerPath({
    ...route,
    tags: [pageTag],
  })
}

const orderedTagNames = [
  ...FEATURE_KEYS.map((key) => FEATURE_LABELS[key]),
  ...EXTRA_TAG_ORDER,
].filter((name) => usedTags.has(name))

const document = docApp.getOpenAPI31Document({
  openapi: "3.1.0",
  info: {
    title: "Freewind HostDeck",
    version: "0.0.1",
  },
  tags: orderedTagNames.map((name) => ({ name })),
  // 路由路径本身已含 /api 前缀，所以 server 用同源根路径。
  servers: [{ url: "/", description: "同源（dev 与生产都共用一个端口）" }],
})

mkdirSync(dirname(outputPath), { recursive: true })
writeFileSync(outputPath, stringify(document))

console.log(`已写出 ${outputPath}`)
