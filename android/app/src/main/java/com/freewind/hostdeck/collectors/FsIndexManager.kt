package com.freewind.hostdeck.collectors

import android.content.Context
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * 封装随 APK 内置的原生 Rust 二进制 `freewind-fs-index`（位于 nativeLibraryDir/libfreewind_fs_index.so）：
 * - Root 档位经 su 运行，支持索引全机任意目录（含 /data 与 /storage/emulated/0）
 * - Shizuku / Standard 档位直走应用进程执行，免 Root 毫秒级索引整个 /storage/emulated/0
 */
class FsIndexManager(
    private val context: Context,
    private val privilege: PrivilegeEngine,
    private val diskCollector: DiskCollector,
) {
    private val dataDir: File = File(context.filesDir, "fs-index")

    fun binaryFile(): File = File(context.applicationInfo.nativeLibraryDir, BINARY_NAME)

    fun isAvailable(): Boolean {
        val bin = binaryFile()
        return bin.exists() && bin.canExecute()
    }

    private fun requireBinaryPath(): String {
        val bin = binaryFile()
        if (!bin.exists()) {
            throw HttpApiException(500, "未找到内置的 freewind-fs-index 原生二进制：${bin.absolutePath}")
        }
        return bin.absolutePath
    }

    private fun ensureDataDir() {
        if (!dataDir.exists()) {
            dataDir.mkdirs()
        }
    }

    private fun execCliJson(
        args: List<String>,
        timeoutMs: Long = 30_000L,
        maxBytes: Int = 8 * 1024 * 1024,
    ): JSONObject {
        ensureDataDir()
        val bin = requireBinaryPath()
        val fullArgs = listOf(bin, "--data-dir", dataDir.absolutePath) + args
        val cmd = fullArgs.joinToString(" ") { PersistentRootShell.shellQuote(it) }
        val res = if (privilege.hasRoot()) {
            privilege.root.execOneShot(cmd, timeoutMs = timeoutMs, maxBytes = maxBytes)
        } else {
            privilege.execLocal(cmd, timeoutMs = timeoutMs, maxBytes = maxBytes)
        }
        if (!res.ok) {
            val detail = res.stderr.trim().ifEmpty { res.stdout.trim() }
            if (detail.contains("not ready", ignoreCase = true) ||
                detail.contains("index not found", ignoreCase = true) ||
                detail.contains("not built", ignoreCase = true) ||
                detail.contains("no such file", ignoreCase = true) && detail.contains("index.fsidx")
            ) {
                throw HttpApiException(409, "尚未建立文件索引，请先执行全量重建或增量更新")
            }
            if (detail.contains("lock", ignoreCase = true) || detail.contains("already running", ignoreCase = true)) {
                throw HttpApiException(409, "当前已有索引更新任务正在执行，请稍后再试或先取消当前扫描")
            }
            throw HttpApiException(500, detail.ifBlank { "freewind-fs-index 执行失败（退出码 ${res.exitCode}）" })
        }
        val text = res.stdout.trim()
        return runCatching { JSONObject(text) }
            .getOrElse { throw HttpApiException(500, "解析 freewind-fs-index JSON 失败：${text.take(200)}") }
    }

    fun getStatus(): JSONObject {
        val raw = execCliJson(listOf("status", "--json"), timeoutMs = 10_000L)
        return toFsIndexStatus(raw)
    }

    fun getSettings(): JSONObject {
        val raw = execCliJson(listOf("config", "show", "--json"), timeoutMs = 10_000L)
        return toFsIndexSettings(raw)
    }

    fun updateSettings(body: JSONObject): JSONObject {
        ensureDataDir()
        val roots = jsonStringList(body.optJSONArray("roots")).distinct()
        val exclude = body.optString("exclude", "")
        val respectGitignore = body.optBoolean("respectGitignore", true)
        val workers = body.optInt("workers", 0).coerceIn(0, 256)
        val defaultSearchLimit = body.optInt("defaultSearchLimit", 200).coerceIn(1, 10_000)
        val allowMounts = jsonStringList(body.optJSONArray("allowMounts")).distinct()
        val denyMounts = jsonStringList(body.optJSONArray("denyMounts")).distinct()

        val toml = buildString {
            appendLine("roots = ${tomlStringArray(roots)}")
            appendLine("exclude = ${tomlBasicString(exclude)}")
            appendLine("respect_gitignore = $respectGitignore")
            appendLine("workers = $workers")
            appendLine("default_search_limit = $defaultSearchLimit")
            appendLine("allow_mounts = ${tomlStringArray(allowMounts)}")
            appendLine("deny_mounts = ${tomlStringArray(denyMounts)}")
        }

        val configPath = File(dataDir, "config.toml")
        val previous = if (configPath.exists()) runCatching { configPath.readText() }.getOrNull() else null
        writeConfigAtomic(configPath, toml)

        return try {
            val checked = execCliJson(listOf("config", "check", "--json"), timeoutMs = 10_000L)
            if (!checked.optBoolean("valid", false)) {
                throw HttpApiException(400, checked.optString("error", "索引配置校验未通过"))
            }
            val cfgObj = checked.optJSONObject("config")
            if (cfgObj != null) toFsIndexSettings(cfgObj) else getSettings()
        } catch (e: Throwable) {
            if (previous != null) {
                runCatching { writeConfigAtomic(configPath, previous) }
            }
            if (e is HttpApiException) throw e
            throw HttpApiException(400, "索引配置校验失败：${e.message}")
        }
    }

    private fun writeConfigAtomic(configFile: File, content: String) {
        val bytes = content.toByteArray(Charsets.UTF_8)
        if (privilege.hasRoot()) {
            privilege.root.writeStreamToPath(configFile.absolutePath, bytes.inputStream())
        } else {
            configFile.parentFile?.mkdirs()
            val tmp = File(configFile.parentFile, "${configFile.name}.tmp")
            tmp.writeBytes(bytes)
            if (!tmp.renameTo(configFile)) {
                configFile.writeBytes(bytes)
                tmp.delete()
            }
        }
    }

    fun rebuild(scope: String, path: String?, paths: List<String>): JSONObject {
        val args = mutableListOf("update", "--json")
        when (scope) {
            "full" -> args.add("--full")
            "directory" -> {
                val targets = (paths + listOfNotNull(path?.takeIf { it.isNotBlank() })).distinct()
                if (targets.isNotEmpty()) {
                    args.add("--")
                    args.addAll(targets)
                }
            }
        }
        val raw = execCliJson(args, timeoutMs = 180_000L)
        return toRebuildResult(raw, scope)
    }

    fun browse(
        path: String,
        query: String,
        mode: String,
        kind: String,
        sort: String?,
        order: String?,
        limit: Int,
        offset: Int,
    ): JSONObject {
        val cleanPath = path.trim().ifEmpty { "/" }
        val cleanQuery = query.trim()
        if (cleanQuery.isNotEmpty()) {
            val args = mutableListOf("search", "--json", "--mode", mode, "--kind", kind)
            if (cleanPath != "/") {
                args.addAll(listOf("--root", cleanPath))
            }
            if (!sort.isNullOrBlank()) args.addAll(listOf("--sort", sort))
            if (!order.isNullOrBlank()) args.addAll(listOf("--order", order))
            args.addAll(listOf("--limit", limit.coerceAtLeast(0).toString()))
            if (offset > 0) args.addAll(listOf("--offset", offset.toString()))
            args.addAll(listOf("--", cleanQuery))
            val res = execCliJson(args, timeoutMs = 20_000L)
            return jsonObj {
                put("path", cleanPath)
                put("query", cleanQuery)
                put("mode", "search")
                putNullable("indexedAt", msToSecOrNull(res, "indexed_at_ms"))
                put("totalCount", res.optLong("total_matches", 0L))
                put("truncated", res.optBoolean("truncated", false))
                put("items", mapBrowseNodes(res.optJSONArray("items")))
            }
        }

        val args = mutableListOf("browse", "--json", "--kind", kind)
        if (!sort.isNullOrBlank()) args.addAll(listOf("--sort", sort))
        if (!order.isNullOrBlank()) args.addAll(listOf("--order", order))
        args.addAll(listOf("--limit", limit.coerceAtLeast(0).toString()))
        if (offset > 0) args.addAll(listOf("--offset", offset.toString()))
        args.addAll(listOf("--", cleanPath))
        val res = execCliJson(args, timeoutMs = 20_000L)
        return jsonObj {
            put("path", res.optString("path", cleanPath))
            put("query", "")
            put("mode", "browse")
            putNullable("indexedAt", msToSecOrNull(res, "indexed_at_ms"))
            put("totalCount", res.optLong("total_count", 0L))
            put("truncated", res.optBoolean("truncated", false))
            put("items", mapBrowseNodes(res.optJSONArray("items")))
        }
    }

    fun search(body: JSONObject): JSONObject {
        val args = mutableListOf("search", "--json")
        for (root in jsonStringList(body.optJSONArray("roots"))) {
            args.addAll(listOf("--root", root))
        }
        body.optString("mode").takeIf { it.isNotBlank() }?.let { args.addAll(listOf("--mode", it)) }
        if (body.optBoolean("caseSensitive", false)) args.add("--case-sensitive")
        body.optString("kind").takeIf { it.isNotBlank() }?.let { args.addAll(listOf("--kind", it)) }
        val exts = jsonStringList(body.optJSONArray("ext"))
        if (exts.isNotEmpty()) args.addAll(listOf("--ext", exts.joinToString(",")))
        body.optString("pathGlob").takeIf { it.isNotBlank() }?.let { args.addAll(listOf("--glob", it)) }
        for (rule in jsonStringList(body.optJSONArray("exclude"))) {
            args.addAll(listOf("--exclude", rule))
        }
        if (body.has("maxDepth") && !body.isNull("maxDepth")) {
            args.addAll(listOf("--max-depth", body.optInt("maxDepth").toString()))
        }
        if (body.optBoolean("noHidden", false)) args.add("--no-hidden")
        if (body.has("minSize") && !body.isNull("minSize")) {
            val ms = body.optLong("minSize", 0L)
            if (ms > 0L) args.addAll(listOf("--min-size", ms.toString()))
        }
        body.optString("sortBy").takeIf { it.isNotBlank() }?.let { args.addAll(listOf("--sort", it)) }
        body.optString("sortOrder").takeIf { it.isNotBlank() }?.let { args.addAll(listOf("--order", it)) }
        if (body.has("limit") && !body.isNull("limit")) {
            args.addAll(listOf("--limit", body.optInt("limit", 200).coerceAtLeast(0).toString()))
        }
        if (body.has("offset") && !body.isNull("offset")) {
            val off = body.optInt("offset", 0)
            if (off > 0) args.addAll(listOf("--offset", off.toString()))
        }
        val keyword = body.optString("keyword", "").trim()
        if (keyword.isNotEmpty()) {
            args.addAll(listOf("--", keyword))
        }

        val res = execCliJson(args, timeoutMs = 20_000L)
        val items = JSONArray()
        val rawItems = res.optJSONArray("items")
        if (rawItems != null) {
            for (i in 0 until rawItems.length()) {
                val item = rawItems.optJSONObject(i) ?: continue
                items.put(jsonObj {
                    put("path", item.optString("path"))
                    put("name", item.optString("name"))
                    put("kind", item.optString("kind", "file"))
                    put("size", item.optLong("size", 0L))
                    put("allocatedSize", item.optLong("allocated_size", 0L))
                    put("mtime", item.optLong("mtime_ms", 0L) / 1000L)
                    put("hidden", item.optBoolean("hidden", false))
                    put("score", item.optDouble("score", 0.0))
                })
            }
        }
        return jsonObj {
            put("roots", res.optJSONArray("roots") ?: JSONArray())
            putNullable("keyword", res.opt("keyword").takeIf { it != JSONObject.NULL })
            put("items", items)
            put("totalMatches", res.optLong("total_matches", 0L))
            put("limit", res.optInt("limit", 200))
            put("offset", res.optInt("offset", 0))
            put("truncated", res.optBoolean("truncated", false))
            putNullable("indexedAt", msToSecOrNull(res, "indexed_at_ms"))
            put("elapsedMs", res.optLong("elapsed_ms", 0L))
        }
    }

    /** 供 `/api/files/search` 使用的索引加速查询；索引未就绪时返回 null 交由实时扫描回退。 */
    fun tryFileSearchViaIndex(
        root: String?,
        query: String,
        mode: String,
        caseSensitive: Boolean,
        maxDepth: Int?,
        limit: Int,
    ): JSONObject? {
        if (!isAvailable()) return null
        val st = runCatching { getStatus() }.getOrNull() ?: return null
        if (!st.optBoolean("ready", false)) return null

        val args = mutableListOf("search", "--json", "--mode", mode, "--limit", limit.toString())
        val cleanRoot = root?.trim().orEmpty()
        if (cleanRoot.isNotEmpty() && cleanRoot != "/") {
            args.addAll(listOf("--root", cleanRoot))
        }
        if (caseSensitive) args.add("--case-sensitive")
        if (maxDepth != null && maxDepth > 0) {
            args.addAll(listOf("--max-depth", maxDepth.toString()))
        }
        args.addAll(listOf("--", query))

        val res = runCatching { execCliJson(args, timeoutMs = 15_000L) }.getOrNull() ?: return null
        val rawItems = res.optJSONArray("items") ?: JSONArray()
        val matches = JSONArray()
        for (i in 0 until rawItems.length()) {
            val item = rawItems.optJSONObject(i) ?: continue
            matches.put(jsonObj {
                put("path", item.optString("path"))
                put("name", item.optString("name"))
                put("kind", item.optString("kind", "file"))
                put("size", item.optLong("size", 0L))
                put("modified", item.optLong("mtime_ms", 0L) / 1000L)
                put("source", "name")
                putNullable("snippet", null)
                putNullable("lineNumber", null)
            })
        }
        return jsonObj {
            put("root", cleanRoot.ifEmpty { "/" })
            put("query", query)
            put("matches", matches)
            put("scannedFiles", res.optLong("total_matches", matches.length().toLong()))
            put("truncated", res.optBoolean("truncated", false))
            put("engine", "index")
            putNullable("indexedAt", msToSecOrNull(res, "indexed_at_ms"))
        }
    }

    fun clean(): JSONObject {
        val raw = execCliJson(listOf("clean", "--json"), timeoutMs = 10_000L)
        return jsonObj { put("removed", raw.optBoolean("removed", false)) }
    }

    fun listMounts(): JSONObject {
        val raw = execCliJson(listOf("mounts", "list", "--json"), timeoutMs = 10_000L)
        val diskVolumes = runCatching { diskCollector.collectDisksOverview().optJSONArray("volumes") }.getOrNull()
        val volByMount = mutableMapOf<String, JSONObject>()
        if (diskVolumes != null) {
            for (i in 0 until diskVolumes.length()) {
                val v = diskVolumes.optJSONObject(i) ?: continue
                val mp = v.optString("mountPoint").trimEnd('/').ifEmpty { "/" }
                volByMount[mp] = v
            }
        }
        val rawMounts = raw.optJSONArray("mounts") ?: JSONArray()
        val mounts = JSONArray()
        for (i in 0 until rawMounts.length()) {
            val m = rawMounts.optJSONObject(i) ?: continue
            val mp = m.optString("path").trimEnd('/').ifEmpty { "/" }
            val vol = volByMount[mp]
            mounts.put(jsonObj {
                put("id", m.optString("id"))
                put("path", m.optString("path"))
                put("source", m.optString("source"))
                put("fstype", m.optString("fstype"))
                put("isLocal", m.optBoolean("is_local", true))
                putNullable("uuid", m.opt("uuid").takeIf { it != JSONObject.NULL })
                putNullable("dev", m.opt("dev").takeIf { it != JSONObject.NULL })
                put("category", m.optString("category"))
                put("decision", m.optString("decision", "pending"))
                put("mounted", m.optBoolean("mounted", true))
                put("indexed", m.optBoolean("indexed", false))
                put("reason", m.optString("reason"))
                if (vol != null) {
                    put("canUnmount", vol.optBoolean("canUnmount", false))
                    put("canEject", vol.optBoolean("canEject", false))
                    put("removable", vol.optBoolean("removable", false))
                    putNullable("internal", vol.opt("internal").takeIf { it != JSONObject.NULL })
                }
            })
        }
        return jsonObj {
            put("mounts", mounts)
            put("pendingCount", raw.optInt("pending_count", 0))
            put("allowedCount", raw.optInt("allowed_count", 0))
            put("deniedCount", raw.optInt("denied_count", 0))
        }
    }

    fun setMountDecision(body: JSONObject): JSONObject {
        val key = body.optString("id").takeIf { it.isNotBlank() }
            ?: body.optString("path").takeIf { it.isNotBlank() }
            ?: throw HttpApiException(400, "必须提供挂载点 id 或 path")
        val decision = body.optString("decision", "pending")
        val apply = body.optBoolean("apply", true)
        val sub = when (decision) {
            "allow" -> "allow"
            "deny" -> "deny"
            else -> "reset"
        }
        val args = mutableListOf("mounts", sub, "--json")
        if (!apply) args.add("--no-apply")
        args.addAll(listOf("--", key))
        val raw = execCliJson(args, timeoutMs = 120_000L)
        return jsonObj {
            put("key", raw.optString("key", key))
            put("decision", raw.optString("decision", decision))
            put("allowMounts", raw.optJSONArray("allow_mounts") ?: JSONArray())
            put("denyMounts", raw.optJSONArray("deny_mounts") ?: JSONArray())
            putNullable("action", raw.opt("action").takeIf { it != JSONObject.NULL })
            val pruned = raw.optJSONObject("pruned")
            putNullable("pruned", pruned?.let { toPruneResult(it) })
            val updated = raw.optJSONObject("updated")
            putNullable("updated", updated?.let { toRebuildResult(it, "incremental") })
        }
    }

    fun previewMount(path: String, limit: Int): JSONObject {
        val raw = execCliJson(
            listOf("mounts", "preview", "--json", "--limit", limit.coerceIn(1, 500).toString(), "--", path),
            timeoutMs = 8_000L
        )
        val rawItems = raw.optJSONArray("items") ?: JSONArray()
        val items = JSONArray()
        for (i in 0 until rawItems.length()) {
            val item = rawItems.optJSONObject(i) ?: continue
            items.put(jsonObj {
                put("name", item.optString("name"))
                put("path", item.optString("path"))
                put("kind", item.optString("kind", "file"))
                put("size", item.optLong("size", 0L))
                put("mtime", item.optLong("mtime_ms", 0L) / 1000L)
                put("hidden", item.optBoolean("hidden", false))
            })
        }
        return jsonObj {
            put("mountPath", raw.optString("mount_path", path))
            put("path", raw.optString("path", path))
            put("items", items)
            put("totalCount", raw.optLong("total_count", items.length().toLong()))
            put("truncated", raw.optBoolean("truncated", false))
            put("elapsedMs", raw.optLong("elapsed_ms", 0L))
        }
    }

    fun prune(): JSONObject {
        val raw = execCliJson(listOf("prune", "--json"), timeoutMs = 30_000L)
        return toPruneResult(raw)
    }

    fun cancel(): JSONObject {
        val raw = execCliJson(listOf("cancel", "--json"), timeoutMs = 10_000L)
        return jsonObj {
            put("cancelled", raw.optBoolean("cancelled", false))
            put("method", raw.optString("method", "none"))
            put("message", raw.optString("message", ""))
            putNullable("pid", raw.opt("pid").takeIf { it != JSONObject.NULL })
        }
    }

    private fun toFsIndexStatus(raw: JSONObject): JSONObject {
        val sp = raw.optJSONObject("sync_progress")
        return jsonObj {
            put("ready", raw.optBoolean("ready", false))
            put("dataDir", raw.optString("data_dir", dataDir.absolutePath))
            put("indexPath", raw.optString("index_path", File(dataDir, "index.fsidx").absolutePath))
            put("configPath", raw.optString("config_path", File(dataDir, "config.toml").absolutePath))
            put("platform", raw.optString("platform", "android"))
            putNullable("builtAt", msToSecOrNull(raw, "built_at_ms"))
            putNullable("updatedAt", msToSecOrNull(raw, "updated_at_ms"))
            put("roots", raw.optJSONArray("roots") ?: JSONArray())
            put("dirCount", raw.optLong("dir_count", 0L))
            put("fileCount", raw.optLong("file_count", 0L))
            put("totalSize", raw.optLong("total_size", 0L))
            put("totalAllocatedSize", raw.optLong("total_allocated_size", 0L))
            put("indexSizeBytes", raw.optLong("index_size_bytes", 0L))
            put("incrementalCapable", raw.optBoolean("incremental_capable", false))
            putNullable("incrementalReason", raw.opt("incremental_reason").takeIf { it != JSONObject.NULL })
            put("skippedCount", raw.optLong("skipped_count", 0L))
            put("skippedPaths", raw.optJSONArray("skipped_paths") ?: JSONArray())
            put("freshness", raw.optString("freshness", if (raw.optBoolean("ready", false)) "fresh" else "not_ready"))
            put("stale", raw.optBoolean("stale", !raw.optBoolean("ready", false)))
            putNullable("staleReason", raw.opt("stale_reason").takeIf { it != JSONObject.NULL })
            put("updating", raw.optBoolean("updating", false))
            putNullable("ageMs", raw.opt("age_ms").takeIf { it != JSONObject.NULL })
            put("configRoots", raw.optJSONArray("config_roots") ?: raw.optJSONArray("roots") ?: JSONArray())
            put("configRootsChanged", raw.optBoolean("config_roots_changed", false))
            putNullable("cursorEventId", raw.opt("cursor_event_id").takeIf { it != JSONObject.NULL })
            putNullable("currentEventId", raw.opt("current_event_id").takeIf { it != JSONObject.NULL })
            putNullable("eventLag", raw.opt("event_lag").takeIf { it != JSONObject.NULL })
            put("watchInstalled", raw.optBoolean("watch_installed", false))
            put("watchRunning", raw.optBoolean("watch_running", false))
            putNullable("watchPid", raw.opt("watch_pid").takeIf { it != JSONObject.NULL })
            putNullable("syncProgress", sp?.let {
                jsonObj {
                    put("phase", it.optString("phase"))
                    put("mode", it.optString("mode"))
                    put("dirs", it.optLong("dirs", 0L))
                    put("files", it.optLong("files", 0L))
                    put("skipped", it.optLong("skipped", 0L))
                    put("totalSize", it.optLong("total_size", 0L))
                    putNullable("changedDirsDone", it.opt("changed_dirs_done").takeIf { v -> v != JSONObject.NULL })
                    putNullable("changedDirsTotal", it.opt("changed_dirs_total").takeIf { v -> v != JSONObject.NULL })
                    putNullable("currentPath", it.opt("current_path").takeIf { v -> v != JSONObject.NULL })
                    put("elapsedMs", it.optLong("elapsed_ms", 0L))
                }
            })
            put("configExcludeChanged", raw.optBoolean("config_exclude_changed", false))
            put("pendingMountsCount", raw.optInt("pending_mounts_count", 0))
            put("blockedMountsCount", raw.optInt("blocked_mounts_count", 0))
        }
    }

    private fun toFsIndexSettings(raw: JSONObject): JSONObject = jsonObj {
        put("roots", raw.optJSONArray("roots") ?: JSONArray())
        put("exclude", raw.optString("exclude", ""))
        put("respectGitignore", raw.optBoolean("respect_gitignore", true))
        put("workers", raw.optInt("workers", 0))
        val limit = raw.optInt("default_search_limit", 200)
        put("defaultSearchLimit", if (limit in 1..10_000) limit else 200)
        put("allowMounts", raw.optJSONArray("allow_mounts") ?: JSONArray())
        put("denyMounts", raw.optJSONArray("deny_mounts") ?: JSONArray())
    }

    private fun toRebuildResult(raw: JSONObject, requestedScope: String): JSONObject {
        val mode = raw.optString("mode", requestedScope)
        val scope = when (mode) {
            "full" -> "full"
            "directory" -> "directory"
            else -> "incremental"
        }
        return jsonObj {
            put("scope", scope)
            put("mode", mode)
            put("roots", raw.optJSONArray("roots") ?: JSONArray())
            putNullable("changedDirs", raw.opt("changed_dirs").takeIf { it != JSONObject.NULL })
            putNullable("fallbackReason", raw.opt("fallback_reason").takeIf { it != JSONObject.NULL })
            put("dirCount", raw.optLong("dir_count", 0L))
            put("fileCount", raw.optLong("file_count", 0L))
            put("totalSize", raw.optLong("total_size", 0L))
            put("totalAllocatedSize", raw.optLong("total_allocated_size", 0L))
            put("indexSizeBytes", raw.optLong("index_size_bytes", 0L))
            put("skippedCount", raw.optLong("skipped_count", 0L))
            put("updatedAt", raw.optLong("updated_at_ms", System.currentTimeMillis()) / 1000L)
            put("elapsedMs", raw.optLong("elapsed_ms", 0L))
        }
    }

    private fun toPruneResult(raw: JSONObject): JSONObject = jsonObj {
        put("removedEntries", raw.optLong("removed_entries", 0L))
        put("removedSkipped", raw.optLong("removed_skipped", 0L))
        put("changed", raw.optBoolean("changed", false))
        put("dirCount", raw.optLong("dir_count", 0L))
        put("fileCount", raw.optLong("file_count", 0L))
        put("totalSize", raw.optLong("total_size", 0L))
        put("totalAllocatedSize", raw.optLong("total_allocated_size", 0L))
        put("skippedCount", raw.optLong("skipped_count", 0L))
        put("indexSizeBytes", raw.optLong("index_size_bytes", 0L))
        put("elapsedMs", raw.optLong("elapsed_ms", 0L))
    }

    private fun mapBrowseNodes(rawItems: JSONArray?): JSONArray {
        val out = JSONArray()
        if (rawItems == null) return out
        for (i in 0 until rawItems.length()) {
            val item = rawItems.optJSONObject(i) ?: continue
            out.put(jsonObj {
                put("path", item.optString("path"))
                put("name", item.optString("name"))
                put("kind", item.optString("kind", "file"))
                put("size", item.optLong("size", 0L))
                put("allocatedSize", item.optLong("allocated_size", 0L))
                put("mtime", item.optLong("mtime_ms", 0L) / 1000L)
                put("hidden", item.optBoolean("hidden", false))
                if (item.has("file_count") && !item.isNull("file_count")) {
                    put("fileCount", item.optLong("file_count", 0L))
                }
                if (item.has("dir_count") && !item.isNull("dir_count")) {
                    put("dirCount", item.optLong("dir_count", 0L))
                }
                if (item.has("score") && !item.isNull("score")) {
                    put("score", item.optDouble("score", 0.0))
                }
            })
        }
        return out
    }

    companion object {
        const val BINARY_NAME = "libfreewind_fs_index.so"

        private fun msToSecOrNull(obj: JSONObject, key: String): Long? {
            if (!obj.has(key) || obj.isNull(key)) return null
            return obj.optLong(key) / 1000L
        }

        private fun jsonStringList(arr: JSONArray?): List<String> {
            if (arr == null) return emptyList()
            return (0 until arr.length()).mapNotNull { arr.optString(it).trim().takeIf(String::isNotEmpty) }
        }

        private fun tomlBasicString(value: String): String {
            val escaped = value
                .replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\r", "\\r")
                .replace("\n", "\\n")
                .replace("\t", "\\t")
            return "\"$escaped\""
        }

        private fun tomlStringArray(items: List<String>): String =
            items.joinToString(", ", prefix = "[", postfix = "]") { tomlBasicString(it) }
    }
}
