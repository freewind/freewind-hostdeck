package com.freewind.hostdeck.privilege

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.IBinder
import com.freewind.hostdeck.BuildConfig
import com.freewind.hostdeck.shizuku.IShizukuShellService
import org.json.JSONObject
import rikka.shizuku.Shizuku
import java.io.File
import java.util.UUID

/**
 * Shizuku 生命周期与 UserService 绑定桥接：免 Root 机授权后立即获得持久化 UID 2000 能力。
 */
class ShizukuBridge(private val context: Context) {
    @Volatile
    private var service: IShizukuShellService? = null

    @Volatile
    var cachedUid: Int? = null
        private set

    private val userServiceArgs = Shizuku.UserServiceArgs(
        ComponentName(context.packageName, ShizukuUserService::class.java.name)
    )
        .daemon(false)
        .processNameSuffix("shizuku_shell")
        .debuggable(BuildConfig.DEBUG)
        .version(BuildConfig.VERSION_CODE)

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            if (binder == null || !binder.pingBinder()) return
            val svc = IShizukuShellService.Stub.asInterface(binder)
            service = svc
            cachedUid = runCatching { svc.uid }.getOrNull()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            service = null
            cachedUid = null
        }
    }

    private val binderReceivedListener = Shizuku.OnBinderReceivedListener {
        tryBindIfAuthorized()
    }

    private val binderDeadListener = Shizuku.OnBinderDeadListener {
        service = null
        cachedUid = null
    }

    private val permissionResultListener = Shizuku.OnRequestPermissionResultListener { _, grantResult ->
        if (grantResult == PackageManager.PERMISSION_GRANTED) {
            tryBindIfAuthorized()
        }
    }

    fun init() {
        runCatching {
            Shizuku.addBinderReceivedListenerSticky(binderReceivedListener)
            Shizuku.addBinderDeadListener(binderDeadListener)
            Shizuku.addRequestPermissionResultListener(permissionResultListener)
            tryBindIfAuthorized()
        }
    }

    fun isInstalled(): Boolean = runCatching {
        context.packageManager.getPackageInfo("moe.shizuku.privileged.api", 0)
        true
    }.getOrDefault(false)

    fun isBinderAlive(): Boolean = runCatching { Shizuku.pingBinder() }.getOrDefault(false)

    fun hasPermission(): Boolean = runCatching {
        if (!isBinderAlive()) return false
        if (Shizuku.isPreV11()) return false
        Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED
    }.getOrDefault(false)

    fun isConnected(): Boolean = service?.asBinder()?.pingBinder() == true

    fun requestPermission(requestCode: Int = 1001) {
        if (isBinderAlive() && !hasPermission()) {
            runCatching { Shizuku.requestPermission(requestCode) }
        }
    }

    fun tryBindIfAuthorized() {
        if (!isBinderAlive() || !hasPermission()) return
        if (isConnected()) return
        runCatching {
            Shizuku.bindUserService(userServiceArgs, connection)
        }
    }

    fun exec(
        command: String,
        timeoutMs: Long = 15_000,
        maxBytes: Int = 512 * 1024,
    ): ExecResult {
        val started = System.currentTimeMillis()
        if (!isConnected()) {
            tryBindIfAuthorized()
        }
        val svc = service ?: return ExecResult(
            exitCode = -1,
            stdout = "",
            stderr = "Shizuku UserService 未连接",
            durationMs = System.currentTimeMillis() - started,
            truncated = false,
            tierUsed = PrivilegeTier.SHIZUKU,
        )
        return try {
            val raw = svc.exec(command, timeoutMs, maxBytes)
            val json = JSONObject(raw)
            ExecResult(
                exitCode = json.optInt("exitCode", -1),
                stdout = json.optString("stdout", ""),
                stderr = json.optString("stderr", ""),
                durationMs = json.optLong("durationMs", System.currentTimeMillis() - started),
                truncated = json.optBoolean("truncated", false),
                tierUsed = PrivilegeTier.SHIZUKU,
            )
        } catch (e: Throwable) {
            service = null
            ExecResult(
                exitCode = -1,
                stdout = "",
                stderr = "Shizuku IPC 异常：${e.message}",
                durationMs = System.currentTimeMillis() - started,
                truncated = false,
                tierUsed = PrivilegeTier.SHIZUKU,
            )
        }
    }

    /**
     * 通过共享缓存文件避免 Binder 1MB 事务上限（特别用于无损 PNG 截屏）。
     */
    fun execToTempFile(commandUsingOutPath: (String) -> String, timeoutMs: Long = 20_000): ByteArray {
        val tempFile = File(context.externalCacheDir ?: context.cacheDir, "hd_${UUID.randomUUID()}.bin")
        try {
            val cmd = commandUsingOutPath(tempFile.absolutePath) + " && chmod 0644 ${PersistentRootShell.shellQuote(tempFile.absolutePath)}"
            val res = exec(cmd, timeoutMs = timeoutMs, maxBytes = 64 * 1024)
            if (!res.ok || !tempFile.exists()) {
                throw IllegalStateException(res.stderr.ifBlank { "Shizuku 输出文件生成失败" })
            }
            return tempFile.readBytes()
        } finally {
            runCatching { tempFile.delete() }
        }
    }

    fun shutdown() {
        runCatching {
            Shizuku.removeBinderReceivedListener(binderReceivedListener)
            Shizuku.removeBinderDeadListener(binderDeadListener)
            Shizuku.removeRequestPermissionResultListener(permissionResultListener)
            if (isConnected()) {
                Shizuku.unbindUserService(userServiceArgs, connection, true)
            }
        }
        service = null
    }
}
