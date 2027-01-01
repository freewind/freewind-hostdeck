import type { OpenAPIHono, RouteConfig } from "@hono/zod-openapi"
import type { Env, Hono, Schema } from "hono"
import type { accountsRoutes } from "./routes/accounts"
import type { aiAssistantRoutes } from "./routes/ai-assistant"
import type { aiCallRoutes } from "./routes/ai-call"
import type { aiGroupRoutes } from "./routes/ai-group"
import type { aiPersonasRoutes } from "./routes/ai-personas"
import type { aiTopicRoutes } from "./routes/ai-topic"
import type { androidRoutes } from "./routes/android"
import type { androidQqRoutes } from "./routes/android-qq"
import type { appsRoutes } from "./routes/apps"
import type { caddyRoutes } from "./routes/caddy"
import type { certificatesRoutes } from "./routes/certificates"
import type { chatExportRoutes } from "./routes/chat-export"
import type { cleanupRoutes } from "./routes/cleanup"
import type { collaborationRoutes } from "./routes/collaboration"
import type { dashboardRoutes } from "./routes/dashboard"
import type { databaseRoutes } from "./routes/database"
import type { databaseBackupRoutes } from "./routes/database-backups"
import type { disksRoutes } from "./routes/disks"
import type { dockerRoutes } from "./routes/docker"
import type { downloadsRoutes } from "./routes/downloads"
import type { egoLiteRoutes } from "./routes/ego-lite"
import type { fileSyncRoutes } from "./routes/file-sync"
import type { filesRoutes } from "./routes/files"
import type { firewallRoutes } from "./routes/firewall"
import type { flclashRoutes } from "./routes/flclash"
import type { frpRoutes } from "./routes/frp"
import type { fsIndexRoutes } from "./routes/fs-index"
import type { geminiRoutes } from "./routes/gemini"
import type { globalRoutes } from "./routes/global"
import type { googleRoutes } from "./routes/google"
import type { groupStageRoutes } from "./routes/group-stage"
import type { hackintoshRoutes } from "./routes/hackintosh"
import type { hardwareRoutes } from "./routes/hardware"
import type { healthRoutes } from "./routes/health"
import type { hostsRoutes } from "./routes/hosts"
import type { iosRoutes } from "./routes/ios"
import type { linuxQqRoutes } from "./routes/linux-qq"
import type { logduckRoutes } from "./routes/logduck"
import type { mcpBridgeRoutes } from "./routes/mcp-bridge"
import type { mcpServersRoutes } from "./routes/mcp-servers"
import type { mediaRoutes } from "./routes/media"
import type { mediaExportRoutes } from "./routes/media-export"
import type { mihomoTrafficRoutes } from "./routes/mihomo-traffic"
import type { modemRoutes } from "./routes/modem"
import type { napcatRoutes } from "./routes/napcat"
import type { networkRoutes } from "./routes/network"
import type { notificationsRoutes } from "./routes/notifications"
import type { ocrRoutes } from "./routes/ocr"
import type { passwordVaultRoutes } from "./routes/password-vault"
import type { permissionsRoutes } from "./routes/permissions"
import type { piRoutes } from "./routes/pi"
import type { piDaemonRoutes } from "./routes/pi-daemon"
import type { portsRoutes } from "./routes/ports"
import type { processesRoutes } from "./routes/processes"
import type { proxyLinesRoutes } from "./routes/proxy-lines"
import type { routeTraceRoutes } from "./routes/route-trace"
import type { schedulesRoutes } from "./routes/schedules"
import type { selfInspectRoutes } from "./routes/self-inspect"
import type { serverConfigRoutes } from "./routes/server-config"
import type { softwareRepoRoutes } from "./routes/software-repo"
import type { storeRoutes } from "./routes/store"
import type { systemServicesRoutes } from "./routes/system-services"
import type { tasksRoutes } from "./routes/tasks"
import type { toolsRoutes } from "./routes/tools"
import type { trafficRoutes } from "./routes/traffic"
import type { urlcapRoutes } from "./routes/urlcap"
import type { wireguardRoutes } from "./routes/wireguard"

type UnionToIntersection<U> = (
  U extends unknown
    ? (value: U) => void
    : never
) extends (value: infer I) => void
  ? I
  : never

declare const openApiInstance: OpenAPIHono<Env>

type RouteAppSchema<R extends RouteConfig> =
  ReturnType<typeof openApiInstance.openapi<R>> extends OpenAPIHono<
    Env,
    infer S,
    "/"
  >
    ? S
    : never

type ContractApp<Routes extends Record<string, RouteConfig>> = Hono<
  Env,
  Extract<
    UnionToIntersection<
      {
        [K in keyof Routes]: RouteAppSchema<Routes[K]>
      }[keyof Routes]
    >,
    Schema
  >,
  "/"
>

/** 由 OpenAPI 路由契约直接派生的各域 Hono 客户端类型映射（供 hc 使用）。 */
export type ContractDomainApps = {
  hosts: ContractApp<typeof hostsRoutes>
  serverConfig: ContractApp<typeof serverConfigRoutes>
  health: ContractApp<typeof healthRoutes>
  mcpBridge: ContractApp<typeof mcpBridgeRoutes>
  mcpServers: ContractApp<typeof mcpServersRoutes>
  hardware: ContractApp<typeof hardwareRoutes>
  hackintosh: ContractApp<typeof hackintoshRoutes>
  flclash: ContractApp<typeof flclashRoutes>
  proxyLines: ContractApp<typeof proxyLinesRoutes>
  routeTrace: ContractApp<typeof routeTraceRoutes>
  dashboard: ContractApp<typeof dashboardRoutes>
  fsIndex: ContractApp<typeof fsIndexRoutes>
  files: ContractApp<typeof filesRoutes>
  fileSync: ContractApp<typeof fileSyncRoutes>
  databaseBackups: ContractApp<typeof databaseBackupRoutes>
  docker: ContractApp<typeof dockerRoutes>
  downloads: ContractApp<typeof downloadsRoutes>
  egoLite: ContractApp<typeof egoLiteRoutes>
  android: ContractApp<typeof androidRoutes>
  ios: ContractApp<typeof iosRoutes>
  frp: ContractApp<typeof frpRoutes>
  caddy: ContractApp<typeof caddyRoutes>
  ports: ContractApp<typeof portsRoutes>
  pi: ContractApp<typeof piRoutes>
  piDaemon: ContractApp<typeof piDaemonRoutes>
  gemini: ContractApp<typeof geminiRoutes>
  google: ContractApp<typeof googleRoutes>
  aiAssistant: ContractApp<typeof aiAssistantRoutes>
  aiTopic: ContractApp<typeof aiTopicRoutes>
  aiCall: ContractApp<typeof aiCallRoutes>
  aiGroup: ContractApp<typeof aiGroupRoutes>
  aiPersonas: ContractApp<typeof aiPersonasRoutes>
  processes: ContractApp<typeof processesRoutes>
  systemServices: ContractApp<typeof systemServicesRoutes>
  schedules: ContractApp<typeof schedulesRoutes>
  permissions: ContractApp<typeof permissionsRoutes>
  certificates: ContractApp<typeof certificatesRoutes>
  passwordVault: ContractApp<typeof passwordVaultRoutes>
  accounts: ContractApp<typeof accountsRoutes>
  media: ContractApp<typeof mediaRoutes>
  mediaExport: ContractApp<typeof mediaExportRoutes>
  chatExport: ContractApp<typeof chatExportRoutes>
  androidQq: ContractApp<typeof androidQqRoutes>
  linuxQq: ContractApp<typeof linuxQqRoutes>
  napcat: ContractApp<typeof napcatRoutes>
  mihomoTraffic: ContractApp<typeof mihomoTrafficRoutes>
  urlcap: ContractApp<typeof urlcapRoutes>
  modem: ContractApp<typeof modemRoutes>
  traffic: ContractApp<typeof trafficRoutes>
  tasks: ContractApp<typeof tasksRoutes>
  tools: ContractApp<typeof toolsRoutes>
  database: ContractApp<typeof databaseRoutes>
  collaboration: ContractApp<typeof collaborationRoutes>
  disks: ContractApp<typeof disksRoutes>
  cleanup: ContractApp<typeof cleanupRoutes>
  network: ContractApp<typeof networkRoutes>
  apps: ContractApp<typeof appsRoutes>
  softwareRepo: ContractApp<typeof softwareRepoRoutes>
  store: ContractApp<typeof storeRoutes>
  firewall: ContractApp<typeof firewallRoutes>
  wireguard: ContractApp<typeof wireguardRoutes>
  global: ContractApp<typeof globalRoutes>
  groupStage: ContractApp<typeof groupStageRoutes>
  ocr: ContractApp<typeof ocrRoutes>
  notifications: ContractApp<typeof notificationsRoutes>
  logduck: ContractApp<typeof logduckRoutes>
  selfInspect: ContractApp<typeof selfInspectRoutes>
}
