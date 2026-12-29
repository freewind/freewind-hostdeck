package com.freewind.hostdeck.collectors

import android.os.Environment
import android.webkit.MimeTypeMap
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.HttpRequest
import com.freewind.hostdeck.http.HttpResponse
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import com.freewind.hostdeck.privilege.ProcessCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.URLEncoder

/**
 * 双模文件管理器：
 * - 常规路径（/sdcard 及可读路径）直走原生 Java File IO（零开销、大文件流式传输 + HTTP Range 206）
 * - Root 档访问受限系统目录（/, /data, /data/data, /data/adb, /system 等）自动无缝走 Root IO 通道
 */
class FilesManager(
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
) {
    fun defaultRootPath(): String {
        val configured = config.filesRootPath
        if (configured.isNotBlank()) return configured
        return if (privilege.hasRoot()) "/" else Environment.getExternalStorageDirectory().absolutePath
    }

    fun defaultStartPath(): String {
        val configured = config.filesDefaultPath
        if (configured.isNotBlank()) return configured
        return Environment.getExternalStorageDirectory().absolutePath
    }

    private fun resolvePath(raw: String?): String {
        val trimmed = raw?.trim().orEmpty()
        val candidate = if (trimmed.isEmpty()) defaultStartPath() else trimmed
        val normalized = File(candidate).canonicalPathOrNormalized()
        if (!privilege.hasRoot()) {
            val sdcard = Environment.getExternalStorageDirectory().absolutePath
            if (!normalized.startsWith(sdcard) && !normalized.startsWith("/storage/")) {
                throw HttpApiException(403, "非 Root 模式下仅允许访问存储目录（$sdcard）")
            }
        }
        return normalized
    }

    private fun isDangerousDeleteTarget(path: String): Boolean {
        val clean = path.trimEnd('/').ifEmpty { "/" }
        return clean in setOf(
            "/", "/system", "/vendor", "/product", "/data", "/data/data",
            "/data/adb", "/storage", "/storage/emulated", "/storage/emulated/0", "/sdcard"
        )
    }

    fun listDirectory(rawPath: String?): JSONObject {
        val target = resolvePath(rawPath)
        val file = File(target)
        val entries = JSONArray()

        val directChildren = if (file.exists() && file.isDirectory && file.canRead()) {
            file.listFiles()
        } else null

        if (directChildren != null) {
            val sorted = directChildren.sortedWith(
                compareBy<File> { !it.isDirectory }.thenBy { it.name.lowercase() }
            )
            for (child in sorted) {
                val isDir = child.isDirectory
                entries.put(jsonObj {
                    put("name", child.name)
                    put("path", child.absolutePath)
                    put("kind", if (isDir) "dir" else "file")
                    put("size", if (isDir) 0L else child.length())
                    put("modified", child.lastModified() / 1000L)
                })
            }
            return jsonObj {
                put("path", target)
                put("entries", entries)
            }
        }

        if (!privilege.hasRoot()) {
            throw HttpApiException(403, "无权访问目录：$target（请授予所有文件访问权限或启用 Root）")
        }

        // Root 档读受限系统目录：逐条输出 kind|size|mtime|name
        val q = PersistentRootShell.shellQuote(target)
        val script = """
            if [ ! -d $q ]; then echo "__NOT_DIR__"; exit 2; fi
            cd $q || exit 1
            for f in .* *; do
              [ "${'$'}f" = "." ] || [ "${'$'}f" = ".." ] && continue
              [ ! -e "${'$'}f" ] && [ ! -L "${'$'}f" ] && continue
              if [ -d "${'$'}f" ]; then
                mt=${'$'}(stat -c %Y "${'$'}f" 2>/dev/null || echo 0)
                printf 'd\t0\t%s\t%s\n' "${'$'}mt" "${'$'}f"
              else
                st=${'$'}(stat -c '%s	%Y' "${'$'}f" 2>/dev/null || printf '0\t0')
                printf 'f\t%s\t%s\n' "${'$'}st" "${'$'}f"
              fi
            done
        """.trimIndent()
        val res = privilege.exec(script, timeoutMs = 15_000, maxBytes = 2 * 1024 * 1024, minTier = PrivilegeTier.ROOT)
        if (!res.ok) {
            if (res.stdout.contains("__NOT_DIR__")) throw HttpApiException(404, "目录不存在：$target")
            throw HttpApiException(500, res.stderr.ifBlank { "读取目录失败：$target" })
        }

        data class RootRow(val isDir: Boolean, val size: Long, val mtime: Long, val name: String)
        val rows = mutableListOf<RootRow>()
        for (line in res.stdout.lineSequence()) {
            val parts = line.split('\t', limit = 4)
            if (parts.size < 4) continue
            val isDir = parts[0] == "d"
            val size = parts[1].toLongOrNull() ?: 0L
            val mtime = parts[2].toLongOrNull() ?: 0L
            val name = parts[3]
            if (name.isEmpty()) continue
            rows.add(RootRow(isDir, size, mtime, name))
        }
        val prefix = if (target == "/") "" else target.trimEnd('/')
        for (r in rows.sortedWith(compareBy<RootRow> { !it.isDir }.thenBy { it.name.lowercase() })) {
            entries.put(jsonObj {
                put("name", r.name)
                put("path", "$prefix/${r.name}")
                put("kind", if (r.isDir) "dir" else "file")
                put("size", if (r.isDir) 0L else r.size)
                put("modified", r.mtime)
            })
        }
        return jsonObj {
            put("path", target)
            put("entries", entries)
        }
    }

    fun readFileContent(rawPath: String?): JSONObject {
        val target = resolvePath(rawPath)
        val file = File(target)
        if (file.exists() && file.isFile && file.canRead()) {
            if (file.length() > MAX_TEXT_EDIT_BYTES) {
                throw HttpApiException(400, "文件超过 2 MB，不支持在线文本编辑，请使用下载")
            }
            return jsonObj {
                put("path", target)
                put("content", file.readText(Charsets.UTF_8))
                put("size", file.length())
                put("modified", file.lastModified() / 1000L)
            }
        }
        if (!privilege.hasRoot()) {
            throw HttpApiException(404, "文件不存在或无权读取：$target")
        }
        val q = PersistentRootShell.shellQuote(target)
        val statRes = privilege.exec("stat -c '%s %Y' $q 2>/dev/null", timeoutMs = 5_000, minTier = PrivilegeTier.ROOT)
        if (!statRes.ok || statRes.stdout.isBlank()) throw HttpApiException(404, "文件不存在：$target")
        val parts = statRes.stdout.trim().split(' ')
        val size = parts.getOrNull(0)?.toLongOrNull() ?: 0L
        val mtime = parts.getOrNull(1)?.toLongOrNull() ?: 0L
        if (size > MAX_TEXT_EDIT_BYTES) {
            throw HttpApiException(400, "文件超过 2 MB，不支持在线文本编辑，请使用下载")
        }
        val bytes = privilege.root.execBytes("cat $q", timeoutMs = 10_000, maxBytes = MAX_TEXT_EDIT_BYTES + 1024)
        return jsonObj {
            put("path", target)
            put("content", bytes.toString(Charsets.UTF_8))
            put("size", size)
            put("modified", mtime)
        }
    }

    fun writeFileContent(rawPath: String, content: String): String {
        val target = resolvePath(rawPath)
        val bytes = content.toByteArray(Charsets.UTF_8)
        if (bytes.size > MAX_TEXT_EDIT_BYTES) {
            throw HttpApiException(400, "文本内容超过 2 MB 上限")
        }
        val file = File(target)
        if (file.parentFile?.canWrite() == true && (!file.exists() || file.canWrite())) {
            file.writeBytes(bytes)
            return "已保存文件 $target"
        }
        if (!privilege.hasRoot()) throw HttpApiException(403, "无权写入文件：$target")
        privilege.root.writeStreamToPath(target, bytes.inputStream())
        return "已通过 Root 保存文件 $target"
    }

    fun createDirectory(parentPath: String, name: String): String {
        validateEntryName(name)
        val parent = resolvePath(parentPath)
        val full = joinPath(parent, name)
        val target = File(full)
        if (target.exists()) throw HttpApiException(409, "目标已存在：$full")
        if (target.parentFile?.canWrite() == true && target.mkdir()) {
            return "已创建目录 $name"
        }
        if (!privilege.hasRoot()) throw HttpApiException(403, "无权创建目录：$full")
        val res = privilege.exec("mkdir -p ${PersistentRootShell.shellQuote(full)}", minTier = PrivilegeTier.ROOT)
        if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "创建目录失败" })
        return "已创建目录 $name"
    }

    fun createFile(parentPath: String, name: String): String {
        validateEntryName(name)
        val parent = resolvePath(parentPath)
        val full = joinPath(parent, name)
        val target = File(full)
        if (target.exists()) throw HttpApiException(409, "目标已存在：$full")
        if (target.parentFile?.canWrite() == true && target.createNewFile()) {
            return "已创建文件 $name"
        }
        if (!privilege.hasRoot()) throw HttpApiException(403, "无权创建文件：$full")
        val res = privilege.exec("touch ${PersistentRootShell.shellQuote(full)}", minTier = PrivilegeTier.ROOT)
        if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "创建文件失败" })
        return "已创建文件 $name"
    }

    fun renameEntry(rawPath: String, newName: String): String {
        validateEntryName(newName)
        val srcPath = resolvePath(rawPath)
        val src = File(srcPath)
        val dst = File(src.parent ?: "/", newName)
        if (dst.exists()) throw HttpApiException(409, "目标名称已存在：$newName")
        if (src.exists() && src.renameTo(dst)) {
            return "已重命名为 $newName"
        }
        if (!privilege.hasRoot()) throw HttpApiException(403, "重命名失败：$srcPath")
        val res = privilege.exec(
            "mv ${PersistentRootShell.shellQuote(srcPath)} ${PersistentRootShell.shellQuote(dst.absolutePath)}",
            minTier = PrivilegeTier.ROOT
        )
        if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "重命名失败" })
        return "已重命名为 $newName"
    }

    fun deleteEntries(paths: List<String>): JSONObject {
        val completed = JSONArray()
        val failed = JSONArray()
        for (raw in paths) {
            try {
                val target = resolvePath(raw)
                if (isDangerousDeleteTarget(target)) {
                    throw HttpApiException(400, "禁止删除系统根目录：$target")
                }
                val f = File(target)
                val deleted = if (f.exists()) f.deleteRecursively() else false
                if (deleted) {
                    completed.put(target)
                } else if (privilege.hasRoot()) {
                    val res = privilege.exec(
                        "rm -rf -- ${PersistentRootShell.shellQuote(target)}",
                        timeoutMs = 30_000,
                        minTier = PrivilegeTier.ROOT
                    )
                    if (res.ok) completed.put(target)
                    else failed.put(jsonObj { put("path", target); put("message", res.stderr.ifBlank { "删除失败" }) })
                } else {
                    failed.put(jsonObj { put("path", target); put("message", "无权删除或路径不存在") })
                }
            } catch (e: Throwable) {
                failed.put(jsonObj { put("path", raw); put("message", e.message ?: "删除失败") })
            }
        }
        return jsonObj {
            put("completed", completed)
            put("failed", failed)
        }
    }

    fun copyOrMoveEntries(paths: List<String>, destPath: String, move: Boolean, conflictPolicy: String): JSONObject {
        val destDir = resolvePath(destPath)
        val completed = JSONArray()
        val failed = JSONArray()
        for (raw in paths) {
            try {
                val srcPath = resolvePath(raw)
                val src = File(srcPath)
                var targetFile = File(destDir, src.name)
                if (targetFile.exists()) {
                    when (conflictPolicy) {
                        "skip" -> { completed.put(srcPath); continue }
                        "overwrite" -> { targetFile.deleteRecursively() }
                        "rename" -> { targetFile = uniqueFile(File(destDir), src.name) }
                        else -> throw HttpApiException(409, "目标已存在：${targetFile.absolutePath}")
                    }
                }
                val done = runCatching {
                    if (src.exists() && src.canRead() && File(destDir).canWrite()) {
                        if (move && src.renameTo(targetFile)) true
                        else {
                            src.copyRecursively(targetFile, overwrite = true)
                            if (move) src.deleteRecursively()
                            true
                        }
                    } else false
                }.getOrDefault(false)

                if (done) {
                    completed.put(srcPath)
                } else if (privilege.hasRoot()) {
                    val op = if (move) "mv" else "cp -a"
                    val res = privilege.exec(
                        "$op ${PersistentRootShell.shellQuote(srcPath)} ${PersistentRootShell.shellQuote(targetFile.absolutePath)}",
                        timeoutMs = 60_000,
                        minTier = PrivilegeTier.ROOT
                    )
                    if (res.ok) completed.put(srcPath)
                    else failed.put(jsonObj { put("path", srcPath); put("message", res.stderr.ifBlank { "操作失败" }) })
                } else {
                    failed.put(jsonObj { put("path", srcPath); put("message", "无权读写目标路径") })
                }
            } catch (e: Throwable) {
                failed.put(jsonObj { put("path", raw); put("message", e.message ?: "操作失败") })
            }
        }
        return jsonObj {
            put("completed", completed)
            put("failed", failed)
        }
    }

    fun searchFiles(rootRaw: String?, query: String, limit: Int, maxDepth: Int): JSONObject {
        val root = resolvePath(rootRaw)
        val matches = JSONArray()
        var scanned = 0
        var truncated = false
        val needle = query.lowercase()
        val maxScan = 15_000

        fun walk(dir: File, depth: Int) {
            if (truncated || depth > maxDepth) return
            val children = dir.listFiles() ?: return
            for (child in children) {
                scanned += 1
                if (scanned > maxScan || matches.length() >= limit) {
                    truncated = true
                    return
                }
                if (child.name.lowercase().contains(needle)) {
                    matches.put(jsonObj {
                        put("path", child.absolutePath)
                        put("name", child.name)
                        put("kind", if (child.isDirectory) "dir" else "file")
                        put("size", if (child.isDirectory) 0L else child.length())
                        put("modified", child.lastModified() / 1000L)
                        put("source", "name")
                        putNullable("snippet", null)
                        putNullable("lineNumber", null)
                    })
                }
                if (child.isDirectory && depth < maxDepth) {
                    walk(child, depth + 1)
                }
            }
        }

        val rootDir = File(root)
        if (rootDir.exists() && rootDir.canRead()) {
            walk(rootDir, 1)
        } else if (privilege.hasRoot()) {
            val qRoot = PersistentRootShell.shellQuote(root)
            val qPat = PersistentRootShell.shellQuote("*$query*")
            val res = privilege.exec(
                "find $qRoot -maxdepth $maxDepth -iname $qPat 2>/dev/null | head -n $limit",
                timeoutMs = 12_000,
                minTier = PrivilegeTier.ROOT
            )
            for (line in res.stdout.lineSequence()) {
                val p = line.trim()
                if (p.isEmpty() || p == root) continue
                scanned += 1
                matches.put(jsonObj {
                    put("path", p)
                    put("name", p.substringAfterLast('/'))
                    put("kind", "file")
                    put("size", 0)
                    put("modified", 0)
                    put("source", "name")
                    putNullable("snippet", null)
                    putNullable("lineNumber", null)
                })
            }
        }

        return jsonObj {
            put("root", root)
            put("query", query)
            put("matches", matches)
            put("scannedFiles", scanned)
            put("truncated", truncated)
        }
    }

    fun buildDownloadOrPreviewResponse(req: HttpRequest, inline: Boolean): HttpResponse {
        val target = resolvePath(req.query("path"))
        val file = File(target)
        val name = file.name.ifEmpty { "download" }
        val mime = guessMime(name)
        val encodedName = URLEncoder.encode(name, "UTF-8").replace("+", "%20")
        val disposition = "${if (inline) "inline" else "attachment"}; filename*=UTF-8''$encodedName"

        if (file.exists() && file.isFile && file.canRead()) {
            val size = file.length()
            val rangeHeader = if (inline) req.header("range") else null
            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && size > 0) {
                val parts = rangeHeader.removePrefix("bytes=").split('-')
                val start = parts.getOrNull(0)?.takeIf { it.isNotEmpty() }?.toLongOrNull() ?: 0L
                val end = parts.getOrNull(1)?.takeIf { it.isNotEmpty() }?.toLongOrNull()
                    ?.coerceAtMost(size - 1) ?: (size - 1)
                if (start < 0 || end >= size || start > end) {
                    return HttpResponse.Bytes(
                        416,
                        "text/plain",
                        ByteArray(0),
                        mapOf("Content-Range" to "bytes */$size")
                    )
                }
                val len = end - start + 1
                val raf = RandomAccessFile(file, "r")
                raf.seek(start)
                val bounded = object : InputStream() {
                    var rem = len
                    override fun read(): Int {
                        if (rem <= 0) return -1
                        val b = raf.read()
                        if (b >= 0) rem--
                        return b
                    }
                    override fun read(b: ByteArray, off: Int, l: Int): Int {
                        if (rem <= 0) return -1
                        val n = raf.read(b, off, minOf(l.toLong(), rem).toInt())
                        if (n > 0) rem -= n
                        return n
                    }
                    override fun close() {
                        runCatching { raf.close() }
                    }
                }
                return HttpResponse.Stream(
                    status = 206,
                    contentType = mime,
                    stream = bounded,
                    contentLength = len,
                    extraHeaders = mapOf(
                        "Accept-Ranges" to "bytes",
                        "Content-Range" to "bytes $start-$end/$size",
                        "Content-Disposition" to disposition,
                        "X-Content-Type-Options" to "nosniff",
                    ),
                )
            }
            return HttpResponse.Stream(
                status = 200,
                contentType = if (inline) mime else "application/octet-stream",
                stream = FileInputStream(file),
                contentLength = size,
                extraHeaders = mapOf(
                    "Accept-Ranges" to "bytes",
                    "Content-Disposition" to disposition,
                    "X-Content-Type-Options" to "nosniff",
                ),
            )
        }

        if (!privilege.hasRoot()) throw HttpApiException(404, "文件不存在或无权读取：$target")
        val q = PersistentRootShell.shellQuote(target)
        val sizeStr = privilege.exec("stat -c %s $q 2>/dev/null", timeoutMs = 5_000, minTier = PrivilegeTier.ROOT)
            .stdout.trim()
        val size = sizeStr.toLongOrNull() ?: throw HttpApiException(404, "文件不存在：$target")
        val (proc, stream) = privilege.root.openReadStream("cat $q")
        return HttpResponse.Stream(
            status = 200,
            contentType = if (inline) mime else "application/octet-stream",
            stream = stream,
            contentLength = size,
            extraHeaders = mapOf(
                "Content-Disposition" to disposition,
                "X-Content-Type-Options" to "nosniff",
            ),
            onClose = { runCatching { ProcessCompat.destroyForcibly(proc) } },
        )
    }

    fun receiveUpload(req: HttpRequest, overwrite: Boolean): JSONObject {
        val targetPath = req.query("targetPath").orEmpty()
        val relativePath = req.query("relativePath").orEmpty()
        if (targetPath.isBlank()) throw HttpApiException(400, "缺少 targetPath 参数")
        val baseDir = resolvePath(targetPath)
        val cleanRel = relativePath.trimStart('/').replace('\\', '/')
        if (cleanRel.isBlank() || cleanRel.split('/').any { it == ".." }) {
            throw HttpApiException(400, "非法的 relativePath 参数")
        }
        val destPath = joinPath(baseDir, cleanRel)
        val destFile = File(destPath)
        val parent = destFile.parentFile

        if (parent != null && (parent.exists() || parent.mkdirs()) && parent.canWrite()) {
            val finalFile = if (destFile.exists() && !overwrite) {
                uniqueFile(parent, destFile.name)
            } else destFile
            FileOutputStream(finalFile).use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = req.bodyStream.read(buf)
                    if (n <= 0) break
                    out.write(buf, 0, n)
                }
            }
            return jsonObj {
                put("message", "文件已上传")
                put("file", jsonObj {
                    put("name", finalFile.name)
                    put("path", finalFile.absolutePath)
                    put("kind", "file")
                    put("size", finalFile.length())
                    put("modified", finalFile.lastModified() / 1000L)
                })
            }
        }

        if (!privilege.hasRoot()) throw HttpApiException(403, "无权写入目标目录：$baseDir")
        val parentPath = destFile.parent ?: baseDir
        privilege.exec("mkdir -p ${PersistentRootShell.shellQuote(parentPath)}", minTier = PrivilegeTier.ROOT)
        val written = privilege.root.writeStreamToPath(destPath, req.bodyStream)
        return jsonObj {
            put("message", "文件已通过 Root 上传")
            put("file", jsonObj {
                put("name", destFile.name)
                put("path", destPath)
                put("kind", "file")
                put("size", written)
                put("modified", System.currentTimeMillis() / 1000L)
            })
        }
    }

    fun buildTransferManifest(paths: List<String>): JSONObject {
        val roots = JSONArray()
        var totalFiles = 0
        var totalBytes = 0L
        for (raw in paths) {
            val resolved = resolvePath(raw)
            val rootFile = File(resolved)
            if (!rootFile.exists()) throw HttpApiException(404, "源路径不存在：$resolved")
            val dirs = JSONArray()
            val files = JSONArray()
            if (rootFile.isFile) {
                totalFiles += 1
                totalBytes += rootFile.length()
                files.put(jsonObj {
                    put("sourcePath", rootFile.absolutePath)
                    put("relativePath", "")
                    put("size", rootFile.length())
                    put("modified", rootFile.lastModified() / 1000L)
                })
            } else {
                rootFile.walkTopDown().forEach { item ->
                    if (item == rootFile) return@forEach
                    val rel = item.relativeTo(rootFile).path.replace('\\', '/')
                    if (item.isDirectory) {
                        dirs.put(rel)
                    } else if (item.isFile) {
                        totalFiles += 1
                        totalBytes += item.length()
                        files.put(jsonObj {
                            put("sourcePath", item.absolutePath)
                            put("relativePath", rel)
                            put("size", item.length())
                            put("modified", item.lastModified() / 1000L)
                        })
                    }
                }
            }
            roots.put(jsonObj {
                put("sourcePath", rootFile.absolutePath)
                put("name", rootFile.name)
                put("kind", if (rootFile.isDirectory) "dir" else "file")
                put("dirs", dirs)
                put("files", files)
            })
        }
        return jsonObj {
            put("roots", roots)
            put("totalFiles", totalFiles)
            put("totalBytes", totalBytes)
        }
    }

    fun ensureTransferDirectories(targetPath: String, dirs: List<String>): String {
        val base = resolvePath(targetPath)
        for (rel in dirs) {
            val clean = rel.trimStart('/').replace('\\', '/')
            if (clean.isBlank() || clean.split('/').any { it == ".." }) continue
            val dir = File(joinPath(base, clean))
            if (!dir.exists() && !dir.mkdirs() && privilege.hasRoot()) {
                privilege.exec("mkdir -p ${PersistentRootShell.shellQuote(dir.absolutePath)}", minTier = PrivilegeTier.ROOT)
            }
        }
        return "目录已就绪"
    }

    companion object {
        private const val MAX_TEXT_EDIT_BYTES = 2 * 1024 * 1024

        private fun validateEntryName(name: String) {
            if (name.isBlank() || name == "." || name == ".." || name.contains('/') || name.contains('\\')) {
                throw HttpApiException(400, "名称不合法：$name")
            }
        }

        private fun joinPath(parent: String, child: String): String =
            if (parent == "/") "/$child" else "${parent.trimEnd('/')}/$child"

        private fun File.canonicalPathOrNormalized(): String =
            runCatching { canonicalPath }.getOrDefault(absolutePath)

        private fun uniqueFile(dir: File, name: String): File {
            val dot = name.lastIndexOf('.')
            val base = if (dot > 0) name.substring(0, dot) else name
            val ext = if (dot > 0) name.substring(dot) else ""
            var i = 1
            while (true) {
                val cand = File(dir, "$base ($i)$ext")
                if (!cand.exists()) return cand
                i += 1
            }
        }

        private fun guessMime(name: String): String {
            val ext = name.substringAfterLast('.', "").lowercase()
            return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
                ?: when (ext) {
                    "txt", "md", "log", "sh", "conf", "prop", "yaml", "yml", "toml", "json", "xml", "kt", "ts", "js" ->
                        "text/plain; charset=utf-8"
                    else -> "application/octet-stream"
                }
        }
    }
}
