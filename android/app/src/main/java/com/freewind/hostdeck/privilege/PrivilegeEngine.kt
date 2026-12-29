package com.freewind.hostdeck.privilege

import android.content.Context
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 三级自适应权限引擎：ROOT (UID 0) -> SHIZUKU (UID 2000) -> STANDARD (App)。
 */
class PrivilegeEngine(private val context: Context) {
    val root = PersistentRootShell()
    val shizuku = ShizukuBridge(context)
    private val localPool = Executors.newCachedThreadPool()

    fun init() {
        shizuku.init()
        localPool.execute {
            root.probe()
        }
    }

    fun refresh(): PrivilegeSnapshot {
        root.probe()
        shizuku.tryBindIfAuthorized()
        return snapshot()
    }

    fun activeTier(): PrivilegeTier = when {
        root.available -> PrivilegeTier.ROOT
        shizuku.isConnected() || shizuku.hasPermission() -> PrivilegeTier.SHIZUKU
        else -> PrivilegeTier.STANDARD
    }

    fun hasElevatedShell(): Boolean = activeTier().rank >= PrivilegeTier.SHIZUKU.rank

    fun hasRoot(): Boolean = root.available

    fun snapshot(): PrivilegeSnapshot = PrivilegeSnapshot(
        activeTier = activeTier(),
        rootAvailable = root.available,
        rootDetail = root.rootDetail,
        selinux = root.selinux,
        magiskVersion = root.magiskVersion,
        bootScriptInstalled = root.isBootScriptInstalled(),
        shizukuInstalled = shizuku.isInstalled(),
        shizukuBinderAlive = shizuku.isBinderAlive(),
        shizukuPermissionGranted = shizuku.hasPermission(),
        shizukuConnected = shizuku.isConnected(),
        shizukuUid = shizuku.cachedUid,
    )

    /**
     * 按当前最高可用权限执行命令（ROOT > SHIZUKU > STANDARD）。
     * 若 minTier 指定了最低权限门槛且当前未达到，则明确拒绝，不静默降级误导结果。
     */
    fun exec(
        command: String,
        timeoutMs: Long = 15_000,
        maxBytes: Int = 512 * 1024,
        minTier: PrivilegeTier = PrivilegeTier.STANDARD,
    ): ExecResult {
        val current = activeTier()
        if (current.rank < minTier.rank) {
            return ExecResult(
                exitCode = 126,
                stdout = "",
                stderr = "当前权限为 ${current.label}，此操作需要至少 ${minTier.label}",
                durationMs = 0,
                truncated = false,
                tierUsed = current,
            )
        }
        return when (current) {
            PrivilegeTier.ROOT -> root.exec(command, timeoutMs, maxBytes)
            PrivilegeTier.SHIZUKU -> shizuku.exec(command, timeoutMs, maxBytes)
            PrivilegeTier.STANDARD -> execLocal(command, timeoutMs, maxBytes)
        }
    }

    /** 截屏专用二进制执行（Root 直接 stdout 管道，Shizuku 经临时文件绕过 Binder 1MB 上限）。 */
    fun captureScreenshotPng(): ByteArray {
        return when (activeTier()) {
            PrivilegeTier.ROOT -> root.execBytes("screencap -p", timeoutMs = 15_000)
            PrivilegeTier.SHIZUKU -> shizuku.execToTempFile(
                { outPath -> "screencap -p ${PersistentRootShell.shellQuote(outPath)}" },
                timeoutMs = 15_000
            )
            PrivilegeTier.STANDARD -> throw IllegalStateException("截屏需要 Root 或 Shizuku 权限")
        }
    }

    fun execLocal(
        command: String,
        timeoutMs: Long = 15_000,
        maxBytes: Int = 256 * 1024,
    ): ExecResult {
        val started = System.currentTimeMillis()
        return try {
            val proc = ProcessBuilder("/system/bin/sh", "-c", command).start()
            val outFuture = localPool.submit<Pair<String, Boolean>> {
                PersistentRootShell.readStreamBoundedText(proc.inputStream, maxBytes)
            }
            val errFuture = localPool.submit<Pair<String, Boolean>> {
                PersistentRootShell.readStreamBoundedText(proc.errorStream, maxBytes / 2)
            }
            val done = ProcessCompat.waitFor(proc, timeoutMs)
            if (!done) {
                ProcessCompat.destroyForcibly(proc)
                return ExecResult(
                    exitCode = -1,
                    stdout = "",
                    stderr = "命令执行超时（${timeoutMs} ms）",
                    durationMs = System.currentTimeMillis() - started,
                    truncated = false,
                    tierUsed = PrivilegeTier.STANDARD,
                )
            }
            val (outText, outTrunc) = runCatching { outFuture.get(2, TimeUnit.SECONDS) }
                .getOrDefault("" to false)
            val (errText, errTrunc) = runCatching { errFuture.get(2, TimeUnit.SECONDS) }
                .getOrDefault("" to false)
            ExecResult(
                exitCode = proc.exitValue(),
                stdout = outText,
                stderr = errText,
                durationMs = System.currentTimeMillis() - started,
                truncated = outTrunc || errTrunc,
                tierUsed = PrivilegeTier.STANDARD,
            )
        } catch (e: Throwable) {
            ExecResult(
                exitCode = -1,
                stdout = "",
                stderr = e.message ?: e.javaClass.simpleName,
                durationMs = System.currentTimeMillis() - started,
                truncated = false,
                tierUsed = PrivilegeTier.STANDARD,
            )
        }
    }

    fun shutdown() {
        root.shutdown()
        shizuku.shutdown()
    }
}
