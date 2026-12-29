package com.freewind.hostdeck.privilege

import android.os.Process
import androidx.annotation.Keep
import com.freewind.hostdeck.shizuku.IShizukuShellService
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.system.exitProcess

/**
 * 运行在 Shizuku UserService 进程内（免 Root 时为 UID 2000 shell；Root Shizuku 时为 UID 0）。
 */
@Keep
class ShizukuUserService : IShizukuShellService.Stub() {
    private val pool = Executors.newCachedThreadPool()

    override fun exec(command: String, timeoutMs: Long, maxBytes: Int): String {
        val started = System.currentTimeMillis()
        val safeTimeout = timeoutMs.coerceIn(1_000L, 60_000L)
        val safeMax = maxBytes.coerceIn(4_096, 2 * 1024 * 1024)
        return try {
            val proc = ProcessBuilder("/system/bin/sh", "-c", command).start()
            val outFuture = pool.submit<Pair<String, Boolean>> {
                PersistentRootShell.readStreamBoundedText(proc.inputStream, safeMax)
            }
            val errFuture = pool.submit<Pair<String, Boolean>> {
                PersistentRootShell.readStreamBoundedText(proc.errorStream, safeMax / 2)
            }
            val done = ProcessCompat.waitFor(proc, safeTimeout)
            if (!done) {
                ProcessCompat.destroyForcibly(proc)
                JSONObject().apply {
                    put("exitCode", -1)
                    put("stdout", "")
                    put("stderr", "Shizuku 命令超时（${safeTimeout} ms）")
                    put("durationMs", System.currentTimeMillis() - started)
                    put("truncated", false)
                }.toString()
            } else {
                val (outText, outTrunc) = runCatching { outFuture.get(2, TimeUnit.SECONDS) }
                    .getOrDefault("" to false)
                val (errText, errTrunc) = runCatching { errFuture.get(2, TimeUnit.SECONDS) }
                    .getOrDefault("" to false)
                JSONObject().apply {
                    put("exitCode", proc.exitValue())
                    put("stdout", outText)
                    put("stderr", errText)
                    put("durationMs", System.currentTimeMillis() - started)
                    put("truncated", outTrunc || errTrunc)
                }.toString()
            }
        } catch (e: Throwable) {
            JSONObject().apply {
                put("exitCode", -1)
                put("stdout", "")
                put("stderr", e.message ?: e.javaClass.simpleName)
                put("durationMs", System.currentTimeMillis() - started)
                put("truncated", false)
            }.toString()
        }
    }

    override fun execBytes(command: String, timeoutMs: Long, maxBytes: Int): ByteArray {
        val safeTimeout = timeoutMs.coerceIn(1_000L, 60_000L)
        // Binder 单次事务安全上限约 800KB；大截屏/文件走临时文件路径更稳，这里做有界保护。
        val safeMax = maxBytes.coerceIn(4_096, 700 * 1024)
        val proc = ProcessBuilder("/system/bin/sh", "-c", command).start()
        val dataFuture = pool.submit<ByteArray> {
            PersistentRootShell.readStreamBoundedBytes(proc.inputStream, safeMax)
        }
        val done = ProcessCompat.waitFor(proc, safeTimeout)
        if (!done) {
            ProcessCompat.destroyForcibly(proc)
            return ByteArray(0)
        }
        return runCatching { dataFuture.get(3, TimeUnit.SECONDS) }.getOrDefault(ByteArray(0))
    }

    override fun getUid(): Int = Process.myUid()

    override fun destroy() {
        pool.shutdownNow()
        exitProcess(0)
    }
}
