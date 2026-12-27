package com.freewind.hostdeck.collectors

import android.os.Environment
import android.os.StatFs
import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToInt

class DiskCollector(private val privilege: PrivilegeEngine) {
    fun collectDisksOverview(): JSONObject {
        val volumes = JSONArray()
        val devices = JSONArray()
        val seenMounts = linkedSetOf<String>()

        val dfRes = privilege.exec("df -k 2>/dev/null", timeoutMs = 6_000, maxBytes = 256 * 1024)
        val mountFsMap = readMountFsTypes()

        if (dfRes.ok && dfRes.stdout.isNotBlank()) {
            for (line in dfRes.stdout.lineSequence().drop(1)) {
                val cols = line.trim().split(Regex("\\s+"))
                if (cols.size < 6) continue
                val dev = cols[0]
                val totalKb = cols[1].toLongOrNull() ?: continue
                val usedKb = cols[2].toLongOrNull() ?: 0L
                val availKb = cols[3].toLongOrNull() ?: 0L
                val mount = cols.drop(5).joinToString(" ")
                if (totalKb <= 0L || !seenMounts.add(mount)) continue
                if (mount.startsWith("/apex/") || dev == "tmpfs" || dev == "none" || dev == "overlay") continue

                val total = totalKb * 1024L
                val used = usedKb * 1024L
                val avail = availKb * 1024L
                val pct = if (total > 0) ((used.toDouble() / total.toDouble()) * 100.0).roundToInt() else 0
                val removable = mount.startsWith("/storage/") && mount != "/storage/emulated"
                val fsType = mountFsMap[mount]
                val canUnmount = privilege.hasRoot() && removable

                volumes.put(jsonObj {
                    put("id", "$dev::$mount")
                    put("name", mount.substringAfterLast('/').ifEmpty { "系统根分区" })
                    put("device", dev)
                    put("mountPoint", mount)
                    putNullable("fileSystem", fsType)
                    put("totalBytes", total)
                    put("usedBytes", used)
                    put("availableBytes", avail)
                    put("capacityPercent", pct)
                    put("removable", removable)
                    put("internal", !removable)
                    put("canMount", false)
                    put("canUnmount", canUnmount)
                    put("canEject", false)
                })
                devices.put(jsonObj {
                    put("id", dev)
                    put("device", dev)
                    putNullable("name", dev.substringAfterLast('/'))
                    putNullable("model", null)
                    putNullable("serial", null)
                    put("sizeBytes", total)
                    put("type", if (removable) "removable" else "partition")
                    putNullable("fileSystem", fsType)
                    putNullable("label", mount)
                    put("mountPoints", jsonArr { put(mount) })
                    put("removable", removable)
                    put("internal", !removable)
                })
            }
        }

        if (volumes.length() == 0) {
            val data = Environment.getDataDirectory()
            val st = StatFs(data.path)
            val total = st.totalBytes
            val avail = st.availableBytes
            val used = max(0L, total - avail)
            val pct = if (total > 0) ((used.toDouble() / total.toDouble()) * 100.0).roundToInt() else 0
            volumes.put(jsonObj {
                put("id", "/dev/data::/data")
                put("name", "内部存储 (/data)")
                put("device", "/dev/data")
                put("mountPoint", "/data")
                putNullable("fileSystem", "f2fs/ext4")
                put("totalBytes", total)
                put("usedBytes", used)
                put("availableBytes", avail)
                put("capacityPercent", pct)
                put("removable", false)
                put("internal", true)
                put("canMount", false)
                put("canUnmount", false)
                put("canEject", false)
            })
        }

        return jsonObj {
            put("platform", "android")
            put("sampledAt", System.currentTimeMillis())
            put("volumes", volumes)
            put("devices", devices)
            putNullable(
                "note",
                if (privilege.hasRoot()) null
                else "当前权限为 ${privilege.activeTier().label}，仅展示可见存储卷；挂载/卸载需要 Root 权限。"
            )
        }
    }

    fun runDiskAction(action: String, id: String): String {
        if (!privilege.hasRoot()) {
            throw HttpApiException(403, "磁盘挂载/卸载操作需要 Root 权限")
        }
        val parts = id.split("::", limit = 2)
        val device = parts.getOrNull(0).orEmpty()
        val mountPoint = parts.getOrNull(1).orEmpty()
        if (device.contains("..") || mountPoint.contains("..")) {
            throw HttpApiException(400, "非法的设备或挂载点路径")
        }
        return when (action) {
            "unmount" -> {
                if (mountPoint.isBlank() || mountPoint == "/" || mountPoint == "/data" || mountPoint == "/system") {
                    throw HttpApiException(400, "系统关键分区禁止卸载")
                }
                val res = privilege.exec(
                    "umount ${PersistentRootShell.shellQuote(mountPoint)}",
                    timeoutMs = 15_000,
                    minTier = PrivilegeTier.ROOT
                )
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "卸载失败" })
                "已卸载 $mountPoint"
            }
            "mount" -> {
                val res = privilege.exec(
                    "mount ${PersistentRootShell.shellQuote(device)}",
                    timeoutMs = 15_000,
                    minTier = PrivilegeTier.ROOT
                )
                if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "挂载失败" })
                "已挂载 $device"
            }
            else -> throw HttpApiException(400, "Android 暂不支持推出操作，请使用卸载")
        }
    }

    private fun readMountFsTypes(): Map<String, String> {
        val map = mutableMapOf<String, String>()
        val res = privilege.exec("cat /proc/mounts 2>/dev/null", timeoutMs = 3_000, maxBytes = 256 * 1024)
        for (line in res.stdout.lineSequence()) {
            val cols = line.split(' ')
            if (cols.size >= 3) {
                map[cols[1]] = cols[2]
            }
        }
        return map
    }
}
