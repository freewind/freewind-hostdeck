package com.freewind.hostdeck.collectors

import android.app.ActivityManager
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.SystemClock
import android.view.WindowManager
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PrivilegeEngine
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
import kotlin.math.max

class HardwareCollector(
    private val context: Context,
    private val privilege: PrivilegeEngine,
    private val systemCollector: SystemCollector,
) {
    fun collectBatteryDetails(): JSONObject {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else null
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        val plugged = intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val plugType = when (plugged) {
            BatteryManager.BATTERY_PLUGGED_AC -> "AC"
            BatteryManager.BATTERY_PLUGGED_USB -> "USB"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Wireless"
            else -> "Battery"
        }
        val tempTenths = intent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
            ?.takeIf { it != Int.MIN_VALUE }
        val voltageMv = intent?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1)?.takeIf { it > 0 }
        val healthInt = intent?.getIntExtra(BatteryManager.EXTRA_HEALTH, -1) ?: -1
        val healthText = when (healthInt) {
            BatteryManager.BATTERY_HEALTH_GOOD -> "良好"
            BatteryManager.BATTERY_HEALTH_OVERHEAT -> "过热"
            BatteryManager.BATTERY_HEALTH_DEAD -> "损耗严重"
            BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "电压过高"
            BatteryManager.BATTERY_HEALTH_COLD -> "低温"
            else -> "未知"
        }
        val tech = intent?.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY)
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val currentUa = runCatching {
            bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW)
        }.getOrNull()?.takeIf { it != Int.MIN_VALUE && it != 0 }
        val chargeCounterUah = runCatching {
            bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER)
        }.getOrNull()?.takeIf { it > 0 }
        val cycleCount = SystemCollector.readFileQuiet("/sys/class/power_supply/battery/cycle_count")
            ?.trim()?.toIntOrNull()
            ?: if (privilege.hasRoot()) {
                privilege.exec("cat /sys/class/power_supply/battery/cycle_count 2>/dev/null", timeoutMs = 2_000)
                    .stdout.trim().toIntOrNull()
            } else null

        return jsonObj {
            putNullable("levelPercent", pct)
            put("isCharging", isCharging)
            put("plugType", plugType)
            putNullable("temperatureC", tempTenths?.let { it / 10.0 })
            putNullable("voltageMv", voltageMv)
            putNullable("currentMa", currentUa?.let { it / 1000.0 })
            putNullable("chargeCounterMah", chargeCounterUah?.let { it / 1000.0 })
            put("health", healthText)
            putNullable("technology", tech)
            putNullable("cycleCount", cycleCount)
        }
    }

    fun collectHardwareOverview(): JSONObject {
        val cores = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
        val maxFreqKHz = (0 until cores).mapNotNull { idx ->
            SystemCollector.readFileQuiet("/sys/devices/system/cpu/cpu$idx/cpufreq/cpuinfo_max_freq")
                ?.trim()?.toLongOrNull()
        }.maxOrNull()
        val freqMHz = maxFreqKHz?.let { (it / 1000.0) }

        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)

        val memMap = mutableMapOf<String, Long>()
        val rawMem = systemCollector.readTextPrivileged("/proc/meminfo")
        for (line in rawMem.lineSequence()) {
            val m = Regex("^([^:]+):\\s+(\\d+)\\s*kB", RegexOption.IGNORE_CASE).find(line) ?: continue
            memMap[m.groupValues[1]] = (m.groupValues[2].toLongOrNull() ?: 0L) * 1024L
        }
        val memTotal = memMap["MemTotal"] ?: mi.totalMem
        val swapTotal = memMap["SwapTotal"] ?: 0L
        val swapFree = memMap["SwapFree"] ?: 0L

        val soc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MODEL.takeIf { it.isNotBlank() && it != "unknown" }
        } else null
        val cpuBrand = soc ?: systemCollector.readProp("ro.board.platform") ?: Build.HARDWARE
        val abi = Build.SUPPORTED_ABIS.firstOrNull() ?: "arm64-v8a"

        // 存储卷
        val storageVolumes = JSONArray()
        val dataSt = StatFs(Environment.getDataDirectory().path)
        storageVolumes.put(jsonObj {
            put("name", "内部存储 (/data)")
            put("mountPoint", "/data")
            put("fileSystem", "ext4/f2fs")
            put("total", dataSt.totalBytes)
            put("used", max(0L, dataSt.totalBytes - dataSt.availableBytes))
            put("available", dataSt.availableBytes)
            put("writable", true)
        })

        // 屏幕
        val displays = JSONArray()
        runCatching {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            val metrics = context.resources.displayMetrics
            val refresh = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                @Suppress("DEPRECATION")
                wm.defaultDisplay?.refreshRate?.toDouble()
            } else {
                @Suppress("DEPRECATION")
                wm.defaultDisplay?.refreshRate?.toDouble()
            }
            val w = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                wm.maximumWindowMetrics.bounds.width()
            } else metrics.widthPixels
            val h = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                wm.maximumWindowMetrics.bounds.height()
            } else metrics.heightPixels
            displays.put(jsonObj {
                put("name", "内置屏幕")
                put("resolution", "${w}x${h} (${metrics.densityDpi} dpi)")
                putNullable("refreshRateHz", refresh)
                putNullable("sizeInches", null)
                put("connection", "DSI")
                put("isMain", true)
            })
        }

        // 网卡
        val netIfaces = JSONArray()
        runCatching {
            for (iface in NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()) {
                if (iface.isLoopback) continue
                val v4 = mutableListOf<String>()
                val v6 = mutableListOf<String>()
                for (a in iface.inetAddresses.toList()) {
                    val h = a.hostAddress?.substringBefore('%') ?: continue
                    if (a is Inet4Address) v4.add(h) else v6.add(h)
                }
                if (v4.isEmpty() && v6.isEmpty()) continue
                netIfaces.put(jsonObj {
                    put("name", iface.name)
                    put("type", if (iface.name.startsWith("wlan")) "Wi-Fi" else "Interface")
                    putNullable("macAddress", runCatching {
                        iface.hardwareAddress?.joinToString(":") { "%02x".format(it) }
                    }.getOrNull())
                    put("ipv4", jsonArr { v4.forEach { put(it) } })
                    put("ipv6", jsonArr { v6.forEach { put(it) } })
                    put("status", if (iface.isUp) "已连接" else "断开")
                    putNullable("speed", null)
                    putNullable("duplex", null)
                })
            }
        }

        // Wi-Fi
        val wifiObj = jsonObj {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            @Suppress("DEPRECATION")
            val info = runCatching { wm?.connectionInfo }.getOrNull()
            putNullable("chipset", systemCollector.readProp("wifi.interface") ?: "wlan0")
            putNullable("channel", info?.frequency?.takeIf { it > 0 }?.let { "${it} MHz" })
            putNullable("phyMode", info?.linkSpeed?.takeIf { it > 0 }?.let { "${it} Mbps" })
            putNullable("countryCode", systemCollector.readProp("ro.boot.wificountrycode"))
            putNullable("signalNoise", info?.rssi?.takeIf { it > -127 }?.let { "${it} dBm" })
        }

        // Bluetooth
        val btObj = jsonObj {
            val bm = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            val enabled = runCatching { bm?.adapter?.isEnabled }.getOrNull()
            putNullable("chipset", null)
            putNullable("status", when (enabled) { true -> "已开启"; false -> "已关闭"; null -> null })
            putNullable("firmware", null)
            putNullable("address", null)
        }

        // 电池
        val bat = collectBatteryDetails()
        val powerObj = jsonObj {
            put("hasBattery", true)
            put("battery", jsonObj {
                putNullable("cycleCount", bat.opt("cycleCount").takeIf { it != JSONObject.NULL })
                val temp = bat.opt("temperatureC").takeIf { it != JSONObject.NULL }
                val cond = buildString {
                    append(bat.optString("health", "良好"))
                    if (temp != null) append(" · ${temp}°C")
                }
                put("condition", cond)
                putNullable("healthPercent", null)
                put("maximumCapacity", 100)
                putNullable("currentCapacity", bat.opt("levelPercent").takeIf { it != JSONObject.NULL })
                put("isCharging", bat.optBoolean("isCharging", false))
            })
            put("adapter", jsonObj {
                putNullable("wattage", null)
                put("connected", bat.optString("plugType") != "Battery")
            })
            put("settings", jsonArr {
                put("供电方式：${bat.optString("plugType")}")
                val v = bat.opt("voltageMv").takeIf { it != JSONObject.NULL }
                if (v != null) put("电池电压：${v} mV")
                val c = bat.opt("currentMa").takeIf { it != JSONObject.NULL }
                if (c != null) put("实时电流：${c} mA")
                put("权限档位：${privilege.activeTier().label}")
            })
        }

        // 摄像头与音频设备
        val cameras = JSONArray()
        runCatching {
            val cm = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            for (id in cm.cameraIdList) {
                cameras.put("Camera #$id")
            }
        }
        val audioDevices = JSONArray()
        runCatching {
            val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            for (dev in audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                audioDevices.put(jsonObj {
                    put("name", dev.productName?.toString()?.ifBlank { "Audio #${dev.id}" } ?: "Audio #${dev.id}")
                    putNullable("vendor", null)
                    putNullable("outputChannels", dev.channelCounts.maxOrNull())
                    putNullable("sampleRate", dev.sampleRates.maxOrNull())
                    putNullable("transport", audioTypeName(dev.type))
                })
            }
        }

        val serial = systemCollector.readProp("ro.serialno")
            ?: systemCollector.readProp("ro.boot.serialno")

        return jsonObj {
            put("sampledAt", System.currentTimeMillis())
            put("machine", jsonObj {
                put("modelName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                put("modelIdentifier", Build.DEVICE)
                put("processorName", cpuBrand)
                putNullable("processorSpeed", freqMHz?.let { "%.2f GHz".format(it / 1000.0) })
                put("physicalCores", cores)
                put("logicalCores", cores)
                putNullable("l2Cache", null)
                putNullable("l3Cache", null)
                put("hyperThreading", false)
                put("memoryTotal", memTotal)
                putNullable("firmwareVersion", Build.BOOTLOADER.takeIf { it.isNotBlank() })
                putNullable("osLoaderVersion", Build.DISPLAY.takeIf { it.isNotBlank() })
                put("uptimeSeconds", SystemClock.elapsedRealtime() / 1000L)
                put("macOSVersion", "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})")
                put("build", Build.ID)
                put("architecture", abi)
            })
            put("cpu", jsonObj {
                put("brand", cpuBrand)
                put("physicalCores", cores)
                put("logicalCores", cores)
                put("architecture", abi)
                putNullable("frequencyMHz", freqMHz)
                putNullable("l2CachePerCore", null)
                putNullable("l3Cache", null)
            })
            put("memory", jsonObj {
                put("total", memTotal)
                putNullable("type", "LPDDR")
                putNullable("speed", null)
                put("slots", JSONArray())
                put("swapTotal", swapTotal)
                put("swapUsed", max(0L, swapTotal - swapFree))
            })
            put("storage", jsonObj {
                put("volumes", storageVolumes)
                put("devices", JSONArray())
            })
            put("graphics", jsonObj {
                put("gpus", JSONArray())
                put("displays", displays)
            })
            put("network", jsonObj {
                put("interfaces", netIfaces)
                put("wifi", wifiObj)
                put("bluetooth", btObj)
            })
            put("power", powerObj)
            put("peripherals", jsonObj {
                put("usbDevices", JSONArray())
                put("audioDevices", audioDevices)
                put("cameras", cameras)
                put("cardReaders", JSONArray())
            })
            put("identity", jsonObj {
                putNullable("serialNumber", serial)
                putNullable("hardwareUuid", Build.FINGERPRINT)
                putNullable("provisioningUdid", null)
            })
        }
    }

    private fun audioTypeName(type: Int): String = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "扬声器"
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "听筒"
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "有线耳机"
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "蓝牙音频"
        AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET -> "USB 音频"
        else -> "设备($type)"
    }
}
