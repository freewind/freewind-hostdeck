package com.freewind.hostdeck.collectors

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import org.json.JSONObject
import java.io.File

/**
 * 原生 PackageManager 应用清单 + Root/Shizuku `pm list packages` 补全（解决部分厂商 ROM 限制读取应用列表）。
 */
class AppsCollector(
    private val context: Context,
    private val privilege: PrivilegeEngine,
) {
    data class ShellPackageRecord(
        val packageName: String,
        val apkPath: String,
        val isSystem: Boolean,
        val disabled: Boolean,
    )

    fun collectAppsOverview(): JSONObject {
        val pm = context.packageManager
        val pmMap = pm.getInstalledPackages(PackageManager.GET_META_DATA)
            .associateBy { it.packageName }
        val shellRecords = if (privilege.hasElevatedShell()) {
            queryShellPackages()
        } else {
            emptyMap()
        }
        val allPackageNames = (pmMap.keys + shellRecords.keys).toSortedSet()
        val canSilentUninstall = privilege.hasElevatedShell()

        val entries = allPackageNames.mapNotNull { pkgName ->
            val pkg = pmMap[pkgName]
            val shell = shellRecords[pkgName]
            val ai = pkg?.applicationInfo
            val isSystem = if (ai != null) {
                (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0
            } else {
                shell?.isSystem ?: return@mapNotNull null
            }
            val label = if (ai != null) {
                runCatching { pm.getApplicationLabel(ai)?.toString() }.getOrNull()
                    ?.takeIf { it.isNotBlank() } ?: pkgName
            } else {
                pkgName
            }
            val apkPath = ai?.sourceDir?.takeIf { it.isNotBlank() } ?: shell?.apkPath.orEmpty()
            val apkSize = apkPath.takeIf { it.isNotBlank() }
                ?.let { runCatching { File(it).takeIf { f -> f.exists() }?.length() }.getOrNull() }
            val disabled = when {
                ai != null -> !ai.enabled
                shell != null -> shell.disabled
                else -> false
            }
            val statusTag = if (disabled) " [已停用]" else ""
            jsonObj {
                put("id", "pkg:$pkgName")
                put("name", "$label$statusTag")
                put("path", apkPath.ifBlank { pkgName })
                putNullable("bundleId", pkgName)
                putNullable("version", pkg?.versionName)
                putNullable("description", if (isSystem) "系统应用 ($pkgName)" else pkgName)
                putNullable("sizeBytes", apkSize)
                put("source", if (isSystem) "system" else "user")
                // 保持与 HostDeck AppEntrySchema 枚举完全一致
                put("kind", "linux-package")
                put("deletable", !isSystem && canSilentUninstall && pkgName != context.packageName)
            }
        }.sortedWith(
            compareBy<JSONObject> { it.getString("source") != "user" }
                .thenBy { it.getString("name").lowercase() }
        )

        val usedShell = shellRecords.size > pmMap.size
        val backend = if (usedShell) {
            "android-pm-shell-${privilege.activeTier().key}"
        } else {
            "android-pm-${privilege.activeTier().key}"
        }

        return jsonObj {
            put("platform", "android")
            put("sampledAt", System.currentTimeMillis())
            put("backend", backend)
            put("entries", jsonArr { entries.forEach { put(it) } })
            putNullable(
                "note",
                when {
                    canSilentUninstall && usedShell ->
                        "已启用 ${privilege.activeTier().label}：检测到系统限制读取应用列表，已通过 pm list packages 补全全部 ${entries.size} 项（部分未授权应用仅显示包名）；支持静默卸载与启动。"
                    canSilentUninstall ->
                        "已启用 ${privilege.activeTier().label}：支持静默卸载、启动及完整应用管理（定位按钮将直接在手机上启动应用）。"
                    else ->
                        "当前为 Standard 档位：已读取应用列表；静默卸载与绕过厂商列表限制需要 Root 或 Shizuku 授权。"
                }
            )
        }
    }

    /**
     * 供 `/api/android/adb/packages` 复用：优先使用 Root/Shizuku 的 `pm list packages`，避免厂商 ROM 拦截，
     * 并尽可能补充 `PackageManager.getApplicationLabel()` 返回的真实显示名（含中文名）。
     */
    fun listPackagesWithLabels(scope: String, query: String?): Pair<List<String>, Map<String, String>> {
        val q = query?.trim()?.lowercase().orEmpty()
        val onlyThirdParty = scope != "all"
        val pm = context.packageManager
        val pmMap = runCatching { pm.getInstalledPackages(0) }
            .getOrDefault(emptyList())
            .associateBy { it.packageName }
        val shellRecords = if (privilege.hasElevatedShell()) {
            queryShellPackages()
        } else {
            emptyMap()
        }

        val candidates = if (shellRecords.isNotEmpty()) {
            (shellRecords.keys + pmMap.keys).toSortedSet().mapNotNull { pkgName ->
                val isSys = shellRecords[pkgName]?.isSystem ?: run {
                    val ai = pmMap[pkgName]?.applicationInfo ?: return@mapNotNull null
                    (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0
                }
                if (onlyThirdParty && isSys) return@mapNotNull null
                pkgName
            }
        } else {
            pmMap.values
                .filter { pkg ->
                    val ai = pkg.applicationInfo ?: return@filter false
                    val isSys = (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0
                    !(onlyThirdParty && isSys)
                }
                .map { it.packageName }
                .sorted()
        }

        val labels = linkedMapOf<String, String>()
        val filtered = mutableListOf<String>()
        for (pkgName in candidates) {
            val ai = pmMap[pkgName]?.applicationInfo
            val label = if (ai != null) {
                runCatching { pm.getApplicationLabel(ai)?.toString()?.trim() }
                    .getOrNull()
                    ?.takeIf { it.isNotEmpty() }
            } else {
                null
            }
            if (q.isNotEmpty()) {
                val matchPkg = pkgName.lowercase().contains(q)
                val matchLabel = label?.lowercase()?.contains(q) == true
                if (!matchPkg && !matchLabel) continue
            }
            filtered.add(pkgName)
            if (label != null && label != pkgName) {
                labels[pkgName] = label
            }
        }
        return filtered to labels
    }

    private fun queryShellPackages(): Map<String, ShellPackageRecord> {
        val cmd = "echo '@@USER@@'; pm list packages -3 -f; echo '@@SYS@@'; pm list packages -s -f; echo '@@DIS@@'; pm list packages -d"
        val res = privilege.exec(cmd, timeoutMs = 20_000, maxBytes = 1024 * 1024, minTier = PrivilegeTier.SHIZUKU)
        if (!res.ok) return emptyMap()
        return parsePmPackagesOutput(res.stdout)
    }

    fun uninstallApp(id: String): String {
        val pkg = id.removePrefix("pkg:").trim()
        validatePackageName(pkg)
        if (pkg == context.packageName) {
            throw HttpApiException(400, "禁止卸载 HostDeck Agent 自身")
        }
        val res = privilege.exec(
            "pm uninstall ${PersistentRootShell.shellQuote(pkg)}",
            timeoutMs = 30_000,
            minTier = PrivilegeTier.SHIZUKU
        )
        if (!res.ok) {
            throw HttpApiException(500, res.stderr.ifBlank { res.stdout.ifBlank { "卸载失败" } })
        }
        return "已卸载 $pkg"
    }

    fun launchApp(id: String): String {
        val pkg = id.removePrefix("pkg:").trim()
        validatePackageName(pkg)
        val launchIntent = context.packageManager.getLaunchIntentForPackage(pkg)
        // Android 10+ 限制后台 Service 直接 startActivity，有 Root / Shizuku 时优先走 am start 绕过 BAL 限制。
        if (privilege.hasElevatedShell()) {
            val comp = launchIntent?.component?.flattenToShortString()
            val cmd = if (comp != null) {
                "am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${PersistentRootShell.shellQuote(comp)}"
            } else {
                "monkey -p ${PersistentRootShell.shellQuote(pkg)} -c android.intent.category.LAUNCHER 1"
            }
            val res = privilege.exec(cmd, timeoutMs = 10_000, minTier = PrivilegeTier.SHIZUKU)
            if (res.ok) return "已在手机上启动 $pkg"
        }
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching {
                context.startActivity(launchIntent)
                return "已在手机上启动 $pkg"
            }
        }
        throw HttpApiException(404, "该应用没有可启动的桌面入口：$pkg")
    }

    companion object {
        private val PKG_RE = Regex("^[A-Za-z0-9_.]+$")

        fun validatePackageName(pkg: String) {
            if (pkg.isBlank() || pkg.length > 200 || !PKG_RE.matches(pkg)) {
                throw HttpApiException(400, "包名格式不合法")
            }
        }

        fun parsePmPackagesOutput(output: String): Map<String, ShellPackageRecord> {
            val result = linkedMapOf<String, ShellPackageRecord>()
            val disabledSet = hashSetOf<String>()
            var section = ""

            for (rawLine in output.lineSequence()) {
                val line = rawLine.trim()
                if (line.isEmpty()) continue
                when (line) {
                    "@@USER@@" -> {
                        section = "user"
                        continue
                    }
                    "@@SYS@@" -> {
                        section = "sys"
                        continue
                    }
                    "@@DIS@@" -> {
                        section = "dis"
                        continue
                    }
                }
                if (!line.startsWith("package:")) continue
                val payload = line.removePrefix("package:")
                when (section) {
                    "dis" -> {
                        val pkg = payload.trim()
                        if (PKG_RE.matches(pkg)) disabledSet.add(pkg)
                    }
                    "user", "sys" -> {
                        val eqIdx = payload.lastIndexOf('=')
                        if (eqIdx <= 0 || eqIdx == payload.lastIndex) continue
                        val apkPath = payload.substring(0, eqIdx).trim()
                        val pkg = payload.substring(eqIdx + 1).trim()
                        if (!PKG_RE.matches(pkg)) continue
                        result[pkg] = ShellPackageRecord(
                            packageName = pkg,
                            apkPath = apkPath,
                            isSystem = section == "sys",
                            disabled = false,
                        )
                    }
                }
            }

            if (disabledSet.isEmpty()) return result
            return result.mapValues { (pkg, rec) ->
                if (pkg in disabledSet) rec.copy(disabled = true) else rec
            }
        }
    }
}
