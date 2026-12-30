package com.freewind.hostdeck.http

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.BuildConfig
import com.freewind.hostdeck.collectors.AndroidConsoleCollector
import com.freewind.hostdeck.collectors.AppsCollector
import com.freewind.hostdeck.collectors.DiskCollector
import com.freewind.hostdeck.collectors.FilesManager
import com.freewind.hostdeck.collectors.FirewallCollector
import com.freewind.hostdeck.collectors.FsIndexManager
import com.freewind.hostdeck.collectors.HardwareCollector
import com.freewind.hostdeck.collectors.NetworkCollector
import com.freewind.hostdeck.collectors.PortCollector
import com.freewind.hostdeck.collectors.ProcessCollector
import com.freewind.hostdeck.collectors.StoreManager
import com.freewind.hostdeck.collectors.SystemCollector
import com.freewind.hostdeck.ime.ImeController
import com.freewind.hostdeck.privilege.PrivilegeEngine
import org.json.JSONArray
import org.json.JSONObject

/**
 * HostDeck 完整契约路由器：把所有标准 HostDeck API + Android 专属超级能力统一暴露在单端口。
 */
class HostDeckRouter(
    private val context: Context,
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
) {
    private val systemCollector = SystemCollector(context, config, privilege)
    private val portCollector = PortCollector(privilege)
    private val processCollector = ProcessCollector(privilege, systemCollector, portCollector)
    private val diskCollector = DiskCollector(privilege)
    private val networkCollector = NetworkCollector(context, config, privilege)
    private val hardwareCollector = HardwareCollector(context, privilege, systemCollector)
    private val appsCollector = AppsCollector(context, privilege)
    private val storeManager = StoreManager(context, config, privilege)
    private val firewallCollector = FirewallCollector(privilege)
    private val filesManager = FilesManager(config, privilege)
    private val fsIndexManager = FsIndexManager(context, privilege, diskCollector)
    private val androidConsole = AndroidConsoleCollector(
        context, config, privilege, systemCollector, hardwareCollector, appsCollector
    )
    private val imeController = ImeController(context, config, privilege)

    fun handle(req: HttpRequest): HttpResponse {
        val path = req.path
        val method = req.method

        return when {
            // 1. 健康与多主机身份/发现
            method == "GET" && path == "/api/health" -> HttpResponse.json(jsonObj {
                put("ok", true)
                put("version", appVersionString())
                put("builtAt", BuildConfig.BUILT_AT)
            })
            method == "GET" && path == "/api/hosts/beacon" -> HttpResponse.json(jsonObj {
                put("app", "freewind-hostdeck")
                put("instanceId", config.instanceId)
                put("displayName", config.displayName)
                put("platform", "android")
                put("runtimeToken", config.runtimeToken)
            })
            method == "GET" && path == "/api/hosts/self" -> HttpResponse.json(jsonObj {
                put("instanceId", config.instanceId)
                put("displayName", config.displayName)
                put("platform", "android")
                put("port", config.port)
                putNullable("lanIp", systemCollector.collectPrimaryLanIp())
            })
            method == "GET" && path == "/api/hosts" -> HttpResponse.json(buildHostsOverview())
            method == "PATCH" && path == "/api/hosts/local" -> {
                val body = req.readJsonObject()
                val name = body.optString("displayName").trim()
                if (name.isEmpty()) throw HttpApiException(400, "主机名称不能为空")
                config.displayName = name
                HttpResponse.json(buildLocalHostInfo())
            }

            // 2. 服务端能力矩阵与配置（实时反映 ROOT / SHIZUKU / STANDARD 权限档位）
            method == "GET" && path == "/api/server-config" -> HttpResponse.json(buildServerConfig())
            method == "PUT" && path == "/api/server-config" -> handleUpdateServerConfig(req)
            method == "PATCH" && path == "/api/server-config" -> handleUpdateServerConfig(req)
            method == "GET" && path == "/api/self-deploy/info" -> HttpResponse.json(buildSelfDeployInfo())

            // 3. 概览
            method == "GET" && path == "/api/dashboard/overview" ->
                HttpResponse.json(systemCollector.collectDashboardOverview())
            method == "GET" && path == "/api/dashboard/processes" ->
                HttpResponse.json(processCollector.collectTopProcesses(req.query("limit")?.toIntOrNull() ?: 6))
            method == "GET" && path == "/api/dashboard/ports" ->
                HttpResponse.json(portCollector.collectDashboardPorts())

            // 4. 进程与端口
            method == "GET" && path == "/api/processes" ->
                HttpResponse.json(processCollector.collectProcessListResponse())
            method == "POST" && (path == "/api/processes/kill" || path == "/api/ports/processes/kill") -> {
                val body = req.readJsonObject()
                val pidsArr = body.optJSONArray("pids") ?: throw HttpApiException(400, "缺少 pids 参数")
                val pids = (0 until pidsArr.length()).mapNotNull { pidsArr.optInt(it, -1).takeIf { p -> p > 0 } }
                val force = body.optBoolean("force", false)
                HttpResponse.json(processCollector.killProcesses(pids, force))
            }
            method == "GET" && path == "/api/ports/bindings" ->
                HttpResponse.json(portCollector.collectBindingsResponse())

            // 5. 磁盘、网络、硬件、应用、防火墙
            method == "GET" && path == "/api/disks/overview" ->
                HttpResponse.json(diskCollector.collectDisksOverview())
            method == "POST" && path == "/api/disks/action" -> {
                val body = req.readJsonObject()
                HttpResponse.action(diskCollector.runDiskAction(body.optString("action"), body.optString("id")))
            }
            method == "GET" && path == "/api/network/overview" ->
                HttpResponse.json(networkCollector.collectNetworkOverview())
            method == "GET" && path == "/api/hardware/overview" ->
                HttpResponse.json(hardwareCollector.collectHardwareOverview())
            method == "GET" && path == "/api/apps/overview" ->
                HttpResponse.json(appsCollector.collectAppsOverview())
            method == "POST" && path == "/api/apps/uninstall" -> {
                val body = req.readJsonObject()
                HttpResponse.action(appsCollector.uninstallApp(body.optString("id")))
            }
            method == "POST" && path == "/api/apps/reveal" -> {
                val body = req.readJsonObject()
                HttpResponse.action(appsCollector.launchApp(body.optString("id")))
            }
            method == "GET" && path == "/api/firewall/overview" ->
                HttpResponse.json(firewallCollector.collectOverview())
            method == "POST" && path == "/api/firewall/rule" -> {
                val body = req.readJsonObject()
                HttpResponse.action(
                    firewallCollector.addRule(
                        action = body.optString("action", "allow"),
                        port = body.optString("port"),
                        protocol = body.optString("protocol", "tcp"),
                        from = body.optString("from").takeIf { it.isNotBlank() },
                    )
                )
            }
            method == "POST" && path == "/api/firewall/rules/delete" -> {
                val body = req.readJsonObject()
                HttpResponse.action(firewallCollector.deleteRule(body.optString("id")))
            }

            // 6. 文件管理与跨主机流式传输
            method == "GET" && path == "/api/files/directory" ->
                HttpResponse.json(filesManager.listDirectory(req.query("path")))
            method == "POST" && path == "/api/files/directories" -> {
                val body = req.readJsonObject()
                HttpResponse.action(filesManager.createDirectory(body.optString("parentPath"), body.optString("name")))
            }
            method == "POST" && path == "/api/files/entries" -> {
                val body = req.readJsonObject()
                HttpResponse.action(filesManager.createFile(body.optString("parentPath"), body.optString("name")))
            }
            method == "PUT" && path == "/api/files/entries/name" -> {
                val body = req.readJsonObject()
                HttpResponse.action(filesManager.renameEntry(body.optString("path"), body.optString("name")))
            }
            method == "DELETE" && path == "/api/files/entries" -> {
                val paths = req.queryList("paths").filter { it.isNotBlank() }
                if (paths.isEmpty()) throw HttpApiException(400, "缺少 paths 参数")
                HttpResponse.json(filesManager.deleteEntries(paths))
            }
            method == "POST" && path == "/api/files/entries/copy" -> handleCopyOrMove(req, move = false)
            method == "POST" && path == "/api/files/entries/move" -> handleCopyOrMove(req, move = true)
            method == "GET" && path == "/api/files/content" ->
                HttpResponse.json(filesManager.readFileContent(req.query("path")))
            method == "PUT" && path == "/api/files/content" -> {
                val body = req.readJsonObject()
                HttpResponse.action(filesManager.writeFileContent(body.optString("path"), body.optString("content")))
            }
            method == "GET" && path == "/api/files/search" -> {
                val q = req.query("query").orEmpty()
                if (q.isBlank()) throw HttpApiException(400, "缺少搜索关键词")
                val mode = req.query("mode") ?: "substring"
                val caseSensitive = req.query("caseSensitive") == "true"
                val searchContent = req.query("searchContent") == "true"
                val limit = req.query("limit")?.toIntOrNull()?.coerceIn(1, 500) ?: 200
                val maxDepth = req.query("maxDepth")?.toIntOrNull()?.coerceIn(1, 32)
                val indexed = if (!searchContent) {
                    fsIndexManager.tryFileSearchViaIndex(
                        root = req.query("root"),
                        query = q,
                        mode = mode,
                        caseSensitive = caseSensitive,
                        maxDepth = maxDepth,
                        limit = limit,
                    )
                } else null
                HttpResponse.json(
                    indexed ?: filesManager.searchFiles(
                        rootRaw = req.query("root"),
                        query = q,
                        limit = limit,
                        maxDepth = maxDepth ?: 4,
                    )
                )
            }

            // 6.5 原生 freewind-fs-index 文件索引域
            method == "GET" && path == "/api/fs-index/status" ->
                HttpResponse.json(fsIndexManager.getStatus())
            method == "GET" && path == "/api/fs-index/settings" ->
                HttpResponse.json(fsIndexManager.getSettings())
            method == "PUT" && path == "/api/fs-index/settings" ->
                HttpResponse.json(fsIndexManager.updateSettings(req.readJsonObject()))
            method == "POST" && path == "/api/fs-index/rebuild" -> {
                val body = req.readJsonObject()
                val pathsArr = body.optJSONArray("paths")
                val paths = if (pathsArr != null) {
                    (0 until pathsArr.length()).mapNotNull { pathsArr.optString(it).takeIf(String::isNotBlank) }
                } else emptyList()
                val res = fsIndexManager.rebuild(
                    scope = body.optString("scope", "incremental"),
                    path = body.optString("path").takeIf { it.isNotBlank() },
                    paths = paths,
                )
                HttpResponse.json(res, status = 201)
            }
            method == "GET" && path == "/api/fs-index/browse" ->
                HttpResponse.json(
                    fsIndexManager.browse(
                        path = req.query("path") ?: "/",
                        query = req.query("query") ?: "",
                        mode = req.query("mode") ?: "fuzzy",
                        kind = req.query("kind") ?: "all",
                        sort = req.query("sort"),
                        order = req.query("order"),
                        limit = req.query("limit")?.toIntOrNull() ?: 0,
                        offset = req.query("offset")?.toIntOrNull() ?: 0,
                    )
                )
            method == "POST" && path == "/api/fs-index/search" ->
                HttpResponse.json(fsIndexManager.search(req.readJsonObject()))
            method == "POST" && path == "/api/fs-index/clean" ->
                HttpResponse.json(fsIndexManager.clean())
            method == "GET" && path == "/api/fs-index/mounts" ->
                HttpResponse.json(fsIndexManager.listMounts())
            method == "POST" && path == "/api/fs-index/mounts/decision" ->
                HttpResponse.json(fsIndexManager.setMountDecision(req.readJsonObject()))
            method == "GET" && path == "/api/fs-index/mounts/preview" ->
                HttpResponse.json(
                    fsIndexManager.previewMount(
                        path = req.query("path") ?: throw HttpApiException(400, "缺少 path 参数"),
                        limit = req.query("limit")?.toIntOrNull() ?: 100,
                    )
                )
            method == "POST" && path == "/api/fs-index/prune" ->
                HttpResponse.json(fsIndexManager.prune())
            method == "POST" && path == "/api/fs-index/cancel" ->
                HttpResponse.json(fsIndexManager.cancel())
            method == "GET" && path == "/api/files/download" ->
                filesManager.buildDownloadOrPreviewResponse(req, inline = false)
            method == "GET" && path == "/api/files/preview" ->
                filesManager.buildDownloadOrPreviewResponse(req, inline = true)
            method == "POST" && path == "/api/files/uploads" ->
                HttpResponse.json(filesManager.receiveUpload(req, overwrite = false))
            method == "POST" && path == "/api/files/transfer-receive" ->
                HttpResponse.json(filesManager.receiveUpload(req, overwrite = req.query("overwrite") == "1"))
            method == "POST" && path == "/api/files/transfer-manifest" -> {
                val body = req.readJsonObject()
                val arr = body.optJSONArray("paths") ?: throw HttpApiException(400, "缺少 paths 参数")
                val list = (0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() }
                HttpResponse.json(filesManager.buildTransferManifest(list))
            }
            method == "POST" && path == "/api/files/transfer-mkdir" -> {
                val body = req.readJsonObject()
                val arr = body.optJSONArray("dirs") ?: JSONArray()
                val dirs = (0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() }
                HttpResponse.action(filesManager.ensureTransferDirectories(body.optString("targetPath"), dirs))
            }
            method == "POST" && path == "/api/files/transfer-cleanup" -> {
                val body = req.readJsonObject()
                val arr = body.optJSONArray("paths") ?: JSONArray()
                val list = (0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() }
                filesManager.deleteEntries(list)
                HttpResponse.action("源端已清理")
            }

            // 7. 自托管 HostDeck Android 设备域（免 USB / 免宿主机中转）
            method == "GET" && path == "/api/android/overview" ->
                HttpResponse.json(androidConsole.buildAndroidOverview())
            method == "GET" && path == "/api/android/adb/devices" ->
                HttpResponse.json(androidConsole.listSelfAsAdbDevices())
            method == "GET" && path == "/api/android/adb/device-info" ->
                HttpResponse.json(androidConsole.readDeviceInfo())
            method == "GET" && path == "/api/android/adb/fingerprint" ->
                HttpResponse.json(androidConsole.readFingerprint())
            method == "POST" && path == "/api/android/adb/shell" -> {
                val body = req.readJsonObject()
                HttpResponse.json(
                    androidConsole.runShell(
                        command = body.optString("command"),
                        timeoutMs = body.optLong("timeoutMs", 15_000L),
                    )
                )
            }
            method == "POST" && path == "/api/android/adb/control" ->
                HttpResponse.action(androidConsole.runControl(req.readJsonObject()))
            method == "GET" && path == "/api/android/adb/screenshot" ->
                HttpResponse.json(androidConsole.captureScreenshot())
            method == "GET" && path == "/api/android/adb/packages" ->
                HttpResponse.json(
                    androidConsole.listPackages(
                        scope = req.query("scope") ?: "third-party",
                        query = req.query("query"),
                    )
                )
            method == "POST" && path == "/api/android/adb/packages/action" -> {
                val body = req.readJsonObject()
                HttpResponse.action(
                    androidConsole.actOnPackage(body.optString("packageName"), body.optString("action"))
                )
            }
            method == "POST" && path == "/api/android/adb/packages/uninstall-batch" -> {
                val body = req.readJsonObject()
                val arr = body.optJSONArray("packageNames")
                val pkgs = buildList {
                    if (arr != null) {
                        for (i in 0 until arr.length()) {
                            add(arr.optString(i))
                        }
                    }
                }
                HttpResponse.json(androidConsole.uninstallPackagesBatch(pkgs))
            }
            method == "POST" && path == "/api/android/adb/install" -> {
                val body = req.readJsonObject()
                HttpResponse.action(
                    androidConsole.installApkFromPath(
                        apkPath = body.optString("apkPath"),
                        replace = body.optBoolean("replace", true),
                        grantPermissions = body.optBoolean("grantPermissions", false),
                    )
                )
            }
            method == "GET" && path == "/api/android/adb/logcat" ->
                HttpResponse.json(
                    androidConsole.readLogcat(
                        lines = req.query("lines")?.toIntOrNull() ?: 200,
                        level = req.query("level") ?: "I",
                        filter = req.query("filter"),
                    )
                )

            // 8. Android 原生超级能力扩展接口
            method == "GET" && path == "/api/android/agent/status" ->
                HttpResponse.json(androidConsole.buildAgentStatus())
            method == "POST" && path == "/api/android/agent/device" ->
                HttpResponse.json(androidConsole.runDeviceAction(req.readJsonObject()))
            method == "GET" && path == "/api/android/agent/magisk/modules" ->
                HttpResponse.json(androidConsole.listMagiskModules())
            method == "POST" && path == "/api/android/agent/magisk/toggle" -> {
                val body = req.readJsonObject()
                HttpResponse.action(
                    androidConsole.toggleMagiskModule(body.optString("id"), body.optBoolean("enabled", true))
                )
            }
            method == "POST" && path == "/api/android/agent/install-apk" ->
                HttpResponse.json(androidConsole.installUploadedApk(req))
            method == "POST" && path == "/api/android/agent/install-shizuku" -> {
                val body = runCatching { req.readJsonObject() }.getOrElse { JSONObject() }
                val sourceUrl = body.optString("sourceUrl").takeIf { it.isNotBlank() }
                HttpResponse.json(storeManager.installLatestByAppId(StoreManager.SHIZUKU_APP_ID, sourceUrl))
            }
            method == "POST" && path == "/api/android/agent/adb-wifi" -> {
                val body = runCatching { req.readJsonObject() }.getOrElse { JSONObject() }
                val enabled = body.optBoolean("enabled", true)
                val keepEnabled = if (body.has("keepEnabled")) body.optBoolean("keepEnabled") else null
                HttpResponse.json(androidConsole.setAdbWifiEnabled(enabled, keepEnabled))
            }
            method == "POST" && path == "/api/android/agent/clipboard" ->
                handleSetClipboard(req)
            method == "GET" && path == "/api/android/agent/ime/status" ->
                HttpResponse.json(imeController.status())
            method == "POST" && path == "/api/android/agent/ime/switch" -> {
                val body = req.readJsonObject()
                val res = when (body.optString("action").trim()) {
                    "enable" -> imeController.enableAndSelect()
                    "restore" -> imeController.restore()
                    else -> throw HttpApiException(400, "不支持的输入法切换动作（可选 enable / restore）")
                }
                HttpResponse.json(res)
            }
            method == "POST" && path == "/api/android/agent/ime/input" ->
                HttpResponse.json(imeController.executeInput(req.readJsonObject()))

            // 9. 自建应用商店（与服务端 /api/store/* 契约同源）
            method == "GET" && path == "/api/store/config" ->
                HttpResponse.json(storeManager.getConfigPayload())
            method == "PUT" && path == "/api/store/config" ->
                HttpResponse.json(storeManager.updateConfig(req.readJsonObject()))
            method == "GET" && path == "/api/store/catalog" ->
                HttpResponse.json(storeManager.fetchCatalog())
            method == "GET" && path == "/api/store/local-status" ->
                HttpResponse.json(storeManager.collectLocalStatus())
            method == "POST" && path == "/api/store/local-install" -> {
                val body = req.readJsonObject()
                HttpResponse.json(
                    storeManager.installRelease(
                        appId = body.optString("appId"),
                        releaseId = body.optString("releaseId"),
                    )
                )
            }

            // 首页简明状态页（手机或浏览器直接打开 http://<phone-ip>:51510 可直观查看）
            method == "GET" && (path == "/" || path == "/index.html") -> {
                val statusJson = androidConsole.buildAgentStatus().toString(2)
                val html = """
                    <!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
                    <meta name="viewport" content="width=device-width,initial-scale=1">
                    <title>HostDeck Android Agent</title>
                    <style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;background:#0f172a;color:#e2e8f0}pre{background:#1e293b;padding:16px;border-radius:10px;overflow:auto;font-size:13px}</style>
                    </head><body><h2>HostDeck Android Agent · ${config.displayName}</h2>
                    <p>请在桌面端 HostDeck 的「主机设置」中通过本机局域网地址接入统一管理。</p>
                    <pre>$statusJson</pre></body></html>
                """.trimIndent()
                HttpResponse.Bytes(200, "text/html; charset=utf-8", html.toByteArray(Charsets.UTF_8))
            }

            else -> HttpResponse.error(404, "接口不存在：$method $path")
        }
    }

    private fun handleSetClipboard(req: HttpRequest): HttpResponse {
        val body = req.readJsonObject()
        if (!body.has("text") || body.isNull("text")) {
            throw HttpApiException(400, "缺少 text 参数")
        }
        val text = body.optString("text")
        val label = body.optString("label", "hostdeck").ifBlank { "hostdeck" }
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val latch = CountDownLatch(1)
        var failure: Throwable? = null
        Handler(Looper.getMainLooper()).post {
            try {
                // 必须在主线程写入剪贴板，避免部分系统报 Handler/Looper 错误。
                clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
            } catch (t: Throwable) {
                failure = t
            } finally {
                latch.countDown()
            }
        }
        if (!latch.await(5, TimeUnit.SECONDS)) {
            throw HttpApiException(504, "写入剪贴板超时")
        }
        failure?.let { throw HttpApiException(500, "写入剪贴板失败：${it.message}") }
        return HttpResponse.json(jsonObj {
            put("ok", true)
            put("length", text.length)
        })
    }

    private fun handleCopyOrMove(req: HttpRequest, move: Boolean): HttpResponse {
        val body = req.readJsonObject()
        val arr = body.optJSONArray("paths") ?: throw HttpApiException(400, "缺少 paths 参数")
        val paths = (0 until arr.length()).map { arr.optString(it) }.filter { it.isNotBlank() }
        val destPath = body.optString("destPath")
        val policy = body.optString("conflictPolicy", "fail")
        return HttpResponse.json(filesManager.copyOrMoveEntries(paths, destPath, move, policy))
    }

    private fun handleUpdateServerConfig(req: HttpRequest): HttpResponse {
        val body = req.readJsonObject()
        body.optJSONArray("disabledFeatures")?.let { arr ->
            config.disabledFeatures = (0 until arr.length()).mapNotNull { arr.optString(it).takeIf(String::isNotBlank) }.toSet()
        }
        body.optJSONObject("files")?.let { f ->
            config.filesRootPath = f.optString("rootPath", "")
            config.filesDefaultPath = f.optString("defaultPath", "")
        }
        return HttpResponse.json(buildServerConfig())
    }

    private fun buildLocalHostInfo(): JSONObject {
        val ifaces = systemCollector.collectLanInterfaces()
        return jsonObj {
            put("id", "local")
            put("instanceId", config.instanceId)
            put("displayName", config.displayName)
            put("listenHost", "0.0.0.0")
            put("port", config.port)
            putNullable("primaryIp", ifaces.firstOrNull()?.first)
            put("interfaces", jsonArr {
                for ((ip, rec, name) in ifaces) {
                    put(jsonObj {
                        put("interfaceName", name)
                        put("address", ip)
                        put("recommended", rec)
                    })
                }
            })
            putNullable("expiresAt", null)
            putNullable("icon", "server")
            putNullable("iconColor", "emerald")
            putNullable("networkKind", "lan")
        }
    }

    private fun buildHostsOverview(): JSONObject = jsonObj {
        put("local", buildLocalHostInfo())
        put("hosts", JSONArray())
        put("hostOrder", JSONArray())
        put("discovered", JSONArray())
        put("scannedSubnets", JSONArray())
        putNullable("lastScannedAt", null)
    }

    private fun appVersionString(): String =
        "${BuildConfig.VERSION_NAME}+${BuildConfig.GIT_SHA}-android-${privilege.activeTier().key}"

    private fun buildSelfDeployInfo(): JSONObject {
        val canSelfUpdate = privilege.hasElevatedShell()
        return jsonObj {
            put("version", appVersionString())
            put("builtAt", BuildConfig.BUILT_AT)
            put("platform", "android")
            put("runtimeMode", "bundle")
            put("bundlePath", "")
            put("bundleAvailable", false)
            putNullable("bundleSize", null)
            putNullable("bundleMtimeMs", null)
            putNullable("bundleSha256", null)
            putNullable("bundleVersion", null)
            putNullable("bundleBuiltAt", null)
            put("canBuildBundle", false)
            put("canReceiveBundle", canSelfUpdate)
            put("restartMethod", if (canSelfUpdate) "process-exit" else "none")
            put("managedBySupervisor", privilege.root.isBootScriptInstalled())
        }
    }

    private fun buildServerConfig(): JSONObject {
        val tier = privilege.activeTier()
        val hasRoot = privilege.hasRoot()
        val disabled = config.disabledFeatures
        val alwaysEnabled = setOf("overview", "hosts")

        val allFeatures = listOf(
            Triple("overview", "概览", true to null),
            Triple("files", "文件管理", true to null),
            Triple(
                "fs-index",
                "文件索引",
                if (fsIndexManager.isAvailable()) true to null else false to "未检测到内置 freewind-fs-index 原生二进制"
            ),
            Triple("processes", "进程管理", true to null),
            Triple("traffic", "流量监控", false to "仅支持 macOS（可在概览查看实时网速）"),
            Triple("media", "媒体库", false to "请通过文件管理直接在线预览与下载照片/视频"),
            Triple("pi", "Pi Agent", false to "Android Agent 节点未启用"),
            Triple("pi-daemon", "Pi Daemon", false to "仅支持 macOS"),
            Triple("gemini", "Gemini", false to "Android Agent 节点未启用"),
            Triple("google", "Google 管理", false to "仅支持 macOS"),
            Triple("ai-topics", "AI 话题", false to "Android Agent 节点未启用"),
            Triple("ai-call", "AI 通话", false to "Android Agent 节点未启用"),
            Triple("mcp-servers", "MCP Servers", false to "Android Agent 节点未启用"),
            Triple("mcp-bridge", "MCP Bridge", false to "Android Agent 节点未启用"),
            Triple("frp", "FRP 内网穿透", false to "Android Agent 节点未启用"),
            Triple("caddy", "Caddy 网关", false to "Android Agent 节点未启用"),
            Triple("flclash", "Mihomo/FLClash", false to "Android Agent 节点未启用"),
            Triple("system-services", "系统服务", false to "Android 不使用 systemd / launchd"),
            Triple("schedules", "定时任务", false to "Android Agent 节点未启用"),
            Triple("docker", "Docker", false to "Android 不支持原生 Docker"),
            Triple("android", "Android 设备", true to null),
            Triple("database", "数据库", false to "Android Agent 节点未启用"),
            Triple("hardware", "硬件", true to null),
            Triple("hackintosh", "黑苹果体检", false to "仅支持 macOS 主机"),
            Triple("cleanup", "空间清理", false to "Android Agent 节点未启用"),
            Triple("network", "网络管理", true to null),
            Triple("apps", "应用管理", true to null),
            Triple("store", "应用商店", true to null),
            Triple(
                "firewall",
                "防火墙",
                if (hasRoot) true to null else false to "Android iptables 防火墙需要 Root 权限（当前：${tier.label}）"
            ),
            Triple("wireguard", "WireGuard 组网", false to "Android 请使用系统 VPN 配置"),
            Triple("xray", "Xray 节点", false to "Android Agent 节点未启用"),
            Triple("ssh-security", "SSH 安全", false to "Android Agent 节点未启用"),
            Triple("permissions", "权限矩阵", false to "仅支持 macOS"),
            Triple("certificates", "本机证书", false to "仅支持 macOS"),
            Triple("password-vault", "密码库密文", false to "Android Agent 节点未启用"),
            Triple("tools", "常用工具", false to "Android Agent 节点未启用"),
            Triple("hosts", "主机设置", true to null),
            Triple("self-inspect", "项目分析", false to "Android Agent 节点未启用"),
        )

        val featuresArr = JSONArray()
        for ((key, label, cap) in allFeatures) {
            val (avail, reason) = cap
            val isDisabled = key in disabled && key !in alwaysEnabled
            featuresArr.put(jsonObj {
                put("key", key)
                put("label", label)
                put("available", avail)
                put("enabled", if (key in alwaysEnabled) true else (avail && !isDisabled))
                putNullable("reason", if (isDisabled) "已在当前主机配置中关闭" else reason)
            })
        }

        val sdcard = Environment.getExternalStorageDirectory().absolutePath
        return jsonObj {
            put("platform", "android")
            put("osLabel", "Android ${Build.VERSION.RELEASE} · ${Build.MODEL} (${tier.label})")
            put("hostname", config.displayName)
            put("homeDir", if (hasRoot) "/" else sdcard)
            put("features", featuresArr)
            put("config", jsonObj {
                put("disabledFeatures", jsonArr { disabled.sorted().forEach { put(it) } })
                put("flclash", jsonObj {
                    put("enabled", JSONObject.NULL)
                    put("dataDir", "")
                    put("controllerUrl", "")
                    put("secret", "")
                })
                put("mihomoTraffic", jsonObj {
                    put("enabled", JSONObject.NULL)
                    put("serviceUrl", "")
                })
                put("frp", jsonObj {
                    put("enabled", JSONObject.NULL)
                    put("serviceName", "")
                    put("binaryPath", "")
                    put("configPath", "")
                })
                put("caddy", jsonObj {
                    put("enabled", JSONObject.NULL)
                    put("serviceName", "")
                    put("binaryPath", "")
                    put("configFile", "")
                    put("adminUrl", "")
                })
                put("files", jsonObj {
                    put("rootPath", filesManager.defaultRootPath())
                    put("defaultPath", filesManager.defaultStartPath())
                })
                put("pi", jsonObj {
                    put("agentDir", "")
                })
            })
        }
    }
}
