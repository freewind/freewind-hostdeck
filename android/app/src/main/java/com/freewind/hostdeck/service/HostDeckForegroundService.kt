package com.freewind.hostdeck.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.freewind.hostdeck.HostDeckApp
import com.freewind.hostdeck.collectors.AndroidConsoleCollector
import com.freewind.hostdeck.collectors.SystemCollector
import com.freewind.hostdeck.http.HostDeckRouter
import com.freewind.hostdeck.http.MiniHttpServer
import com.freewind.hostdeck.ui.MainActivity

/**
 * 前台常驻服务：承载 HostDeck HTTP 端点与可选 Partial WakeLock，降低后台被系统回收概率。
 */
class HostDeckForegroundService : Service() {
    private var server: MiniHttpServer? = null
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        // 用户从最近任务划掉界面时，1 秒后自动重新拉起前台常驻服务。
        if (!manualStopRequested) {
            runCatching {
                val restartIntent = Intent(applicationContext, HostDeckForegroundService::class.java)
                val pi = PendingIntent.getForegroundService(
                    applicationContext,
                    1002,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
                )
                val am = getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
                am.setExactAndAllowWhileIdle(
                    android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    android.os.SystemClock.elapsedRealtime() + 1_000L,
                    pi
                )
            }
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            manualStopRequested = true
            stopSelf()
            return START_NOT_STICKY
        }
        manualStopRequested = false
        val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        } else {
            0
        }
        try {
            ServiceCompat.startForeground(
                this,
                NOTIF_ID,
                buildNotification("正在启动 HostDeck Agent..."),
                fgsType
            )
        } catch (e: Exception) {
            // 防止系统拒绝启动前台服务（如后台限制或配额异常）时进程反复崩溃弹窗。
            isServiceRunning = false
            lastError = "无法启动前台服务：${e.message ?: e.javaClass.simpleName}"
            Log.e(TAG, lastError ?: "无法启动前台服务", e)
            stopSelf()
            return START_NOT_STICKY
        }
        ensureServerRunning()
        runCatching {
            val app = HostDeckApp.instance
            AndroidConsoleCollector.ensureAdbWifiIfConfigured(applicationContext, app.config)
        }
        return START_STICKY
    }

    private fun ensureServerRunning() {
        val app = HostDeckApp.instance
        val desiredPort = app.config.port
        val existing = server
        if (existing != null && existing.isRunning() && existing.port == desiredPort) {
            updateNotification()
            return
        }
        runCatching { existing?.stop() }
        server = null

        val router = HostDeckRouter(applicationContext, app.config, app.privilege)
        val nextServer = MiniHttpServer(desiredPort) { req -> router.handle(req) }
        try {
            nextServer.start()
            server = nextServer
            isServiceRunning = true
            lastError = null
            manageWakeLock(app.config.keepWakeLock)
            updateNotification()
        } catch (e: Throwable) {
            isServiceRunning = false
            lastError = e.message ?: "无法监听端口 $desiredPort"
            updateNotification()
        }
    }

    private fun manageWakeLock(enabled: Boolean) {
        if (enabled) {
            if (wakeLock?.isHeld != true) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HostDeckAgent::ServerLock").apply {
                    setReferenceCounted(false)
                    acquire()
                }
            }
        } else {
            runCatching { wakeLock?.takeIf { it.isHeld }?.release() }
            wakeLock = null
        }
    }

    private fun updateNotification() {
        val app = HostDeckApp.instance
        val ip = SystemCollector(applicationContext, app.config, app.privilege).collectPrimaryLanIp() ?: "127.0.0.1"
        val tier = app.privilege.activeTier().label
        val text = if (lastError != null) {
            "启动失败：$lastError"
        } else {
            "http://$ip:${app.config.port} · $tier"
        }
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification(text))
    }

    private fun buildNotification(text: String): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(CHANNEL_ID, "HostDeck Agent 常驻服务", NotificationManager.IMPORTANCE_LOW)
            nm.createNotificationChannel(ch)
        }

        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("HostDeck Agent 运行中")
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .build()
    }

    override fun onDestroy() {
        runCatching { server?.stop() }
        server = null
        isServiceRunning = false
        manageWakeLock(false)
        super.onDestroy()
    }

    companion object {
        private const val TAG = "HostDeckAgent"
        const val ACTION_STOP = "com.freewind.hostdeck.action.STOP"
        private const val CHANNEL_ID = "hostdeck_service"
        private const val NOTIF_ID = 1001

        @Volatile
        var isServiceRunning: Boolean = false
            private set

        @Volatile
        var lastError: String? = null
            private set

        @Volatile
        private var manualStopRequested: Boolean = false

        fun start(context: Context) {
            val intent = Intent(context, HostDeckForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, HostDeckForegroundService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }
}
