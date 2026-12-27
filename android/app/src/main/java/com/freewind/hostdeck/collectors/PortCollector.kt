package com.freewind.hostdeck.collectors

import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PrivilegeEngine
import org.json.JSONObject

/**
 * TCP/UDP 套接字端口采集：优先 ss -tunap，回退 /proc/net/tcp*。
 */
class PortCollector(private val privilege: PrivilegeEngine) {
    data class Binding(
        val key: String,
        val port: Int,
        val protocol: String,
        val family: String,
        val address: String,
        val peer: String?,
        val state: String,
        val pid: Int,
        val processName: String,
        val user: String,
        val startedBy: String,
        val command: String,
    )

    fun collectBindings(): List<Binding> {
        val res = privilege.exec(
            "ss -H -tunap 2>/dev/null || ss -tunap 2>/dev/null",
            timeoutMs = 8_000,
            maxBytes = 512 * 1024
        )
        if (res.ok && res.stdout.isNotBlank()) {
            val parsed = parseSsOutput(res.stdout)
            if (parsed.isNotEmpty()) return parsed
        }
        return parseProcNetFallback()
    }

    fun collectListeningPortsByPid(): Map<Int, List<Int>> {
        val map = mutableMapOf<Int, MutableSet<Int>>()
        for (b in collectBindings()) {
            if (b.state == "LISTEN" && b.pid > 0) {
                map.getOrPut(b.pid) { linkedSetOf() }.add(b.port)
            }
        }
        return map.mapValues { it.value.toList() }
    }

    fun collectDashboardPorts(): JSONObject {
        val seen = linkedSetOf<String>()
        val list = collectBindings()
            .filter { it.state == "LISTEN" }
            .sortedBy { it.port }
        return jsonObj {
            put("ports", jsonArr {
                for (b in list) {
                    val dedup = "${b.port}-${b.pid}"
                    if (!seen.add(dedup)) continue
                    put(jsonObj {
                        put("port", b.port)
                        put("process", b.processName)
                        put("pid", b.pid)
                        put("address", b.address)
                    })
                }
            })
        }
    }

    fun collectBindingsResponse(): JSONObject {
        val list = collectBindings()
        return jsonObj {
            put("bindings", jsonArr {
                for (b in list) {
                    put(jsonObj {
                        put("key", b.key)
                        put("port", b.port)
                        put("protocol", b.protocol)
                        put("family", b.family)
                        put("address", b.address)
                        putNullable("peer", b.peer)
                        put("state", b.state)
                        put("pid", b.pid)
                        put("processName", b.processName)
                        put("user", b.user)
                        put("startedBy", b.startedBy)
                        put("command", b.command)
                        put("cwd", "")
                        put("startedAt", 0)
                    })
                }
            })
        }
    }

    private fun parseSsOutput(output: String): List<Binding> {
        val out = mutableListOf<Binding>()
        val userRe = Regex("""users:\(\("([^"]+)",pid=(\d+)""")
        var idx = 0
        for (line in output.lineSequence()) {
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("Netid")) continue
            val cols = trimmed.split(Regex("\\s+"))
            if (cols.size < 6) continue
            val netid = cols[0].lowercase()
            val proto = when {
                netid.startsWith("tcp") -> "TCP"
                netid.startsWith("udp") -> "UDP"
                else -> continue
            }
            val rawState = cols[1].uppercase()
            val state = when {
                proto == "UDP" -> "UDP"
                rawState == "LISTEN" -> "LISTEN"
                rawState == "ESTAB" || rawState == "ESTABLISHED" -> "ESTABLISHED"
                else -> continue
            }
            val local = cols[4]
            val peerRaw = cols[5]
            val (localAddr, localPort) = splitHostPort(local)
            val (peerAddr, peerPort) = splitHostPort(peerRaw)
            val port = if (state == "ESTABLISHED" && peerPort > 0) peerPort else localPort
            if (port <= 0) continue

            val family = if (localAddr.contains(':') || local.startsWith("[")) "IPv6" else "IPv4"
            val m = userRe.find(trimmed)
            val procName = m?.groupValues?.getOrNull(1) ?: "系统/受限"
            val pid = m?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0
            idx += 1
            out.add(
                Binding(
                    key = "$procName#$pid#$port#$family#$idx",
                    port = port,
                    protocol = proto,
                    family = family,
                    address = localAddr.ifEmpty { "*" },
                    peer = if (state == "ESTABLISHED") "$peerAddr:$peerPort" else null,
                    state = state,
                    pid = pid,
                    processName = procName,
                    user = if (pid == 0) "root" else "android",
                    startedBy = if (pid == 0) "init" else "android",
                    command = procName,
                )
            )
        }
        return out
    }

    private fun parseProcNetFallback(): List<Binding> {
        val out = mutableListOf<Binding>()
        val sources = listOf(
            Triple("/proc/net/tcp", "TCP", "IPv4"),
            Triple("/proc/net/tcp6", "TCP", "IPv6"),
            Triple("/proc/net/udp", "UDP", "IPv4"),
            Triple("/proc/net/udp6", "UDP", "IPv6"),
        )
        var idx = 0
        for ((path, proto, family) in sources) {
            val res = privilege.exec("cat $path 2>/dev/null", timeoutMs = 3_000, maxBytes = 256 * 1024)
            if (!res.ok || res.stdout.isBlank()) continue
            for (line in res.stdout.lineSequence().drop(1)) {
                val cols = line.trim().split(Regex("\\s+"))
                if (cols.size < 4) continue
                val localHex = cols[1]
                val remHex = cols[2]
                val stHex = cols[3].uppercase()
                val state = when {
                    proto == "UDP" -> "UDP"
                    stHex == "0A" -> "LISTEN"
                    stHex == "01" -> "ESTABLISHED"
                    else -> continue
                }
                val localPort = localHex.substringAfter(':').toIntOrNull(16) ?: continue
                val remPort = remHex.substringAfter(':').toIntOrNull(16) ?: 0
                val port = if (state == "ESTABLISHED" && remPort > 0) remPort else localPort
                if (port <= 0) continue
                val addr = decodeHexIp(localHex.substringBefore(':'), family == "IPv6")
                val peer = if (state == "ESTABLISHED") {
                    "${decodeHexIp(remHex.substringBefore(':'), family == "IPv6")}:$remPort"
                } else null
                idx += 1
                out.add(
                    Binding(
                        key = "proc#$port#$family#$idx",
                        port = port,
                        protocol = proto,
                        family = family,
                        address = addr,
                        peer = peer,
                        state = state,
                        pid = 0,
                        processName = "系统",
                        user = "—",
                        startedBy = "init",
                        command = "",
                    )
                )
            }
        }
        return out
    }

    companion object {
        private fun splitHostPort(raw: String): Pair<String, Int> {
            val lastColon = raw.lastIndexOf(':')
            if (lastColon <= 0) return raw to 0
            val host = raw.substring(0, lastColon).trim('[', ']').substringBefore('%')
            val port = raw.substring(lastColon + 1).toIntOrNull() ?: 0
            return host to port
        }

        private fun decodeHexIp(hex: String, ipv6: Boolean): String {
            if (!ipv6 && hex.length == 8) {
                val b0 = hex.substring(6, 8).toIntOrNull(16) ?: 0
                val b1 = hex.substring(4, 6).toIntOrNull(16) ?: 0
                val b2 = hex.substring(2, 4).toIntOrNull(16) ?: 0
                val b3 = hex.substring(0, 2).toIntOrNull(16) ?: 0
                return if (b0 == 0 && b1 == 0 && b2 == 0 && b3 == 0) "*" else "$b0.$b1.$b2.$b3"
            }
            return if (ipv6) "::" else "*"
        }
    }
}
