package com.freewind.hostdeck.collectors

import android.os.Process
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import org.json.JSONArray
import org.json.JSONObject

/**
 * 进程采集与结束：Root / Shizuku 档展示全机进程，Standard 档展示当前应用可见进程。
 */
class ProcessCollector(
    private val privilege: PrivilegeEngine,
    private val systemCollector: SystemCollector,
    private val portCollector: PortCollector,
) {
    data class ProcRow(
        val pid: Int,
        val ppid: Int,
        val user: String,
        val cpu: Double,
        val memoryBytes: Long,
        val state: String,
        val kind: String,
        val threads: Int?,
        val name: String,
        val command: String,
        val path: String,
        val startedAt: Long,
    )

    fun collectProcessEntries(): List<ProcRow> {
        val nowSec = System.currentTimeMillis() / 1000L
        // toybox ps 支持 -A -o PID,PPID,USER,PCPU,RSS,STAT,ETIME,ARGS
        val cmd = "ps -A -o PID,PPID,USER,%CPU,RSS,STAT,ETIME,NAME,ARGS 2>/dev/null || ps -A -o PID,PPID,USER,RSS,STAT,NAME,ARGS 2>/dev/null"
        val res = privilege.exec(cmd, timeoutMs = 8_000, maxBytes = 1024 * 1024)
        val out = mutableListOf<ProcRow>()
        val lines = res.stdout.lineSequence().drop(1)
        val fullRe = Regex("^\\s*(\\d+)\\s+(\\d+)\\s+(\\S+)\\s+([\\d.]+)\\s+(\\d+)\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)(?:\\s+(.*))?$")
        val fallbackRe = Regex("^\\s*(\\d+)\\s+(\\d+)\\s+(\\S+)\\s+(\\d+)\\s+(\\S+)\\s+(\\S+)(?:\\s+(.*))?$")

        for (line in lines) {
            val m1 = fullRe.find(line)
            if (m1 != null) {
                val pid = m1.groupValues[1].toIntOrNull() ?: continue
                val ppid = m1.groupValues[2].toIntOrNull() ?: 0
                val user = m1.groupValues[3]
                val cpu = m1.groupValues[4].toDoubleOrNull() ?: 0.0
                val rssKb = m1.groupValues[5].toLongOrNull() ?: 0L
                val stat = m1.groupValues[6]
                val etime = m1.groupValues[7]
                val nameRaw = m1.groupValues[8]
                val argsRaw = m1.groupValues[9].trim().ifEmpty { nameRaw }
                val cleanName = nameRaw.trim('[', ']').substringAfterLast('/')
                out.add(
                    ProcRow(
                        pid = pid,
                        ppid = ppid,
                        user = user,
                        cpu = cpu,
                        memoryBytes = rssKb * 1024L,
                        state = mapState(stat),
                        kind = mapKind(pid, ppid, user, cleanName, argsRaw),
                        threads = null,
                        name = cleanName.ifEmpty { argsRaw.substringBefore(' ') },
                        command = argsRaw,
                        path = argsRaw.substringBefore(' '),
                        startedAt = nowSec - parseElapsed(etime),
                    )
                )
                continue
            }
            val m2 = fallbackRe.find(line)
            if (m2 != null) {
                val pid = m2.groupValues[1].toIntOrNull() ?: continue
                val ppid = m2.groupValues[2].toIntOrNull() ?: 0
                val user = m2.groupValues[3]
                val rssKb = m2.groupValues[4].toLongOrNull() ?: 0L
                val stat = m2.groupValues[5]
                val nameRaw = m2.groupValues[6]
                val argsRaw = m2.groupValues[7].trim().ifEmpty { nameRaw }
                val cleanName = nameRaw.trim('[', ']').substringAfterLast('/')
                out.add(
                    ProcRow(
                        pid = pid,
                        ppid = ppid,
                        user = user,
                        cpu = 0.0,
                        memoryBytes = rssKb * 1024L,
                        state = mapState(stat),
                        kind = mapKind(pid, ppid, user, cleanName, argsRaw),
                        threads = null,
                        name = cleanName.ifEmpty { argsRaw.substringBefore(' ') },
                        command = argsRaw,
                        path = argsRaw.substringBefore(' '),
                        startedAt = nowSec,
                    )
                )
            }
        }
        return out.sortedWith(compareByDescending<ProcRow> { it.cpu }.thenByDescending { it.memoryBytes })
    }

    fun collectTopProcesses(limit: Int): JSONObject {
        val entries = collectProcessEntries().take(limit.coerceIn(1, 50))
        return jsonObj {
            put("processes", jsonArr {
                for (p in entries) {
                    put(jsonObj {
                        put("pid", p.pid)
                        put("name", p.name)
                        put("user", p.user)
                        put("cpu", p.cpu)
                        put("memory", p.memoryBytes)
                        put("command", p.command)
                    })
                }
            })
        }
    }

    fun collectProcessListResponse(): JSONObject {
        val entries = collectProcessEntries()
        val portsByPid = portCollector.collectListeningPortsByPid()
        val overview = systemCollector.collectMachineOverview()
        val currentUser = when (privilege.activeTier()) {
            PrivilegeTier.ROOT -> "root"
            PrivilegeTier.SHIZUKU -> "shell"
            PrivilegeTier.STANDARD -> "u0_a${Process.myUid() % 100_000}"
        }
        return jsonObj {
            put("processes", jsonArr {
                for (p in entries) {
                    val ports = portsByPid[p.pid].orEmpty().sorted()
                    put(jsonObj {
                        put("pid", p.pid)
                        put("ppid", p.ppid)
                        put("name", p.name)
                        put("command", p.command)
                        put("path", p.path)
                        put("user", p.user)
                        put("state", p.state)
                        put("kind", p.kind)
                        put("cpu", p.cpu)
                        put("memoryBytes", p.memoryBytes)
                        putNullable("threads", p.threads)
                        put("ports", jsonArr { ports.forEach { put(it) } })
                        put("startedAt", p.startedAt)
                    })
                }
            })
            put("overview", overview)
            put("currentUser", currentUser)
        }
    }

    fun killProcesses(pids: List<Int>, force: Boolean): JSONObject {
        val myPid = Process.myPid()
        val signal = if (force) "-9" else "-15"
        val results = JSONArray()
        for (pid in pids) {
            if (pid == myPid || pid <= 1) {
                results.put(jsonObj {
                    put("pid", pid)
                    put("succeeded", false)
                    put("message", if (pid == myPid) "禁止终止 HostDeck Agent 自身进程" else "禁止终止系统关键进程")
                })
                continue
            }
            val res = privilege.exec("kill $signal $pid", timeoutMs = 5_000, minTier = PrivilegeTier.SHIZUKU)
            results.put(jsonObj {
                put("pid", pid)
                put("succeeded", res.ok)
                put("message", if (res.ok) "已发送信号 $signal" else res.stderr.ifBlank { "结束进程失败（退出码 ${res.exitCode}）" })
            })
        }
        return jsonObj { put("results", results) }
    }

    companion object {
        private fun mapState(stat: String): String = when (stat.firstOrNull()?.uppercaseChar()) {
            'R' -> "running"
            'I' -> "idle"
            'T' -> "stopped"
            'Z' -> "zombie"
            else -> "sleeping"
        }

        private fun mapKind(pid: Int, ppid: Int, user: String, name: String, cmd: String): String = when {
            pid == 2 || ppid == 2 -> "kernel"
            user.startsWith("u0_a") || cmd.contains('.') && !cmd.startsWith("/") -> "app"
            ppid == 1 -> "daemon"
            name.contains("helper", ignoreCase = true) -> "helper"
            else -> "service"
        }

        private fun parseElapsed(text: String): Long {
            val daySplit = text.split('-')
            val days = if (daySplit.size == 2) daySplit[0].toLongOrNull() ?: 0L else 0L
            val timePart = daySplit.last()
            val nums = timePart.split(':').mapNotNull { it.toLongOrNull() }
            return when (nums.size) {
                3 -> days * 86400 + nums[0] * 3600 + nums[1] * 60 + nums[2]
                2 -> days * 86400 + nums[0] * 60 + nums[1]
                else -> 0L
            }
        }
    }
}
