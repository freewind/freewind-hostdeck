import { accountsRoutes } from "./routes/accounts"
import { aiAssistantRoutes } from "./routes/ai-assistant"
import { aiCallRoutes } from "./routes/ai-call"
import { aiGroupRoutes } from "./routes/ai-group"
import { aiPersonasRoutes } from "./routes/ai-personas"
import { aiTopicRoutes } from "./routes/ai-topic"
import { androidRoutes } from "./routes/android"
import { androidQqRoutes } from "./routes/android-qq"
import { appsRoutes } from "./routes/apps"
import { caddyRoutes } from "./routes/caddy"
import { certificatesRoutes } from "./routes/certificates"
import { chatExportRoutes } from "./routes/chat-export"
import { cleanupRoutes } from "./routes/cleanup"
import { collaborationRoutes } from "./routes/collaboration"
import { dashboardRoutes } from "./routes/dashboard"
import { databaseRoutes } from "./routes/database"
import { databaseBackupRoutes } from "./routes/database-backups"
import { disksRoutes } from "./routes/disks"
import { dockerRoutes } from "./routes/docker"
import { downloadsRoutes } from "./routes/downloads"
import { egoLiteRoutes } from "./routes/ego-lite"
import { fileSyncRoutes } from "./routes/file-sync"
import { filesRoutes } from "./routes/files"
import { firewallRoutes } from "./routes/firewall"
import { flclashRoutes } from "./routes/flclash"
import { frpRoutes } from "./routes/frp"
import { fsIndexRoutes } from "./routes/fs-index"
import { geminiRoutes } from "./routes/gemini"
import { globalRoutes } from "./routes/global"
import { googleRoutes } from "./routes/google"
import { groupStageRoutes } from "./routes/group-stage"
import { hackintoshRoutes } from "./routes/hackintosh"
import { hardwareRoutes } from "./routes/hardware"
import { healthRoutes } from "./routes/health"
import { hostsRoutes } from "./routes/hosts"
import { iosRoutes } from "./routes/ios"
import { linuxQqRoutes } from "./routes/linux-qq"
import { logduckRoutes } from "./routes/logduck"
import { mcpBridgeRoutes } from "./routes/mcp-bridge"
import { mcpServersRoutes } from "./routes/mcp-servers"
import { mediaRoutes } from "./routes/media"
import { mediaExportRoutes } from "./routes/media-export"
import { mihomoTrafficRoutes } from "./routes/mihomo-traffic"
import { modemRoutes } from "./routes/modem"
import { napcatRoutes } from "./routes/napcat"
import { networkRoutes } from "./routes/network"
import { notificationsRoutes } from "./routes/notifications"
import { ocrRoutes } from "./routes/ocr"
import { passwordVaultRoutes } from "./routes/password-vault"
import { permissionsRoutes } from "./routes/permissions"
import { piRoutes } from "./routes/pi"
import { piDaemonRoutes } from "./routes/pi-daemon"
import { portsRoutes } from "./routes/ports"
import { processesRoutes } from "./routes/processes"
import { proxyLinesRoutes } from "./routes/proxy-lines"
import { routeTraceRoutes } from "./routes/route-trace"
import { schedulesRoutes } from "./routes/schedules"
import { selfInspectRoutes } from "./routes/self-inspect"
import { serverConfigRoutes } from "./routes/server-config"
import { softwareRepoRoutes } from "./routes/software-repo"
import { storeRoutes } from "./routes/store"
import { systemServicesRoutes } from "./routes/system-services"
import { tasksRoutes } from "./routes/tasks"
import { toolsRoutes } from "./routes/tools"
import { trafficRoutes } from "./routes/traffic"
import { urlcapRoutes } from "./routes/urlcap"
import { wireguardRoutes } from "./routes/wireguard"

/** 按域拆到 routes/ 下，这里汇总为 OpenAPI 文档生成用的全量路由表。 */
export const openApiRoutes = {
  ...healthRoutes,
  ...hostsRoutes,
  ...serverConfigRoutes,
  ...hardwareRoutes,
  ...hackintoshRoutes,
  ...flclashRoutes,
  ...proxyLinesRoutes,
  ...routeTraceRoutes,
  ...dockerRoutes,
  ...downloadsRoutes,
  ...egoLiteRoutes,
  ...androidRoutes,
  ...androidQqRoutes,
  ...linuxQqRoutes,
  ...iosRoutes,
  ...trafficRoutes,
  ...dashboardRoutes,
  ...portsRoutes,
  ...piRoutes,
  ...piDaemonRoutes,
  ...geminiRoutes,
  ...googleRoutes,
  ...aiAssistantRoutes,
  ...aiTopicRoutes,
  ...aiCallRoutes,
  ...aiGroupRoutes,
  ...aiPersonasRoutes,
  ...filesRoutes,
  ...fileSyncRoutes,
  ...fsIndexRoutes,
  ...processesRoutes,
  ...systemServicesRoutes,
  ...schedulesRoutes,
  ...frpRoutes,
  ...caddyRoutes,
  ...tasksRoutes,
  ...toolsRoutes,
  ...databaseRoutes,
  ...databaseBackupRoutes,
  ...collaborationRoutes,
  ...mcpServersRoutes,
  ...mcpBridgeRoutes,
  ...permissionsRoutes,
  ...certificatesRoutes,
  ...mediaRoutes,
  ...mediaExportRoutes,
  ...chatExportRoutes,
  ...napcatRoutes,
  ...mihomoTrafficRoutes,
  ...urlcapRoutes,
  ...modemRoutes,
  ...disksRoutes,
  ...cleanupRoutes,
  ...networkRoutes,
  ...appsRoutes,
  ...softwareRepoRoutes,
  ...storeRoutes,
  ...firewallRoutes,
  ...wireguardRoutes,
  ...globalRoutes,
  ...groupStageRoutes,
  ...ocrRoutes,
  ...notificationsRoutes,
  ...logduckRoutes,
  ...selfInspectRoutes,
  ...passwordVaultRoutes,
  ...accountsRoutes,
} as const
