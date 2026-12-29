package com.freewind.hostdeck.privilege

import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 持久化 Root Shell 通道：避免高频采样每次 fork su，超时自动销毁重建防卡死。
 */
class PersistentRootShell {
    private val lock = Any()
    private val readerPool = Executors.newCachedThreadPool()

    private var process: Process? = null
    private var stdin: BufferedWriter? = null
    private var stdout: BufferedReader? = null
    private var stderr: BufferedReader? = null

    @Volatile
    var available: Boolean = false
        private set

    @Volatile
    var rootDetail: String? = null
        private set

    @Volatile
    var magiskVersion: String? = null
        private set

    @Volatile
    var selinux: String? = null
        private set

    fun probe(): Boolean {
        return try {
            val res = execOneShot(
                "id; echo '===MAGISK==='; magisk -v 2>/dev/null || true; echo '===SELINUX==='; getenforce 2>/dev/null || true",
                timeoutMs = 5_000,
                maxBytes = 16 * 1024
            )
            val ok = res.exitCode == 0 && res.stdout.contains("uid=0")
            available = ok
            if (ok) {
                val idLine = res.stdout.lineSequence().firstOrNull()?.trim()
                val magiskPart = res.stdout.substringAfter("===MAGISK===", "")
                    .substringBefore("===SELINUX===").trim()
                val sePart = res.stdout.substringAfter("===SELINUX===", "").trim()
                rootDetail = idLine
                magiskVersion = magiskPart.ifBlank { null }
                selinux = sePart.ifBlank { null }
            } else {
                rootDetail = null
                magiskVersion = null
            }
            ok
        } catch (_: Throwable) {
            available = false
            rootDetail = null
            magiskVersion = null
            false
        }
    }

    private fun ensureProcessLocked() {
        val existing = process
        if (existing != null && existing.isAlive) return
        destroyLocked()
        val p = ProcessBuilder("su")
            .redirectErrorStream(false)
            .start()
        process = p
        stdin = BufferedWriter(OutputStreamWriter(p.outputStream, Charsets.UTF_8))
        stdout = BufferedReader(InputStreamReader(p.inputStream, Charsets.UTF_8))
        stderr = BufferedReader(InputStreamReader(p.errorStream, Charsets.UTF_8))
    }

    private fun destroyLocked() {
        runCatching { stdin?.close() }
        runCatching { stdout?.close() }
        runCatching { stderr?.close() }
        runCatching { process?.let { ProcessCompat.destroyForcibly(it) } }
        process = null
        stdin = null
        stdout = null
        stderr = null
    }

    fun exec(
        command: String,
        timeoutMs: Long = 15_000,
        maxBytes: Int = 512 * 1024,
    ): ExecResult = synchronized(lock) {
        val started = System.currentTimeMillis()
        try {
            ensureProcessLocked()
            val writer = stdin ?: throw IllegalStateException("root stdin unavailable")
            val outReader = stdout ?: throw IllegalStateException("root stdout unavailable")
            val errReader = stderr ?: throw IllegalStateException("root stderr unavailable")

            val token = UUID.randomUUID().toString().replace("-", "")
            val outMarker = "__HD_OUT_${token}__"
            val errMarker = "__HD_ERR_${token}__"

            val script = buildString {
                append(command)
                append('\n')
                append("__hd_rc=$?\n")
                append("printf '\\n").append(outMarker).append("%d\\n' \"\$__hd_rc\"\n")
                append("printf '\\n").append(errMarker).append("\\n' >&2\n")
            }
            writer.write(script)
            writer.flush()

            val outFuture = readerPool.submit<Triple<String, Int, Boolean>> {
                readUntilMarker(outReader, outMarker, maxBytes, parseExitCode = true)
            }
            val errFuture = readerPool.submit<Triple<String, Int, Boolean>> {
                readUntilMarker(errReader, errMarker, maxBytes / 2, parseExitCode = false)
            }

            val (outText, exitCode, outTrunc) = outFuture.get(timeoutMs, TimeUnit.MILLISECONDS)
            val (errText, _, errTrunc) = errFuture.get(timeoutMs.coerceAtMost(5_000), TimeUnit.MILLISECONDS)

            ExecResult(
                exitCode = exitCode,
                stdout = outText,
                stderr = errText,
                durationMs = System.currentTimeMillis() - started,
                truncated = outTrunc || errTrunc,
                tierUsed = PrivilegeTier.ROOT,
            )
        } catch (e: Throwable) {
            destroyLocked()
            ExecResult(
                exitCode = -1,
                stdout = "",
                stderr = "Root 命令执行失败：${e.message ?: e.javaClass.simpleName}",
                durationMs = System.currentTimeMillis() - started,
                truncated = false,
                tierUsed = PrivilegeTier.ROOT,
            )
        }
    }

    fun execOneShot(
        command: String,
        timeoutMs: Long = 15_000,
        maxBytes: Int = 512 * 1024,
    ): ExecResult {
        val started = System.currentTimeMillis()
        val proc = ProcessBuilder("su", "-c", command).start()
        val outFuture = readerPool.submit<Pair<String, Boolean>> {
            readStreamBoundedText(proc.inputStream, maxBytes)
        }
        val errFuture = readerPool.submit<Pair<String, Boolean>> {
            readStreamBoundedText(proc.errorStream, maxBytes / 2)
        }
        val finished = ProcessCompat.waitFor(proc, timeoutMs)
        if (!finished) {
            ProcessCompat.destroyForcibly(proc)
            return ExecResult(
                exitCode = -1,
                stdout = "",
                stderr = "Root 命令超时（${timeoutMs} ms）",
                durationMs = System.currentTimeMillis() - started,
                truncated = false,
                tierUsed = PrivilegeTier.ROOT,
            )
        }
        val (outText, outTrunc) = runCatching { outFuture.get(2, TimeUnit.SECONDS) }
            .getOrDefault("" to false)
        val (errText, errTrunc) = runCatching { errFuture.get(2, TimeUnit.SECONDS) }
            .getOrDefault("" to false)
        return ExecResult(
            exitCode = proc.exitValue(),
            stdout = outText,
            stderr = errText,
            durationMs = System.currentTimeMillis() - started,
            truncated = outTrunc || errTrunc,
            tierUsed = PrivilegeTier.ROOT,
        )
    }

    fun execBytes(
        command: String,
        timeoutMs: Long = 20_000,
        maxBytes: Int = 24 * 1024 * 1024,
    ): ByteArray {
        val proc = ProcessBuilder("su", "-c", command).start()
        val dataFuture = readerPool.submit<ByteArray> {
            readStreamBoundedBytes(proc.inputStream, maxBytes)
        }
        val errFuture = readerPool.submit<String> {
            readStreamBoundedText(proc.errorStream, 64 * 1024).first
        }
        val finished = ProcessCompat.waitFor(proc, timeoutMs)
        if (!finished) {
            ProcessCompat.destroyForcibly(proc)
            throw IllegalStateException("Root 二进制命令超时")
        }
        val bytes = dataFuture.get(5, TimeUnit.SECONDS)
        val err = runCatching { errFuture.get(2, TimeUnit.SECONDS) }.getOrDefault("")
        if (proc.exitValue() != 0 && bytes.isEmpty()) {
            throw IllegalStateException(err.ifBlank { "命令退出码 ${proc.exitValue()}" })
        }
        return bytes
    }

    /** 流式运行只读二进制命令，调用方负责关闭 stream 与销毁进程。 */
    fun openReadStream(command: String): Pair<Process, InputStream> {
        val proc = ProcessBuilder("su", "-c", command).start()
        return proc to proc.inputStream
    }

    /** 流式写入目标路径（用于 Root 权限受限目录上传）。 */
    fun writeStreamToPath(targetPath: String, input: InputStream): Long {
        val quoted = shellQuote(targetPath)
        val proc = ProcessBuilder("su", "-c", "cat > $quoted").start()
        var total = 0L
        proc.outputStream.use { out ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                out.write(buf, 0, n)
                total += n
            }
            out.flush()
        }
        val finished = ProcessCompat.waitFor(proc, 120_000L)
        if (!finished || proc.exitValue() != 0) {
            val err = runCatching { proc.errorStream.bufferedReader().readText() }.getOrDefault("")
            ProcessCompat.destroyForcibly(proc)
            throw IllegalStateException("Root 写入失败：${err.ifBlank { "exit=${proc.exitValue()}" }}")
        }
        return total
    }

    fun isBootScriptInstalled(): Boolean {
        if (!available) return false
        val res = exec("test -x $BOOT_SCRIPT_PATH && echo YES || echo NO", timeoutMs = 4_000)
        return res.ok && res.stdout.trim() == "YES"
    }

    fun installBootScript(packageName: String): ExecResult {
        val script = buildString {
            appendLine("#!/system/bin/sh")
            appendLine("# HostDeck Android Agent 开机守护与后台保活脚本（Magisk / KernelSU service.d）")
            appendLine("while [ \"$(getprop sys.boot_completed)\" != \"1\" ]; do")
            appendLine("  sleep 2")
            appendLine("done")
            appendLine("sleep 5")
            appendLine("PKG=\"$packageName\"")
            appendLine("SVC=\"\$PKG/com.freewind.hostdeck.service.HostDeckForegroundService\"")
            appendLine("# 永久开启无线调试（固定 5555）并关闭 Android 12+ 幽灵进程查杀")
            appendLine("settings put global adb_enabled 1 >/dev/null 2>&1")
            appendLine("settings put global adb_wifi_enabled 1 >/dev/null 2>&1")
            appendLine("setprop persist.adb.tcp.port 5555 >/dev/null 2>&1")
            appendLine("if [ \"$(getprop service.adb.tcp.port)\" != \"5555\" ]; then")
            appendLine("  setprop service.adb.tcp.port 5555 >/dev/null 2>&1")
            appendLine("  stop adbd >/dev/null 2>&1; start adbd >/dev/null 2>&1")
            appendLine("fi")
            appendLine("settings put global settings_enable_monitor_phantom_procs false >/dev/null 2>&1")
            appendLine("device_config put activity_manager max_phantom_processes 2147483647 >/dev/null 2>&1")
            appendLine("# 后台保活白名单")
            appendLine("dumpsys deviceidle whitelist +\"\$PKG\" >/dev/null 2>&1")
            appendLine("cmd activity set-standby-bucket \"\$PKG\" active >/dev/null 2>&1")
            appendLine("appops set \"\$PKG\" MANAGE_EXTERNAL_STORAGE allow >/dev/null 2>&1")
            appendLine("appops set \"\$PKG\" RUN_IN_BACKGROUND allow >/dev/null 2>&1")
            appendLine("appops set \"\$PKG\" RUN_ANY_IN_BACKGROUND allow >/dev/null 2>&1")
            appendLine("appops set \"\$PKG\" WRITE_SETTINGS allow >/dev/null 2>&1")
            appendLine("pm grant \"\$PKG\" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1")
            appendLine("am start-foreground-service -n \"\$SVC\" >/dev/null 2>&1")
            appendLine("# 轻量守护循环：每 30 秒检查一次，若进程被杀或服务丢失则自动拉起")
            appendLine("if [ -f /data/local/tmp/hostdeck-watchdog.pid ]; then")
            appendLine("  OLD_PID=$(cat /data/local/tmp/hostdeck-watchdog.pid 2>/dev/null)")
            appendLine("  [ -n \"\$OLD_PID\" ] && kill \"\$OLD_PID\" >/dev/null 2>&1")
            appendLine("fi")
            appendLine("(")
            appendLine("  echo \$\$ > /data/local/tmp/hostdeck-watchdog.pid")
            appendLine("  while true; do")
            appendLine("    sleep 30")
            appendLine("    if ! pidof \"\$PKG\" >/dev/null 2>&1; then")
            appendLine("      am start-foreground-service -n \"\$SVC\" >/dev/null 2>&1")
            appendLine("    elif ! dumpsys activity services \"\$SVC\" 2>/dev/null | grep -q 'isForeground=true'; then")
            appendLine("      am start-foreground-service -n \"\$SVC\" >/dev/null 2>&1")
            appendLine("    fi")
            appendLine("  done")
            appendLine(") >/dev/null 2>&1 &")
        }
        val started = System.currentTimeMillis()
        return try {
            val mk = exec("mkdir -p /data/adb/service.d", timeoutMs = 5_000)
            if (!mk.ok) return mk
            writeStreamToPath(BOOT_SCRIPT_PATH, script.toByteArray(Charsets.UTF_8).inputStream())
            exec("chmod 0755 ${shellQuote(BOOT_SCRIPT_PATH)}", timeoutMs = 5_000)
        } catch (e: Throwable) {
            ExecResult(
                exitCode = -1,
                stdout = "",
                stderr = e.message ?: "写入开机脚本失败",
                durationMs = System.currentTimeMillis() - started,
                truncated = false,
                tierUsed = PrivilegeTier.ROOT,
            )
        }
    }

    fun shutdown() = synchronized(lock) {
        destroyLocked()
    }

    companion object {
        const val BOOT_SCRIPT_PATH = "/data/adb/service.d/hostdeck-android.sh"

        fun shellQuote(value: String): String =
            "'${value.replace("'", "'\\''")}'"

        private fun readUntilMarker(
            reader: BufferedReader,
            marker: String,
            maxBytes: Int,
            parseExitCode: Boolean,
        ): Triple<String, Int, Boolean> {
            val sb = StringBuilder()
            var truncated = false
            var exitCode = 0
            while (true) {
                val line = reader.readLine() ?: throw IllegalStateException("shell EOF")
                if (line.startsWith(marker)) {
                    if (parseExitCode) {
                        exitCode = line.removePrefix(marker).trim().toIntOrNull() ?: 0
                    }
                    break
                }
                if (sb.length + line.length + 1 <= maxBytes) {
                    if (sb.isNotEmpty()) sb.append('\n')
                    sb.append(line)
                } else {
                    truncated = true
                }
            }
            return Triple(sb.toString(), exitCode, truncated)
        }

        fun readStreamBoundedText(stream: InputStream, maxBytes: Int): Pair<String, Boolean> {
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            var truncated = false
            while (true) {
                val n = stream.read(buf)
                if (n <= 0) break
                val remain = maxBytes - out.size()
                if (remain > 0) {
                    out.write(buf, 0, minOf(n, remain))
                }
                if (n > remain) truncated = true
            }
            return out.toString(Charsets.UTF_8.name()) to truncated
        }

        fun readStreamBoundedBytes(stream: InputStream, maxBytes: Int): ByteArray {
            val out = ByteArrayOutputStream()
            val buf = ByteArray(32 * 1024)
            while (true) {
                val n = stream.read(buf)
                if (n <= 0) break
                val remain = maxBytes - out.size()
                if (remain <= 0) break
                out.write(buf, 0, minOf(n, remain))
            }
            return out.toByteArray()
        }
    }
}
