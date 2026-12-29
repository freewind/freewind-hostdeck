package com.freewind.hostdeck.privilege

import android.os.Build
import java.util.concurrent.TimeUnit

/**
 * Android 7.0（API 24/25）缺少 `Process.waitFor(long, TimeUnit)` 与 `Process.destroyForcibly()`（API 26+）。
 * 统一由此处适配，避免在旧系统上触发 `NoSuchMethodError`。
 */
object ProcessCompat {
    fun waitFor(proc: Process, timeoutMs: Long): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return proc.waitFor(timeoutMs, TimeUnit.MILLISECONDS)
        }
        val deadline = System.currentTimeMillis() + timeoutMs
        while (true) {
            try {
                proc.exitValue()
                return true
            } catch (_: IllegalThreadStateException) {
                if (System.currentTimeMillis() >= deadline) return false
                try {
                    Thread.sleep(20L)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    return false
                }
            }
        }
    }

    fun destroyForcibly(proc: Process) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            proc.destroyForcibly()
        } else {
            proc.destroy()
        }
    }
}
