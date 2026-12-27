package com.freewind.hostdeck.collectors

import android.app.ActivityManager
import android.content.Context
import android.net.TrafficStats
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.SystemClock
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PrivilegeEngine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import kotlin.math.max

/**
 * 整机概览采集：适配 Root / Shizuku / Standard 三档。
 */
class SystemCollector(
    private val context: Context,
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
) {
    private data class CpuSample(val busy: Long, val total: Long)
    private data class NetSample(val atMs: Long, val rxBytes: Long, val txBytes: Long)

    @Volatile
    private var lastCoreSamples: List<CpuSample>? = null

    @Volatile
    private var lastNetSample: NetSample? = null

    fun collectPrimaryLanIp(): String? {
        val candidates = collectLanInterfaces()
        return candidates.firstOrNull { it.second }?.first ?: candidates.firstOrNull()?.first
    }

    /** 返回 (ip, recommended, interfaceName) 列表。 */
    fun collectLanInterfaces(): List<Triple<String, Boolean, String>> {
        val out = mutableListOf<Triple<String, Boolean, String>>()
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
            for (iface in ifaces) {
                if (!iface.isUp || iface.isLoopback) continue
                val name = iface.name.orEmpty()
                if (name.startsWith("rmnet") || name.startsWith("ccmni") ||
                    name.startsWith("dummy") || name.startsWith("tun")
                ) continue
                for (addr in iface.inetAddresses.toList()) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        val recommended = name.startsWith("wlan") || name.startsWith("eth")
                        out.add(Triple(ip, recommended, name))
                    }
                }
            }
        }
        return out.sortedByDescending { it.second }
    }

    fun collectMachineOverview(): JSONObject {
        val now = System.currentTimeMillis()
        return jsonObj {
            put("sampledAt", now)
            put("system", collectSystemInfo())
            put("cpu", collectCpuInfo())
            put("memory", collectMemoryInfo())
            put("disk", collectOverviewDisks())
            put("network", collectOverviewNetwork())
        }
    }

    fun collectDashboardOverview(): JSONObject = collectMachineOverview().apply {
        put("refreshIntervalSeconds", 3)
    }

    private fun collectSystemInfo(): JSONObject {
        val soc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MODEL.takeIf { it.isNotBlank() && it != "unknown" }
        } else null
        val chip = soc ?: readProp("ro.board.platform")
            ?: Build.HARDWARE
            ?: Build.SUPPORTED_ABIS.firstOrNull()
            ?: "arm64"
        val tier = privilege.activeTier()
        val osVersion = "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}) · ${tier.label}"
        return jsonObj {
            put("hostname", config.displayName)
            put("model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("chip", chip)
            put("osVersion", osVersion)
            put("uptimeSeconds", SystemClock.elapsedRealtime() / 1000L)
            put("userCount", 1)
        }
    }

    private fun collectCpuInfo(): JSONObject {
        val cores = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
        val loadAvg = readLoadAverage()
        val coreUsage = readCoreUsage(cores)
        return jsonObj {
            put("loadAverage", jsonArr { loadAvg.forEach { put(it) } })
            put("coreCount", cores)
            put("coreUsage", jsonArr { coreUsage.forEach { put(it) } })
        }
    }

    private fun readLoadAverage(): List<Double> {
        val text = readTextPrivileged("/proc/loadavg")
        if (text.isNotBlank()) {
            val parts = text.trim().split(Regex("\\s+"))
            if (parts.size >= 3) {
                val a = parts[0].toDoubleOrNull() ?: 0.0
                val b = parts[1].toDoubleOrNull() ?: 0.0
                val c = parts[2].toDoubleOrNull() ?: 0.0
                return listOf(a, b, c)
            }
        }
        return listOf(0.0, 0.0, 0.0)
    }

    private fun readCoreUsage(cores: Int): List<Double> {
        val statText = readTextPrivileged("/proc/stat")
        if (statText.isNotBlank()) {
            val current = mutableListOf<CpuSample>()
            for (line in statText.lineSequence()) {
                if (!line.startsWith("cpu")) continue
                val parts = line.trim().split(Regex("\\s+"))
                if (parts[0] == "cpu" || !parts[0].removePrefix("cpu").all { it.isDigit() }) continue
                val nums = parts.drop(1).mapNotNull { it.toLongOrNull() }
                if (nums.size < 4) continue
                val idle = nums[3] + (nums.getOrNull(4) ?: 0L)
                val total = nums.sum()
                current.add(CpuSample(busy = total - idle, total = total))
            }
            if (current.isNotEmpty()) {
                val prev = lastCoreSamples
                lastCoreSamples = current
                if (prev != null && prev.size == current.size) {
                    return current.mapIndexed { idx, cur ->
                        val dt = cur.total - prev[idx].total
                        if (dt <= 0L) 0.0
                        else ((cur.busy - prev[idx].busy).toDouble() / dt.toDouble() * 100.0)
                            .coerceIn(0.0, 100.0)
                    }
                }
            }
        }
        // Standard 无权限读 /proc/stat 时根据当前核心频率占比估算活跃度
        return (0 until cores).map { idx ->
            val cur = readFileQuiet("/sys/devices/system/cpu/cpu$idx/cpufreq/scaling_cur_freq")?.toDoubleOrNull()
            val maxF = readFileQuiet("/sys/devices/system/cpu/cpu$idx/cpufreq/cpuinfo_max_freq")?.toDoubleOrNull()
            if (cur != null && maxF != null && maxF > 0) {
                (cur / maxF * 100.0).coerceIn(0.0, 100.0)
            } else 0.0
        }
    }

    private fun collectMemoryInfo(): JSONObject {
        val memMap = mutableMapOf<String, Long>()
        val raw = readTextPrivileged("/proc/meminfo")
        for (line in raw.lineSequence()) {
            val m = Regex("^([^:]+):\\s+(\\d+)\\s*kB", RegexOption.IGNORE_CASE).find(line) ?: continue
            memMap[m.groupValues[1]] = (m.groupValues[2].toLongOrNull() ?: 0L) * 1024L
        }
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)

        val total = memMap["MemTotal"] ?: mi.totalMem
        val available = memMap["MemAvailable"] ?: mi.availMem
        val used = max(0L, total - available)
        val swapTotal = memMap["SwapTotal"] ?: 0L
        val swapFree = memMap["SwapFree"] ?: 0L
        val swapUsed = max(0L, swapTotal - swapFree)
        val ratio = if (total > 0) used.toDouble() / total.toDouble() else 0.0
        val pressure = when {
            mi.lowMemory || ratio > 0.85 -> "high"
            ratio > 0.72 -> "warn"
            else -> "ok"
        }
        return jsonObj {
            put("total", total)
            put("used", used)
            put("wired", 0)
            put("compressed", 0)
            put("free", available)
            put("swapTotal", swapTotal)
            put("swapUsed", swapUsed)
            putNullable("pressureLevel", pressure)
        }
    }

    private fun collectOverviewDisks(): JSONArray {
        val arr = JSONArray()
        val dataDir = Environment.getDataDirectory()
        runCatching {
            val st = StatFs(dataDir.path)
            val total = st.totalBytes
            val free = st.availableBytes
            arr.put(jsonObj {
                put("name", "内部存储 (/data)")
                put("mount", "/data")
                put("total", total)
                put("used", max(0L, total - free))
                put("free", free)
            })
        }
        val sdcard = Environment.getExternalStorageDirectory()
        if (sdcard != null && sdcard.exists() && sdcard.path != dataDir.path) {
            runCatching {
                val st = StatFs(sdcard.path)
                val total = st.totalBytes
                val free = st.availableBytes
                // 避免和 /data 数值完全相同造成重复，仍保留外部挂载或仅在路径有独立分区时列出
                if (arr.length() == 0 || arr.getJSONObject(0).getLong("total") != total) {
                    arr.put(jsonObj {
                        put("name", "共享存储 (/sdcard)")
                        put("mount", sdcard.path)
                        put("total", total)
                        put("used", max(0L, total - free))
                        put("free", free)
                    })
                }
            }
        }
        return arr
    }

    private fun collectOverviewNetwork(): JSONObject {
        val primary = collectLanInterfaces().firstOrNull()
        val ifaceName = primary?.third ?: "wlan0"
        val ip = primary?.first ?: "—"

        var rx = TrafficStats.getTotalRxBytes().takeIf { it >= 0 } ?: 0L
        var tx = TrafficStats.getTotalTxBytes().takeIf { it >= 0 } ?: 0L

        if (rx == 0L && tx == 0L) {
            val procNet = readTextPrivileged("/proc/net/dev")
            for (line in procNet.lineSequence().drop(2)) {
                val colon = line.indexOf(':')
                if (colon <= 0) continue
                val name = line.substring(0, colon).trim()
                if (name == "lo" || name.startsWith("dummy")) continue
                val cols = line.substring(colon + 1).trim().split(Regex("\\s+"))
                if (cols.size >= 10) {
                    rx += cols[0].toLongOrNull() ?: 0L
                    tx += cols[8].toLongOrNull() ?: 0L
                }
            }
        }

        val now = System.currentTimeMillis()
        val prev = lastNetSample
        lastNetSample = NetSample(now, rx, tx)
        val dtSec = if (prev != null) max(0.1, (now - prev.atMs) / 1000.0) else 0.0
        val downRate = if (prev != null && dtSec > 0) max(0.0, (rx - prev.rxBytes) / dtSec) else 0.0
        val upRate = if (prev != null && dtSec > 0) max(0.0, (tx - prev.txBytes) / dtSec) else 0.0

        return jsonObj {
            put("interfaceName", ifaceName)
            put("address", ip)
            put("downloadRate", downRate)
            put("uploadRate", upRate)
            put("totalDown", rx)
            put("totalUp", tx)
        }
    }

    fun readProp(key: String): String? {
        val res = privilege.execLocal("getprop $key", timeoutMs = 2_000, maxBytes = 1024)
        return res.stdout.trim().takeIf { it.isNotEmpty() }
    }

    fun readTextPrivileged(path: String): String {
        readFileQuiet(path)?.let { if (it.isNotEmpty()) return it }
        if (privilege.hasElevatedShell()) {
            val res = privilege.exec("cat $path 2>/dev/null", timeoutMs = 3_000, maxBytes = 64 * 1024)
            if (res.ok) return res.stdout
        }
        return ""
    }

    companion object {
        fun readFileQuiet(path: String): String? = runCatching {
            val f = File(path)
            if (f.exists() && f.canRead()) f.readText() else null
        }.getOrNull()
    }
}
