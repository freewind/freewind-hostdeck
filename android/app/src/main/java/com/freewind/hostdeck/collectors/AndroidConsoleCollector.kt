package com.freewind.hostdeck.collectors

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.util.Base64
import androidx.core.app.NotificationCompat
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.BuildConfig
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.HttpRequest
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
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Android 本机深度控制台：
 * 1) 自托管 HostDeck 标准 /api/android 契约，让 HostDeck 网页端“Android 设备”页免 USB 线直连本机；
 * 2) 扩展 /api/android/agent 原生超级能力（权限状态、电池遥测、亮度/音量/剪贴板/通知/震动、触控、Magisk 模块、流式 APK 静默安装）。
 */
class AndroidConsoleCollector(
    private val context: Context,
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
    private val systemCollector: SystemCollector,
    private val hardwareCollector: HardwareCollector,
    private val appsCollector: AppsCollector,
) {
    private val mainHandler = Handler(Looper.getMainLooper())

    fun selfSerial(): String =
        systemCollector.readProp("ro.serialno")?.takeIf { it.isNotBlank() } ?: "local"

    fun buildAndroidOverview(): JSONObject {
        val now = System.currentTimeMillis()
        val hasElevated = privilege.hasElevatedShell()
        return jsonObj {
            put("sampledAt", now)
            put("platform", "android")
            put("hvSupport", false)
            put("tools", jsonObj {
                put("emulator", false)
                put("adb", hasElevated)
                put("avdmanager", false)
                put("scrcpy", false)
                put("limactl", false)
            })
            put("accelAvailable", hasElevated)
            put("accelDetail", "本机直连执行引擎：${privilege.activeTier().label}")
            put("adbSummary", jsonObj {
                put("total", 1)
                put("online", 1)
                put("unauthorized", 0)
                put("offline", 0)
                put("usb", 0)
                put("tcp", 1)
                put("emulator", 0)
            })
            put("scrcpySummary", jsonObj {
                put("activeSessions", 0)
                putNullable("version", null)
            })
            put("avdSummary", jsonObj {
                put("total", 0)
                put("running", 0)
                put("totalRssBytes", 0)
                put("apiLevels", JSONArray())
                putNullable("ramRangeMb", null)
            })
            put("redroidSummary", jsonObj {
                put("vmExists", false)
                put("vmRunning", false)
                put("binderReady", false)
                put("dockerReady", false)
                put("totalContainers", 0)
                put("runningContainers", 0)
                putNullable("memoryUsedBytes", null)
                putNullable("memoryTotalBytes", null)
                put("imageName", "")
                put("imageInstalled", false)
                putNullable("cpus", null)
            })
        }
    }

    fun listSelfAsAdbDevices(): JSONObject {
        val serial = selfSerial()
        return jsonObj {
            put("sampledAt", System.currentTimeMillis())
            put("adbInstalled", true)
            put("adbPath", "hostdeck-android-agent (${privilege.activeTier().key})")
            put("adbVersion", "HostDeck Android Agent ${BuildConfig.VERSION_NAME} · ${privilege.activeTier().label}")
            put("devices", jsonArr {
                put(jsonObj {
                    put("serial", serial)
                    put("state", "device")
                    put("rawState", "device")
                    put("transport", "tcp")
                    put("model", Build.MODEL)
                    put("product", Build.PRODUCT)
                    put("device", Build.DEVICE)
                    putNullable("usb", null)
                    put("transportId", "local")
                })
            })
        }
    }

    fun readDeviceInfo(): JSONObject {
        val metrics = context.resources.displayMetrics
        val bat = hardwareCollector.collectBatteryDetails()
        return jsonObj {
            put("serial", selfSerial())
            put("sampledAt", System.currentTimeMillis())
            put("model", Build.MODEL)
            put("brand", Build.BRAND)
            put("manufacturer", Build.MANUFACTURER)
            put("androidVersion", Build.VERSION.RELEASE)
            put("sdkInt", Build.VERSION.SDK_INT.toString())
            put("abi", Build.SUPPORTED_ABIS.firstOrNull() ?: "arm64-v8a")
            put("screenSize", "${metrics.widthPixels}x${metrics.heightPixels}")
            put("density", metrics.densityDpi.toString())
            putNullable("batteryLevel", bat.opt("levelPercent").takeIf { it != JSONObject.NULL })
            putNullable("ipAddress", systemCollector.collectPrimaryLanIp())
        }
    }

    fun readFingerprint(): JSONObject {
        val snap = privilege.snapshot()
        val verifiedBoot = systemCollector.readProp("ro.boot.verifiedbootstate")
        val vbmeta = systemCollector.readProp("ro.boot.vbmeta.device_state")
        val debuggable = systemCollector.readProp("ro.debuggable")
        val secure = systemCollector.readProp("ro.secure")
        val buildTags = Build.TAGS ?: ""
        val adbEnabled = runCatching {
            Settings.Global.getInt(context.contentResolver, Settings.Global.ADB_ENABLED, 0)
        }.getOrDefault(0)

        val risks = JSONArray()
        var high = 0
        var warn = 0
        var info = 0
        fun addRisk(id: String, severity: String, title: String, detail: String) {
            when (severity) {
                "high" -> high++
                "warn" -> warn++
                else -> info++
            }
            risks.put(jsonObj {
                put("id", id)
                put("severity", severity)
                put("title", title)
                put("detail", detail)
            })
        }

        if (snap.rootAvailable) {
            addRisk("root", "high", "设备已 Root", snap.rootDetail ?: "检测到可用 su")
        }
        if (verifiedBoot != null && verifiedBoot != "green") {
            addRisk("verified-boot", "warn", "Verified Boot 非 green", "ro.boot.verifiedbootstate=$verifiedBoot")
        }
        if (buildTags.contains("test-keys")) {
            addRisk("test-keys", "warn", "系统使用 test-keys 签名", "Build.TAGS=$buildTags")
        }
        if (adbEnabled == 1) {
            addRisk("adb-enabled", "info", "已开启 USB/无线调试", "adb_enabled=1")
        }

        val items = JSONArray()
        fun addItem(key: String, label: String, value: String?, source: String, risk: String? = null) {
            items.put(jsonObj {
                put("key", key)
                put("label", label)
                putNullable("value", value)
                put("source", source)
                put("status", if (value != null) "ok" else "unavailable")
                putNullable("risk", risk)
                putNullable("note", null)
            })
        }

        addItem("build.fingerprint", "Build Fingerprint", Build.FINGERPRINT, "android.os.Build")
        addItem("build.tags", "Build Tags", buildTags, "android.os.Build", if (buildTags.contains("test-keys")) "warn" else null)
        addItem("verifiedbootstate", "Verified Boot State", verifiedBoot, "getprop", if (verifiedBoot != null && verifiedBoot != "green") "warn" else null)
        addItem("vbmeta.device_state", "Bootloader Lock", vbmeta, "getprop")
        addItem("selinux", "SELinux 状态", snap.selinux, "getenforce")
        addItem("magisk", "Magisk 版本", snap.magiskVersion, "magisk -v", if (snap.magiskVersion != null) "high" else null)
        addItem("ro.debuggable", "ro.debuggable", debuggable, "getprop")
        addItem("ro.secure", "ro.secure", secure, "getprop")
        addItem("privilege.tier", "Agent 权限档位", snap.activeTier.label, "hostdeck-agent")

        val readableCount = (0 until items.length()).count { items.getJSONObject(it).getString("status") == "ok" }
        return jsonObj {
            put("serial", selfSerial())
            put("sampledAt", System.currentTimeMillis())
            put("summary", jsonObj {
                put("highRiskCount", high)
                put("warnCount", warn)
                put("infoCount", info)
                put("readableCount", readableCount)
                put("unavailableCount", items.length() - readableCount)
                put("restrictedCount", 0)
            })
            put("risks", risks)
            put("groups", jsonArr {
                put(jsonObj {
                    put("id", "system-integrity")
                    put("title", "系统与完整性指纹（本机采集）")
                    put("description", "由 HostDeck Android Agent 直接在本机采集，无需 USB ADB 连接。")
                    put("items", items)
                })
            })
            put("limitations", jsonArr {
                if (!snap.rootAvailable) {
                    put("当前处于 ${snap.activeTier.label} 档位，部分底层只读节点需 Root 权限读取。")
                }
            })
        }
    }

    fun runShell(command: String, timeoutMs: Long): JSONObject {
        val clean = command.trim()
        if (clean.isEmpty()) throw HttpApiException(400, "命令不能为空")
        val res = privilege.exec(clean, timeoutMs = timeoutMs.coerceIn(1_000L, 60_000L), maxBytes = 256 * 1024)
        return jsonObj {
            put("serial", selfSerial())
            put("command", clean)
            put("exitCode", res.exitCode)
            put("stdout", res.stdout)
            put("stderr", res.stderr)
            put("durationMs", res.durationMs)
            put("truncated", res.truncated)
        }
    }

    fun runControl(body: JSONObject): String {
        val action = body.optString("action")
        return when (action) {
            "keyevent" -> {
                val keycode = body.optString("keycode").trim()
                if (!Regex("^[A-Z0-9_]+$").matches(keycode)) throw HttpApiException(400, "无效按键码")
                val res = privilege.exec("input keyevent $keycode", timeoutMs = 6_000, minTier = PrivilegeTier.SHIZUKU)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "发送按键失败" })
                "已发送按键 $keycode"
            }
            "text" -> {
                val text = body.optString("text")
                if (text.isEmpty()) throw HttpApiException(400, "输入文本不能为空")
                val escaped = PersistentRootShell.shellQuote(text.replace(" ", "%s"))
                val res = privilege.exec("input text $escaped", timeoutMs = 8_000, minTier = PrivilegeTier.SHIZUKU)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "发送文本失败" })
                "已输入文本"
            }
            "reboot" -> {
                val mode = body.optString("mode", "system")
                val cmd = when (mode) {
                    "bootloader" -> "svc power reboot bootloader || reboot bootloader"
                    "recovery" -> "svc power reboot recovery || reboot recovery"
                    else -> "svc power reboot || reboot"
                }
                val res = privilege.exec(cmd, timeoutMs = 5_000, minTier = PrivilegeTier.ROOT)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "重启失败（需要 Root 权限）" })
                "已下发重启指令（$mode）"
            }
            else -> throw HttpApiException(400, "不支持的控制动作：$action")
        }
    }

    fun captureScreenshot(): JSONObject {
        val bytes = try {
            privilege.captureScreenshotPng()
        } catch (e: Throwable) {
            throw HttpApiException(403, e.message ?: "截屏失败")
        }
        if (bytes.size < 32) {
            throw HttpApiException(500, "截屏返回内容为空，请确认权限状态")
        }
        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        return jsonObj {
            put("serial", selfSerial())
            put("mimeType", "image/png")
            put("dataUrl", "data:image/png;base64,$b64")
            put("bytes", bytes.size)
            put("capturedAt", System.currentTimeMillis())
        }
    }

    fun listPackages(scope: String, query: String?): JSONObject {
        val (pkgs, labels) = appsCollector.listPackagesWithLabels(scope, query)
        return jsonObj {
            put("serial", selfSerial())
            put("scope", if (scope == "all") "all" else "third-party")
            put("total", pkgs.size)
            put("packages", jsonArr { pkgs.forEach { put(it) } })
            if (labels.isNotEmpty()) {
                put("labels", jsonObj {
                    labels.forEach { (pkg, label) -> put(pkg, label) }
                })
            }
        }
    }

    fun uninstallPackagesBatch(packageNames: List<String>): JSONObject {
        val unique = packageNames
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
        if (unique.isEmpty()) {
            throw HttpApiException(400, "请至少选择一个应用")
        }
        val results = mutableListOf<JSONObject>()
        var succeededCount = 0
        for (pkg in unique) {
            try {
                val msg = appsCollector.uninstallApp(pkg)
                succeededCount += 1
                results.add(jsonObj {
                    put("packageName", pkg)
                    put("succeeded", true)
                    put("message", msg)
                })
            } catch (e: HttpApiException) {
                results.add(jsonObj {
                    put("packageName", pkg)
                    put("succeeded", false)
                    put("message", e.message ?: "卸载失败")
                })
            } catch (e: Throwable) {
                results.add(jsonObj {
                    put("packageName", pkg)
                    put("succeeded", false)
                    put("message", e.message ?: "卸载失败")
                })
            }
        }
        return jsonObj {
            put("serial", selfSerial())
            put("total", unique.size)
            put("succeededCount", succeededCount)
            put("failedCount", unique.size - succeededCount)
            put("results", jsonArr { results.forEach { put(it) } })
        }
    }

    fun actOnPackage(pkg: String, action: String): String {
        AppsCollector.validatePackageName(pkg)
        val qPkg = PersistentRootShell.shellQuote(pkg)
        return when (action) {
            "launch" -> appsCollector.launchApp(pkg)
            "force-stop" -> {
                val res = privilege.exec("am force-stop $qPkg", timeoutMs = 10_000, minTier = PrivilegeTier.SHIZUKU)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "强停失败" })
                "已强制停止 $pkg"
            }
            "clear" -> {
                val res = privilege.exec("pm clear $qPkg", timeoutMs = 15_000, minTier = PrivilegeTier.SHIZUKU)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "清除数据失败" })
                "已清除 $pkg 应用数据"
            }
            "uninstall" -> appsCollector.uninstallApp(pkg)
            else -> throw HttpApiException(400, "不支持的应用操作：$action")
        }
    }

    fun installApkFromPath(apkPath: String, replace: Boolean, grantPermissions: Boolean): String {
        val f = File(apkPath)
        if (!f.exists() && !privilege.hasRoot()) {
            throw HttpApiException(404, "APK 文件不存在：$apkPath")
        }
        val flags = buildString {
            if (replace) append("-r ")
            if (grantPermissions) append("-g ")
        }
        val res = privilege.exec(
            "pm install $flags${PersistentRootShell.shellQuote(apkPath)}",
            timeoutMs = 60_000,
            minTier = PrivilegeTier.SHIZUKU
        )
        if (!res.ok || !res.stdout.contains("Success", ignoreCase = true)) {
            throw HttpApiException(500, res.stderr.ifBlank { res.stdout.ifBlank { "安装 APK 失败" } })
        }
        return "已静默安装 APK：${f.name}"
    }

    fun installUploadedApk(req: HttpRequest): JSONObject {
        val mode = req.query("mode")?.trim()?.lowercase().orEmpty().ifEmpty { "auto" }
        val useSilent = when (mode) {
            "silent" -> {
                if (!privilege.hasElevatedShell()) {
                    throw HttpApiException(403, "流式静默安装 APK 需要 Root 或 Shizuku 权限")
                }
                true
            }
            "prompt" -> false
            "auto" -> privilege.hasElevatedShell()
            else -> throw HttpApiException(400, "不支持的安装模式：$mode（可选 auto / silent / prompt）")
        }
        val expectedSha = req.query("sha256")?.trim()?.lowercase().orEmpty()
        val isSelfUpdate = req.query("self") == "1"
        val grant = req.query("grant") == "1"
        // 统一写入 FileProvider 暴露的 store/ 缓存目录，兼容 prompt 与 silent 两种模式
        val storeDir = StoreManager.prepareStoreCacheDir(context)
        val temp = File(storeDir, "upload_${UUID.randomUUID()}.apk")
        var keepTempForAsync = false
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            FileOutputStream(temp).use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = req.bodyStream.read(buf)
                    if (n <= 0) break
                    digest.update(buf, 0, n)
                    out.write(buf, 0, n)
                }
            }
            if (temp.length() < 1024) throw HttpApiException(400, "上传的 APK 文件无效或过小")
            val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
            if (expectedSha.isNotEmpty() && actualSha != expectedSha) {
                throw HttpApiException(409, "APK SHA-256 校验失败（期望 ${expectedSha.take(8)}，实得 ${actualSha.take(8)}）")
            }

            if (!useSilent) {
                keepTempForAsync = true
                StoreManager.launchPromptInstall(context, temp)
                return jsonObj {
                    put("mode", "prompt")
                    put("message", "已接收 APK 并弹出系统安装确认框")
                    put("bytes", temp.length())
                    put("sha256", actualSha)
                    put("restarting", false)
                }
            }

            val flags = buildString {
                append("-r ")
                if (grant) append("-g ")
            }
            val quotedPath = PersistentRootShell.shellQuote(temp.absolutePath)
            val tmpApkPath = "/data/local/tmp/hostdeck-agent-${UUID.randomUUID()}.apk"
            val quotedTmp = PersistentRootShell.shellQuote(tmpApkPath)
            // Android 15 system_server 禁止直接读取 sdcardfs 或 stdin fd，中转到 /data/local/tmp 并 chmod 644。
            // 使用子 shell (exit $_hd_rc) 传递退出码，避免关闭持久 Root Shell 会话。
            val installCmd = "cp $quotedPath $quotedTmp && chmod 644 $quotedTmp && { pm install $flags$quotedTmp; _hd_rc=\$?; rm -f $quotedTmp; (exit \$_hd_rc); }"

            if (isSelfUpdate) {
                keepTempForAsync = true
                val byteCount = temp.length()
                Thread {
                    runCatching {
                        Thread.sleep(400)
                        privilege.exec(installCmd, timeoutMs = 90_000, minTier = PrivilegeTier.SHIZUKU)
                    }
                    runCatching { temp.delete() }
                }.start()
                return jsonObj {
                    put("mode", "silent")
                    put("message", "已触发 Android Agent 静默更新，应用将在几秒内重启")
                    put("bytes", byteCount)
                    put("sha256", actualSha)
                    put("restarting", true)
                }
            }

            val res = privilege.exec(installCmd, timeoutMs = 90_000, minTier = PrivilegeTier.SHIZUKU)
            if (!res.ok || !res.stdout.contains("Success", ignoreCase = true)) {
                throw HttpApiException(500, res.stderr.ifBlank { res.stdout.ifBlank { "安装 APK 失败" } })
            }
            return jsonObj {
                put("mode", "silent")
                put("message", "已静默安装 APK：${temp.name}")
                put("bytes", temp.length())
                put("sha256", actualSha)
                put("restarting", false)
            }
        } finally {
            if (!keepTempForAsync) {
                runCatching { temp.delete() }
            }
        }
    }

    /** 开关 Android 无线调试（adb_wifi_enabled），优先使用免 Root 的 WRITE_SECURE_SETTINGS。 */
    fun setAdbWifiEnabled(enabled: Boolean, keepEnabled: Boolean? = null): JSONObject {
        if (keepEnabled != null) {
            config.keepAdbWifiEnabled = keepEnabled
        }
        val target = if (enabled) 1 else 0
        val method = when {
            hasWriteSecureSettings(context) -> {
                val ok = Settings.Global.putInt(context.contentResolver, KEY_ADB_WIFI_ENABLED, target)
                if (!ok) throw HttpApiException(500, "写入 adb_wifi_enabled 失败")
                "write_secure_settings"
            }
            privilege.hasElevatedShell() -> {
                val res = privilege.exec(
                    "settings put global $KEY_ADB_WIFI_ENABLED $target",
                    timeoutMs = 8_000,
                    minTier = PrivilegeTier.SHIZUKU,
                )
                if (!res.ok) {
                    throw HttpApiException(500, res.stderr.ifBlank { "执行 settings put global 失败" })
                }
                privilege.activeTier().key
            }
            else -> throw HttpApiException(
                403,
                "控制无线调试需要 WRITE_SECURE_SETTINGS、Shizuku 或 Root 权限；可先通过 USB 执行：adb shell pm grant ${context.packageName} ${Manifest.permission.WRITE_SECURE_SETTINGS}"
            )
        }
        val current = isAdbWifiEnabled(context)
        return jsonObj {
            put("message", if (enabled) "已开启无线调试" else "已关闭无线调试")
            put("enabled", enabled)
            put("adbWifiEnabled", current)
            put("keepAdbWifiEnabled", config.keepAdbWifiEnabled)
            put("method", method)
        }
    }

    fun readLogcat(lines: Int, level: String, filter: String?): JSONObject {
        val safeLines = lines.coerceIn(20, 1000)
        val safeLevel = if (level in setOf("V", "D", "I", "W", "E")) level else "I"
        val cleanFilter = filter?.trim().orEmpty()
        val filterSpec = if (cleanFilter.isNotEmpty() && Regex("^[A-Za-z0-9_.-]+$").matches(cleanFilter)) {
            "$cleanFilter:$safeLevel *:S"
        } else {
            "*:$safeLevel"
        }
        val res = privilege.exec(
            "logcat -d -t $safeLines $filterSpec",
            timeoutMs = 8_000,
            maxBytes = 256 * 1024
        )
        return jsonObj {
            put("serial", selfSerial())
            put("lines", safeLines)
            put("level", safeLevel)
            put("filter", cleanFilter)
            put("text", res.stdout.ifBlank { res.stderr })
            put("truncated", res.truncated)
        }
    }

    /** Android Agent 专属全量状态接口（含三级权限明细、Magisk、Shizuku、电池、系统权限）。 */
    fun buildAgentStatus(): JSONObject {
        val snap = privilege.snapshot()
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val allFiles = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else true
        val batteryOptIgnored = pm.isIgnoringBatteryOptimizations(context.packageName)
        val screenInteractive = pm.isInteractive

        return jsonObj {
            put("version", BuildConfig.VERSION_NAME)
            put("builtAt", BuildConfig.BUILT_AT)
            put("packageName", context.packageName)
            put("displayName", config.displayName)
            put("port", config.port)
            putNullable("lanIp", systemCollector.collectPrimaryLanIp())
            put("tier", snap.activeTier.key)
            put("tierLabel", snap.activeTier.label)
            put("tierRank", snap.activeTier.rank)
            put("root", jsonObj {
                put("available", snap.rootAvailable)
                putNullable("detail", snap.rootDetail)
                putNullable("magiskVersion", snap.magiskVersion)
                putNullable("selinux", snap.selinux)
                put("bootScriptInstalled", snap.bootScriptInstalled)
                put("bootScriptPath", PersistentRootShell.BOOT_SCRIPT_PATH)
            })
            put("shizuku", jsonObj {
                put("installed", snap.shizukuInstalled)
                put("binderAlive", snap.shizukuBinderAlive)
                put("permissionGranted", snap.shizukuPermissionGranted)
                put("connected", snap.shizukuConnected)
                putNullable("uid", snap.shizukuUid)
            })
            put("permissions", jsonObj {
                put("allFilesAccess", allFiles)
                put("batteryOptimizationIgnored", batteryOptIgnored)
                put("writeSettings", Settings.System.canWrite(context))
                put("writeSecureSettings", hasWriteSecureSettings(context))
                put("adbWifiEnabled", isAdbWifiEnabled(context))
                put("keepAdbWifiEnabled", config.keepAdbWifiEnabled)
            })
            put("device", jsonObj {
                put("model", Build.MODEL)
                put("brand", Build.BRAND)
                put("androidVersion", Build.VERSION.RELEASE)
                put("sdkInt", Build.VERSION.SDK_INT)
                put("screenInteractive", screenInteractive)
                put("keepWakeLock", config.keepWakeLock)
                put("battery", hardwareCollector.collectBatteryDetails())
            })
        }
    }

    /** Android 原生设备操控动作。 */
    fun runDeviceAction(body: JSONObject): JSONObject {
        val action = body.optString("action").trim()
        return when (action) {
            "refresh-privilege" -> {
                privilege.refresh()
                jsonObj {
                    put("message", "权限状态已刷新：当前档位 ${privilege.activeTier().label}")
                    put("status", buildAgentStatus())
                }
            }
            "install-boot-script" -> {
                if (!privilege.hasRoot()) throw HttpApiException(403, "写入 Magisk 开机自启脚本需要 Root 权限")
                val res = privilege.root.installBootScript(context.packageName)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "写入开机脚本失败" })
                jsonObj { put("message", "已写入开机自启脚本：${PersistentRootShell.BOOT_SCRIPT_PATH}") }
            }
            "vibrate" -> {
                val ms = body.optLong("durationMs", 400L).coerceIn(50L, 5_000L)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                    vm.defaultVibrator.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
                } else {
                    @Suppress("DEPRECATION")
                    val v = context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
                    v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
                }
                jsonObj { put("message", "已触发震动（${ms} ms）") }
            }
            "volume" -> {
                val streamName = body.optString("stream", "music")
                val stream = when (streamName) {
                    "ring" -> AudioManager.STREAM_RING
                    "alarm" -> AudioManager.STREAM_ALARM
                    "notification" -> AudioManager.STREAM_NOTIFICATION
                    else -> AudioManager.STREAM_MUSIC
                }
                val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val maxVol = am.getStreamMaxVolume(stream).coerceAtLeast(1)
                if (body.has("percent")) {
                    val pct = body.optInt("percent", 50).coerceIn(0, 100)
                    val target = (pct * maxVol / 100.0).toInt().coerceIn(0, maxVol)
                    am.setStreamVolume(stream, target, 0)
                }
                val cur = am.getStreamVolume(stream)
                jsonObj {
                    put("message", "当前 $streamName 音量：$cur / $maxVol")
                    put("current", cur)
                    put("max", maxVol)
                }
            }
            "brightness" -> {
                val value = body.optInt("value", 128).coerceIn(1, 255)
                if (privilege.hasElevatedShell()) {
                    val res = privilege.exec(
                        "settings put system screen_brightness_mode 0 && settings put system screen_brightness $value",
                        minTier = PrivilegeTier.SHIZUKU
                    )
                    if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "设置亮度失败" })
                } else if (Settings.System.canWrite(context)) {
                    Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, 0)
                    Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, value)
                } else {
                    throw HttpApiException(403, "修改亮度需要 WRITE_SETTINGS、Shizuku 或 Root 权限")
                }
                jsonObj { put("message", "屏幕亮度已设为 $value / 255") }
            }
            "clipboard-get" -> {
                val text = readClipboardOnMain()
                jsonObj {
                    put("message", "已读取剪贴板")
                    put("text", text)
                }
            }
            "clipboard-set" -> {
                val text = body.optString("text")
                writeClipboardOnMain(text)
                jsonObj { put("message", "已写入剪贴板（${text.length} 字符）") }
            }
            "notify" -> {
                val title = body.optString("title", "HostDeck 提醒")
                val text = body.optString("text", "")
                postUserNotification(title, text)
                jsonObj { put("message", "已推送通知到手机") }
            }
            "tap" -> {
                val x = body.optInt("x", -1)
                val y = body.optInt("y", -1)
                if (x < 0 || y < 0) throw HttpApiException(400, "缺少合法坐标 x/y")
                val res = privilege.exec("input tap $x $y", timeoutMs = 5_000, minTier = PrivilegeTier.SHIZUKU)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "点击失败" })
                jsonObj { put("message", "已点击 ($x, $y)") }
            }
            "swipe" -> {
                val x1 = body.optInt("x1", -1)
                val y1 = body.optInt("y1", -1)
                val x2 = body.optInt("x2", -1)
                val y2 = body.optInt("y2", -1)
                val dur = body.optInt("durationMs", 300).coerceIn(50, 3_000)
                if (x1 < 0 || y1 < 0 || x2 < 0 || y2 < 0) throw HttpApiException(400, "缺少合法滑动坐标")
                val res = privilege.exec("input swipe $x1 $y1 $x2 $y2 $dur", timeoutMs = 8_000, minTier = PrivilegeTier.SHIZUKU)
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "滑动失败" })
                jsonObj { put("message", "已滑动 ($x1,$y1) -> ($x2,$y2)") }
            }
            "open-url" -> {
                val url = body.optString("url").trim()
                if (!url.startsWith("http://") && !url.startsWith("https://")) {
                    throw HttpApiException(400, "仅支持 http/https 链接")
                }
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                jsonObj { put("message", "已在手机上打开链接") }
            }
            "freeze-app", "unfreeze-app" -> {
                val pkg = body.optString("packageName").trim()
                AppsCollector.validatePackageName(pkg)
                if (pkg == context.packageName) throw HttpApiException(400, "禁止冻结 HostDeck Agent 自身")
                val sub = if (action == "freeze-app") "disable-user --user 0" else "enable"
                val res = privilege.exec(
                    "pm $sub ${PersistentRootShell.shellQuote(pkg)}",
                    timeoutMs = 10_000,
                    minTier = PrivilegeTier.SHIZUKU
                )
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "应用启停失败" })
                jsonObj { put("message", if (action == "freeze-app") "已冻结 $pkg" else "已启用 $pkg") }
            }
            else -> throw HttpApiException(400, "不支持的设备动作：$action")
        }
    }

    fun listMagiskModules(): JSONObject {
        if (!privilege.hasRoot()) {
            return jsonObj {
                put("available", false)
                put("modules", JSONArray())
                put("note", "管理 Magisk 模块需要 Root 权限")
            }
        }
        val script = """
            for d in /data/adb/modules/*; do
              [ -d "${'$'}d" ] || continue
              id=${'$'}(basename "${'$'}d")
              name=${'$'}(grep -m1 '^name=' "${'$'}d/module.prop" 2>/dev/null | cut -d= -f2-)
              ver=${'$'}(grep -m1 '^version=' "${'$'}d/module.prop" 2>/dev/null | cut -d= -f2-)
              author=${'$'}(grep -m1 '^author=' "${'$'}d/module.prop" 2>/dev/null | cut -d= -f2-)
              desc=${'$'}(grep -m1 '^description=' "${'$'}d/module.prop" 2>/dev/null | cut -d= -f2-)
              dis=0; [ -f "${'$'}d/disable" ] && dis=1
              rem=0; [ -f "${'$'}d/remove" ] && rem=1
              printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "${'$'}id" "${'$'}name" "${'$'}ver" "${'$'}author" "${'$'}dis" "${'$'}rem" "${'$'}desc"
            done
        """.trimIndent()
        val res = privilege.exec(script, timeoutMs = 6_000, minTier = PrivilegeTier.ROOT)
        val arr = JSONArray()
        for (line in res.stdout.lineSequence()) {
            val p = line.split('\t', limit = 7)
            if (p.size < 6 || p[0].isBlank()) continue
            arr.put(jsonObj {
                put("id", p[0])
                put("name", p[1].ifBlank { p[0] })
                put("version", p[2])
                put("author", p[3])
                put("enabled", p[4] != "1")
                put("pendingRemove", p[5] == "1")
                put("description", p.getOrNull(6).orEmpty())
            })
        }
        return jsonObj {
            put("available", true)
            put("modules", arr)
            putNullable("note", null)
        }
    }

    fun toggleMagiskModule(id: String, enabled: Boolean): String {
        if (!privilege.hasRoot()) throw HttpApiException(403, "需要 Root 权限")
        if (!Regex("^[A-Za-z0-9._-]+$").matches(id)) throw HttpApiException(400, "非法模块 ID")
        val flag = "/data/adb/modules/$id/disable"
        val cmd = if (enabled) "rm -f ${PersistentRootShell.shellQuote(flag)}" else "touch ${PersistentRootShell.shellQuote(flag)}"
        val res = privilege.exec(cmd, timeoutMs = 5_000, minTier = PrivilegeTier.ROOT)
        if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "切换模块失败" })
        return "模块 $id 已设为${if (enabled) "启用" else "禁用"}（重启设备后生效）"
    }

    private fun readClipboardOnMain(): String {
        var result = ""
        val latch = CountDownLatch(1)
        mainHandler.post {
            runCatching {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = cm.primaryClip
                if (clip != null && clip.itemCount > 0) {
                    result = clip.getItemAt(0).coerceToText(context)?.toString().orEmpty()
                }
            }
            latch.countDown()
        }
        latch.await(2, TimeUnit.SECONDS)
        return result
    }

    private fun writeClipboardOnMain(text: String) {
        val latch = CountDownLatch(1)
        mainHandler.post {
            runCatching {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("hostdeck", text))
            }
            latch.countDown()
        }
        latch.await(2, TimeUnit.SECONDS)
    }

    private fun postUserNotification(title: String, text: String) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "hostdeck_alerts"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(channelId, "HostDeck 推送通知", NotificationManager.IMPORTANCE_HIGH)
            nm.createNotificationChannel(ch)
        }
        val notif = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .build()
        nm.notify((System.currentTimeMillis() % 100000).toInt() + 100, notif)
    }

    companion object {
        const val KEY_ADB_WIFI_ENABLED = "adb_wifi_enabled"

        fun hasWriteSecureSettings(context: Context): Boolean =
            context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

        fun adbTcpPort(): Int? = runCatching {
            val clazz = Class.forName("android.os.SystemProperties")
            val get = clazz.getMethod("get", String::class.java, String::class.java)
            val raw = (get.invoke(null, "service.adb.tcp.port", "") as? String)?.trim().orEmpty()
            raw.toIntOrNull()?.takeIf { it in 1..65535 }
        }.getOrNull()

        fun isAdbWifiEnabled(context: Context): Boolean {
            val wifiEnabled = runCatching {
                Settings.Global.getInt(context.contentResolver, KEY_ADB_WIFI_ENABLED, 0) == 1
            }.getOrDefault(false)
            return wifiEnabled || adbTcpPort() != null
        }

        /** 若用户已开启保持无线调试且拥有 WRITE_SECURE_SETTINGS，则在启动/开机时自动拉起。 */
        fun ensureAdbWifiIfConfigured(context: Context, config: AgentConfig) {
            if (!config.keepAdbWifiEnabled) return
            if (!hasWriteSecureSettings(context)) return
            if (isAdbWifiEnabled(context)) return
            runCatching {
                Settings.Global.putInt(context.contentResolver, KEY_ADB_WIFI_ENABLED, 1)
            }
        }
    }
}
