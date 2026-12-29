package com.freewind.hostdeck.collectors

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.UUID

/**
 * Android 节点的应用商店客户端：复用与桌面/路由器完全一致的 /api/store 接口契约。
 * 源站只放在 router 上，手机只保存 sourceUrl，按需拉取目录并下载 APK 安装。
 */
class StoreManager(
    private val context: Context,
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
) {
    fun getConfigPayload(): JSONObject = jsonObj {
        put("config", jsonObj {
            put("isSource", false)
            put("storageDir", "")
            put("keepVersions", 3)
            put("sourceUrl", config.storeSourceUrl)
        })
        putNullable("storageStatus", null)
    }

    fun updateConfig(body: JSONObject): JSONObject {
        if (body.has("sourceUrl")) {
            config.storeSourceUrl = body.optString("sourceUrl", "")
        }
        return getConfigPayload()
    }

    fun fetchCatalog(): JSONObject {
        val sourceUrl = config.storeSourceUrl
        if (sourceUrl.isBlank()) {
            return jsonObj {
                put("sourceMode", "unconfigured")
                put("sourceUrl", "")
                put("config", getConfigPayload().getJSONObject("config"))
                putNullable("storageStatus", null)
                put("apps", JSONArray())
                put("fetchedAt", System.currentTimeMillis())
            }
        }
        val remote = httpGetJson("$sourceUrl/api/store/catalog")
        return jsonObj {
            put("sourceMode", "remote")
            put("sourceUrl", sourceUrl)
            put("config", getConfigPayload().getJSONObject("config"))
            putNullable("storageStatus", null)
            put("apps", remote.optJSONArray("apps") ?: JSONArray())
            put("fetchedAt", System.currentTimeMillis())
        }
    }

    fun collectLocalStatus(): JSONObject {
        val catalog = fetchCatalog()
        val apps = catalog.optJSONArray("apps") ?: JSONArray()
        val hostArch = detectAndroidArch()
        val installedMap = readInstalledPackages()
        val items = JSONArray()

        for (i in 0 until apps.length()) {
            val app = apps.optJSONObject(i) ?: continue
            val kind = app.optString("kind")
            if (kind != "android-apk") continue
            val appId = app.optString("id")
            val pkgName = app.optString("packageName").takeIf { it.isNotBlank() && it != "null" }
            val latest = pickLatestAndroidRelease(app.optJSONArray("releases"), hostArch)
            val hit = pkgName?.let { installedMap[it] }
            val hasUpdate = if (hit != null && latest != null) {
                val latestCode = latest.optInt("buildCode", 0)
                if (latestCode > 0) {
                    latestCode.toLong() > hit.versionCode
                } else {
                    !hit.versionName.isNullOrBlank() && hit.versionName != latest.optString("version")
                }
            } else {
                false
            }
            items.put(jsonObj {
                put("appId", appId)
                put("installed", hit != null)
                putNullable("installedVersion", hit?.versionName)
                putNullable("installedBuildCode", hit?.versionCode?.toInt())
                putNullable("installedPath", hit?.sourceDir)
                putNullable("latestRelease", latest)
                put("hasUpdate", hasUpdate)
            })
        }

        return jsonObj {
            put("platform", "android")
            put("arch", hostArch)
            put("hostPlatform", "android/$hostArch")
            put("checkedAt", System.currentTimeMillis())
            put("items", items)
        }
    }

    fun installRelease(appId: String, releaseId: String): JSONObject {
        val sourceUrl = config.storeSourceUrl
        if (sourceUrl.isBlank()) {
            throw HttpApiException(400, "尚未配置应用商店源站地址")
        }
        val catalog = fetchCatalogFrom(sourceUrl)
        val apps = catalog.optJSONArray("apps") ?: JSONArray()
        var targetApp: JSONObject? = null
        var targetRelease: JSONObject? = null
        for (i in 0 until apps.length()) {
            val app = apps.optJSONObject(i) ?: continue
            if (app.optString("id") != appId) continue
            targetApp = app
            val releases = app.optJSONArray("releases") ?: JSONArray()
            for (j in 0 until releases.length()) {
                val rel = releases.optJSONObject(j) ?: continue
                if (rel.optString("id") == releaseId) {
                    targetRelease = rel
                    break
                }
            }
            break
        }
        if (targetApp == null) throw HttpApiException(404, "未找到应用：$appId")
        if (targetRelease == null) throw HttpApiException(404, "未找到发布版本：$releaseId")
        return downloadAndInstallRelease(sourceUrl, targetApp, targetRelease)
    }

    /** 按应用 ID 从商店源站拉取适配当前架构的最新 Android APK 并安装（如 shizuku）。 */
    fun installLatestByAppId(appId: String, sourceUrlOverride: String? = null): JSONObject {
        val sourceUrl = sourceUrlOverride?.trim()?.trimEnd('/')?.takeIf { it.isNotBlank() }
            ?: config.storeSourceUrl
        if (sourceUrl.isBlank()) {
            throw HttpApiException(400, "尚未配置应用商店源站地址")
        }
        val catalog = fetchCatalogFrom(sourceUrl)
        val apps = catalog.optJSONArray("apps") ?: JSONArray()
        val hostArch = detectAndroidArch()
        for (i in 0 until apps.length()) {
            val app = apps.optJSONObject(i) ?: continue
            if (app.optString("id") != appId) continue
            val latest = pickLatestAndroidRelease(app.optJSONArray("releases"), hostArch)
                ?: throw HttpApiException(404, "应用 $appId 暂无可用的 Android APK 版本")
            return downloadAndInstallRelease(sourceUrl, app, latest)
        }
        throw HttpApiException(404, "商店源站未找到应用：$appId")
    }

    private fun fetchCatalogFrom(sourceUrl: String): JSONObject =
        httpGetJson("$sourceUrl/api/store/catalog")

    private fun downloadAndInstallRelease(
        sourceUrl: String,
        targetApp: JSONObject,
        targetRelease: JSONObject,
    ): JSONObject {
        if (targetRelease.optString("platform") != "android") {
            throw HttpApiException(400, "该版本不是 Android APK")
        }
        val appId = targetApp.optString("id")
        val releaseId = targetRelease.optString("id")
        val appName = targetApp.optString("name", appId)
        val pkgName = targetApp.optString("packageName")
        val version = targetRelease.optString("version")
        val expectedSha = targetRelease.optString("sha256").trim().lowercase()
        val storeDir = prepareStoreCacheDir(context)
        val apkFile = File(storeDir, "install-${UUID.randomUUID()}.apk")
        val encodedId = URLEncoder.encode(releaseId, "UTF-8")
        val downloadUrl = "$sourceUrl/api/store/artifacts/$encodedId"

        try {
            val actualSha = downloadFileWithSha256(downloadUrl, apkFile)
            if (expectedSha.isNotEmpty() && actualSha != expectedSha) {
                throw HttpApiException(409, "APK SHA-256 校验失败（期望 ${expectedSha.take(12)}…，实得 ${actualSha.take(12)}…）")
            }

            if (privilege.hasElevatedShell()) {
                val isSelfUpdate = pkgName == context.packageName
                val quotedPath = PersistentRootShell.shellQuote(apkFile.absolutePath)
                val tmpApkPath = "/data/local/tmp/hostdeck-store-${UUID.randomUUID()}.apk"
                val quotedTmp = PersistentRootShell.shellQuote(tmpApkPath)
                // Android 15 的 system_server 禁止直接读取 sdcardfs 或其 fd，中转到 /data/local/tmp（shell_data_file）最稳。
                // 注意：不能在持久 Root Shell 里直接执行 exit，否则会关闭整个 su 会话。
                val installCmd = "cp $quotedPath $quotedTmp && chmod 644 $quotedTmp && { pm install -r $quotedTmp; _hd_rc=\$?; rm -f $quotedTmp; (exit \$_hd_rc); }"
                if (isSelfUpdate) {
                    // 自更新时会触发进程重启，先后台短暂延迟执行以免切断当前 HTTP 响应
                    Thread {
                        runCatching {
                            Thread.sleep(400)
                            privilege.exec(installCmd, timeoutMs = 90_000, minTier = PrivilegeTier.SHIZUKU)
                            apkFile.delete()
                        }
                    }.start()
                    return jsonObj {
                        put("mode", "silent")
                        put("message", "已触发 $appName $version 静默自更新，应用将在几秒内自动重启")
                        put("installedVersion", version)
                        putNullable("installedPath", pkgName)
                    }
                }
                val res = privilege.exec(
                    installCmd,
                    timeoutMs = 90_000,
                    minTier = PrivilegeTier.SHIZUKU,
                )
                runCatching { apkFile.delete() }
                if (!res.ok || !res.stdout.contains("Success", ignoreCase = true)) {
                    throw HttpApiException(500, res.stderr.ifBlank { res.stdout.ifBlank { "静默安装失败" } })
                }
                return jsonObj {
                    put("mode", "silent")
                    put("message", "已静默安装 $appName $version")
                    put("installedVersion", version)
                    putNullable("installedPath", pkgName.takeIf { it.isNotBlank() })
                }
            }

            // Standard 档位：通过 FileProvider 调起系统安装确认框
            launchPromptInstall(context, apkFile)
            return jsonObj {
                put("mode", "prompt")
                put("message", "已下载 $appName $version 并弹出系统安装确认")
                put("installedVersion", version)
                putNullable("installedPath", pkgName.takeIf { it.isNotBlank() })
            }
        } catch (error: Throwable) {
            if (privilege.hasElevatedShell()) {
                runCatching { apkFile.delete() }
            }
            throw error
        }
    }

    private data class InstalledPackage(
        val versionName: String?,
        val versionCode: Long,
        val sourceDir: String?,
    )

    private fun readInstalledPackages(): Map<String, InstalledPackage> {
        val pm = context.packageManager
        return pm.getInstalledPackages(0).associate { pkg ->
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkg.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pkg.versionCode.toLong()
            }
            pkg.packageName to InstalledPackage(
                versionName = pkg.versionName,
                versionCode = code,
                sourceDir = pkg.applicationInfo?.sourceDir,
            )
        }
    }

    private fun detectAndroidArch(): String {
        val abis = Build.SUPPORTED_ABIS ?: emptyArray()
        return when {
            abis.any { it.contains("arm64") } -> "arm64"
            abis.any { it.contains("x86_64") } -> "x64"
            else -> "any"
        }
    }

    private fun pickLatestAndroidRelease(releases: JSONArray?, hostArch: String): JSONObject? {
        if (releases == null) return null
        fun priority(arch: String): Int = when (arch) {
            hostArch -> 3
            "universal" -> 2
            "any" -> 1
            else -> 0
        }
        var best: JSONObject? = null
        var bestScore = -1
        var bestBuild = -1L
        var bestCreated = -1L
        for (i in 0 until releases.length()) {
            val rel = releases.optJSONObject(i) ?: continue
            if (rel.optString("platform") != "android") continue
            val p = priority(rel.optString("arch"))
            if (p <= 0) continue
            val build = rel.optLong("buildCode", 0)
            val created = rel.optLong("createdAt", 0)
            val better = p > bestScore ||
                (p == bestScore && build > bestBuild) ||
                (p == bestScore && build == bestBuild && created > bestCreated)
            if (better) {
                best = rel
                bestScore = p
                bestBuild = build
                bestCreated = created
            }
        }
        return best
    }

    private fun httpGetJson(urlStr: String): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 15_000
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (code !in 200..299) {
                throw HttpApiException(502, "请求源站失败（HTTP $code）：$text")
            }
            return JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadFileWithSha256(urlStr: String, dest: File): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 120_000
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw HttpApiException(502, "下载 APK 失败（HTTP $code）")
            }
            val digest = MessageDigest.getInstance("SHA-256")
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { output ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        digest.update(buf, 0, n)
                        output.write(buf, 0, n)
                    }
                }
            }
            if (dest.length() < 1024) {
                throw HttpApiException(400, "下载的 APK 文件无效或过小")
            }
            return digest.digest().joinToString("") { "%02x".format(it) }
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        const val SHIZUKU_APP_ID = "shizuku"

        fun prepareStoreCacheDir(context: Context): File {
            val storeDir = File(context.externalCacheDir ?: context.cacheDir, "store").apply { mkdirs() }
            storeDir.listFiles()?.forEach { file ->
                if (System.currentTimeMillis() - file.lastModified() > 30 * 60_000L) {
                    runCatching { file.delete() }
                }
            }
            return storeDir
        }

        /** 通过 FileProvider 调起 Android 系统安装确认框（Standard 档位通用）。 */
        fun launchPromptInstall(context: Context, apkFile: File) {
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(intent)
        }
    }
}
