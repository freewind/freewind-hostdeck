package com.freewind.hostdeck.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.ColorStateList
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.button.MaterialButton
import com.google.android.material.color.MaterialColors
import com.freewind.hostdeck.HostDeckApp
import com.freewind.hostdeck.R
import com.freewind.hostdeck.collectors.AndroidConsoleCollector
import com.freewind.hostdeck.collectors.StoreManager
import com.freewind.hostdeck.collectors.SystemCollector
import com.freewind.hostdeck.service.HostDeckForegroundService
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private val bg = Executors.newSingleThreadExecutor()

    private lateinit var tvEndpoint: TextView
    private lateinit var tvStatus: TextView
    private lateinit var tvPermissions: TextView
    private lateinit var btnToggleActions: TextView
    private lateinit var layoutActions: LinearLayout
    private lateinit var btnToggleService: MaterialButton
    private lateinit var btnRefresh: MaterialButton
    private lateinit var btnAllFiles: MaterialButton
    private lateinit var btnShizuku: MaterialButton
    private lateinit var btnBattery: MaterialButton
    private lateinit var btnMagiskBoot: MaterialButton
    private lateinit var btnToggleConfig: TextView
    private lateinit var layoutConfig: LinearLayout
    private lateinit var etDisplayName: EditText
    private lateinit var etPort: EditText
    private lateinit var etStoreSourceUrl: EditText

    private var actionsExpanded = false
    private var actionsUserToggled = false
    private var configExpanded = false
    private var lastActionsLabel = "权限与高级操作"
    private var lastConfigLabel = "主机配置"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val rootScroll = findViewById<ScrollView>(R.id.rootScrollView)
        ViewCompat.setOnApplyWindowInsetsListener(rootScroll) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        tvEndpoint = findViewById(R.id.tvEndpoint)
        tvStatus = findViewById(R.id.tvStatus)
        tvPermissions = findViewById(R.id.tvPermissions)
        btnToggleActions = findViewById(R.id.btnToggleActions)
        layoutActions = findViewById(R.id.layoutActions)
        btnToggleService = findViewById(R.id.btnToggleService)
        btnRefresh = findViewById(R.id.btnRefresh)
        btnAllFiles = findViewById(R.id.btnAllFiles)
        btnShizuku = findViewById(R.id.btnShizuku)
        btnBattery = findViewById(R.id.btnBattery)
        btnMagiskBoot = findViewById(R.id.btnMagiskBoot)
        btnToggleConfig = findViewById(R.id.btnToggleConfig)
        layoutConfig = findViewById(R.id.layoutConfig)
        etDisplayName = findViewById(R.id.etDisplayName)
        etPort = findViewById(R.id.etPort)
        etStoreSourceUrl = findViewById(R.id.etStoreSourceUrl)

        val app = HostDeckApp.instance
        etDisplayName.setText(app.config.displayName)
        etPort.setText(app.config.port.toString())
        etStoreSourceUrl.setText(app.config.storeSourceUrl)

        applySectionStates()
        // 初始把辅助按钮设为淡色，避免状态刷新前所有按钮都是深色。
        applyActionButtonStyle(btnRefresh, needsAction = false, label = "刷新权限状态")

        btnToggleActions.setOnClickListener {
            actionsUserToggled = true
            actionsExpanded = !actionsExpanded
            applySectionStates()
        }

        btnToggleConfig.setOnClickListener {
            configExpanded = !configExpanded
            applySectionStates()
        }

        // 打开页面即自动确保服务运行，并在启动后补一次刷新避免首帧误显“已停止”
        HostDeckForegroundService.start(this)
        tvStatus.postDelayed({ refreshStatus() }, 500)
        tvStatus.postDelayed({ refreshStatus() }, 1500)

        btnToggleService.setOnClickListener {
            if (HostDeckForegroundService.isServiceRunning) {
                HostDeckForegroundService.stop(this)
                toast("已停止服务")
            } else {
                HostDeckForegroundService.start(this)
                toast("正在启动服务")
            }
            tvStatus.postDelayed({ refreshStatus() }, 400)
        }

        btnRefresh.setOnClickListener {
            refreshStatus(reprobe = true)
        }

        btnAllFiles.setOnClickListener {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:$packageName")
                )
                runCatching { startActivity(intent) }.onFailure {
                    startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                }
            } else {
                toast("Android 10 及以下无需此单独开关")
            }
        }

        btnShizuku.setOnClickListener {
            val shizuku = app.privilege.shizuku
            when {
                !shizuku.isInstalled() -> {
                    val storeUrl = app.config.storeSourceUrl
                    if (storeUrl.isBlank()) {
                        toast("未安装 Shizuku，请先在「主机配置」填写应用商店源站地址")
                        return@setOnClickListener
                    }
                    toast("正在从应用商店下载安装 Shizuku...")
                    bg.execute {
                        val result = runCatching {
                            StoreManager(applicationContext, app.config, app.privilege)
                                .installLatestByAppId(StoreManager.SHIZUKU_APP_ID, storeUrl)
                        }
                        runOnUiThread {
                            result.onSuccess { obj ->
                                toast(obj.optString("message", "已触发安装 Shizuku"))
                                refreshStatus(reprobe = true)
                            }.onFailure { err ->
                                toast("安装 Shizuku 失败：${err.message}")
                            }
                        }
                    }
                }
                !shizuku.isBinderAlive() -> toast("Shizuku 服务未运行，请先在 Shizuku 内通过无线调试启动")
                shizuku.hasPermission() -> {
                    shizuku.tryBindIfAuthorized()
                    toast("Shizuku 已授权，正在绑定 UserService")
                }
                else -> shizuku.requestPermission()
            }
        }

        @SuppressLint("BatteryLife")
        btnBattery.setOnClickListener {
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:$packageName")
            )
            runCatching { startActivity(intent) }
        }

        btnMagiskBoot.setOnClickListener {
            bg.execute {
                val res = if (app.privilege.hasRoot()) {
                    app.privilege.root.installBootScript(packageName)
                } else null
                runOnUiThread {
                    if (res == null) {
                        toast("当前设备未获得 Root 权限")
                    } else if (res.ok) {
                        toast("已安装 Magisk 开机自启脚本")
                        refreshStatus()
                    } else {
                        toast("安装失败：${res.stderr}")
                    }
                }
            }
        }

        findViewById<Button>(R.id.btnSaveConfig).setOnClickListener {
            val name = etDisplayName.text.toString().trim()
            val port = etPort.text.toString().trim().toIntOrNull()
            if (name.isEmpty() || port == null || port !in 1024..65535) {
                toast("名称不能为空，端口需在 1024~65535")
                return@setOnClickListener
            }
            app.config.displayName = name
            app.config.port = port
            app.config.storeSourceUrl = etStoreSourceUrl.text.toString()
            HostDeckForegroundService.start(this)
            toast("已保存并重启服务")
            tvStatus.postDelayed({ refreshStatus() }, 400)
        }
    }

    override fun onResume() {
        super.onResume()
        refreshStatus(reprobe = true)
    }

    private fun applySectionStates() {
        layoutActions.visibility = if (actionsExpanded) View.VISIBLE else View.GONE
        btnToggleActions.text = if (actionsExpanded) "$lastActionsLabel ▾" else "$lastActionsLabel ▸"

        layoutConfig.visibility = if (configExpanded) View.VISIBLE else View.GONE
        btnToggleConfig.text = if (configExpanded) "$lastConfigLabel ▾" else "$lastConfigLabel ▸"
    }

    private fun applyActionButtonStyle(
        button: MaterialButton,
        needsAction: Boolean,
        label: String,
    ) {
        val bgAttr = if (needsAction) {
            com.google.android.material.R.attr.colorPrimary
        } else {
            com.google.android.material.R.attr.colorSurfaceContainerHighest
        }
        val fgAttr = if (needsAction) {
            com.google.android.material.R.attr.colorOnPrimary
        } else {
            com.google.android.material.R.attr.colorOnSurfaceVariant
        }
        button.text = label
        button.backgroundTintList = ColorStateList.valueOf(MaterialColors.getColor(button, bgAttr))
        button.setTextColor(MaterialColors.getColor(button, fgAttr))
        button.strokeWidth = 0
    }

    private fun refreshStatus(reprobe: Boolean = false) {
        val app = HostDeckApp.instance
        bg.execute {
            val snap = if (reprobe) app.privilege.refresh() else app.privilege.snapshot()
            val ip = SystemCollector(applicationContext, app.config, app.privilege).collectPrimaryLanIp() ?: "未连接 Wi-Fi"
            val allFiles = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Environment.isExternalStorageManager()
            } else true
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            val batteryOk = pm.isIgnoringBatteryOptimizations(packageName)
            val writeSettingsOk = Settings.System.canWrite(applicationContext)
            val writeSecureOk = AndroidConsoleCollector.hasWriteSecureSettings(applicationContext)
            val adbTcpPort = AndroidConsoleCollector.adbTcpPort()
            val adbWifiOn = AndroidConsoleCollector.isAdbWifiEnabled(applicationContext)
            val serviceRunning = HostDeckForegroundService.isServiceRunning
            val svcText = if (serviceRunning) "运行中" else "已停止"

            val summary = buildString {
                appendLine("服务状态：$svcText${HostDeckForegroundService.lastError?.let { " ($it)" } ?: ""}")
                appendLine("当前档位：${snap.activeTier.label}")
                append("实例 ID：${app.config.instanceId}")
            }

            val permissionsSummary = buildString {
                appendLine("${if (allFiles) "✅" else "⚠️"} 所有文件访问权限：${if (allFiles) "已授予" else "未授予"}")
                appendLine("${if (batteryOk) "✅" else "⚠️"} 电池优化白名单：${if (batteryOk) "已加入" else "未加入"}")
                appendLine("${if (writeSettingsOk) "✅" else "—"} 写入系统设置：${if (writeSettingsOk) "已授予" else "未授予"}")
                appendLine("${if (writeSecureOk) "✅" else "—"} 安全设置权限 (WRITE_SECURE_SETTINGS)：${if (writeSecureOk) "已授予" else "未授予"}")
                val adbWifiDetail = when {
                    adbWifiOn && adbTcpPort != null -> "已开启（TCP :$adbTcpPort）"
                    adbWifiOn -> "已开启"
                    else -> "未开启"
                }
                appendLine("${if (adbWifiOn) "✅" else "—"} 无线调试：$adbWifiDetail${if (app.config.keepAdbWifiEnabled) "（保持开启）" else ""}")
                val shizukuStatus = when {
                    snap.shizukuConnected -> "✅ Shizuku：已授权并连接 (UID ${snap.shizukuUid})"
                    snap.shizukuPermissionGranted -> "✅ Shizuku：已授权（绑定中）"
                    snap.shizukuBinderAlive -> "⚠️ Shizuku：运行中（待授权）"
                    snap.shizukuInstalled -> "⚠️ Shizuku：已安装（未启动）"
                    else -> "— Shizuku：未安装"
                }
                appendLine(shizukuStatus)
                appendLine(
                    if (snap.rootAvailable) {
                        "✅ Root：已解锁 (${snap.magiskVersion ?: "su"})"
                    } else {
                        "— Root：未获取（非 Root 设备）"
                    }
                )
                append(
                    when {
                        snap.bootScriptInstalled -> "✅ Magisk 开机脚本：已安装"
                        snap.rootAvailable -> "⚠️ Magisk 开机脚本：未安装"
                        else -> "— Magisk 开机脚本：仅 Root 设备适用"
                    }
                )
            }

            // 仅在当前适用权限或服务尚未就绪时高亮为待操作；全就绪时保持折叠清爽，但不隐藏任何按钮。
            val needsService = !serviceRunning
            val needsAllFiles = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !allFiles
            val needsShizuku = snap.shizukuBinderAlive && !snap.shizukuPermissionGranted
            val needsBattery = !batteryOk
            val needsMagiskBoot = snap.rootAvailable && !snap.bootScriptInstalled
            val hasPendingAction = needsService ||
                needsAllFiles ||
                needsShizuku ||
                needsBattery ||
                needsMagiskBoot

            val allFilesLabel = when {
                Build.VERSION.SDK_INT < Build.VERSION_CODES.R -> "所有文件访问权限（当前版本无需）"
                allFiles -> "所有文件访问权限（已授予）"
                else -> "授予所有文件访问权限 (Standard/Shizuku)"
            }
            val shizukuLabel = when {
                snap.shizukuConnected -> "Shizuku 授权（已连接）"
                snap.shizukuPermissionGranted -> "Shizuku 授权（已授权）"
                snap.shizukuBinderAlive -> "请求 Shizuku 授权（待授权）"
                snap.shizukuInstalled && snap.rootAvailable -> "Shizuku 未启动（已有 Root，无需）"
                snap.shizukuInstalled -> "Shizuku 未启动（需在 Shizuku 内开启）"
                snap.rootAvailable -> "Shizuku（已有 Root，无需）"
                else -> "安装 Shizuku（可选，免 Root 提权）"
            }
            val batteryLabel = if (batteryOk) {
                "电池优化白名单（已加入）"
            } else {
                "加入电池优化白名单 (防杀后台)"
            }
            val magiskLabel = when {
                snap.bootScriptInstalled -> "Magisk 开机自启脚本（已安装）"
                snap.rootAvailable -> "安装 Magisk 开机自启守护脚本 (Root)"
                else -> "Magisk 开机自启脚本（仅 Root 适用）"
            }

            runOnUiThread {
                tvEndpoint.text = "http://$ip:${app.config.port}"
                tvStatus.text = summary
                tvPermissions.text = permissionsSummary
                applyActionButtonStyle(
                    btnToggleService,
                    needsAction = needsService,
                    label = if (serviceRunning) "停止服务（运行中）" else "启动服务",
                )
                applyActionButtonStyle(
                    btnRefresh,
                    needsAction = false,
                    label = "刷新权限状态",
                )
                applyActionButtonStyle(
                    btnAllFiles,
                    needsAction = needsAllFiles,
                    label = allFilesLabel,
                )
                applyActionButtonStyle(
                    btnShizuku,
                    needsAction = needsShizuku,
                    label = shizukuLabel,
                )
                applyActionButtonStyle(
                    btnBattery,
                    needsAction = needsBattery,
                    label = batteryLabel,
                )
                applyActionButtonStyle(
                    btnMagiskBoot,
                    needsAction = needsMagiskBoot,
                    label = magiskLabel,
                )
                lastActionsLabel = if (hasPendingAction) {
                    "权限与高级操作（有待处理项）"
                } else {
                    "权限与高级操作（全部已就绪）"
                }
                lastConfigLabel = "主机配置（${app.config.displayName} :${app.config.port}）"
                if (!actionsUserToggled) {
                    actionsExpanded = hasPendingAction
                }
                applySectionStates()
            }
        }
    }

    private fun toast(msg: String) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
    }
}
