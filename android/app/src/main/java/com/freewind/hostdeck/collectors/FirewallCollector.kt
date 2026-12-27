package com.freewind.hostdeck.collectors

import com.freewind.hostdeck.http.HttpApiException
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PersistentRootShell
import com.freewind.hostdeck.privilege.PrivilegeEngine
import com.freewind.hostdeck.privilege.PrivilegeTier
import org.json.JSONArray
import org.json.JSONObject

/**
 * 防火墙管理（Root 档解锁 iptables INPUT 链读取与增删规则）。
 */
class FirewallCollector(private val privilege: PrivilegeEngine) {
    fun collectOverview(): JSONObject {
        if (!privilege.hasRoot()) {
            return jsonObj {
                put("platform", "android")
                put("sampledAt", System.currentTimeMillis())
                put("backend", "iptables")
                put("available", false)
                put("toggles", JSONArray())
                put("rules", JSONArray())
                put("capabilities", jsonObj {
                    put("addRule", false)
                    put("deleteRule", false)
                    put("reload", false)
                })
                put("note", "Android 防火墙（iptables）需要 Root 权限，当前为 ${privilege.activeTier().label}。")
            }
        }

        val res = privilege.exec("iptables -S INPUT 2>/dev/null", timeoutMs = 6_000)
        val rules = JSONArray()
        var idx = 0
        for (line in res.stdout.lineSequence()) {
            val trimmed = line.trim()
            if (!trimmed.startsWith("-A INPUT")) continue
            idx += 1
            val action = when {
                trimmed.contains("-j ACCEPT") -> "allow"
                trimmed.contains("-j DROP") || trimmed.contains("-j REJECT") -> "deny"
                else -> "allow"
            }
            val proto = Regex("""-p\s+(tcp|udp)""").find(trimmed)?.groupValues?.getOrNull(1)
            val port = Regex("""--dport\s+(\S+)""").find(trimmed)?.groupValues?.getOrNull(1)
            val src = Regex("""-s\s+(\S+)""").find(trimmed)?.groupValues?.getOrNull(1)
            rules.put(jsonObj {
                put("id", "INPUT:$idx:$trimmed")
                put("action", action)
                putNullable("port", port)
                putNullable("protocol", proto ?: "any")
                putNullable("from", src)
                put("description", trimmed)
            })
        }

        return jsonObj {
            put("platform", "android")
            put("sampledAt", System.currentTimeMillis())
            put("backend", "iptables")
            put("available", res.ok)
            put("toggles", jsonArr {
                put(jsonObj {
                    put("key", "enabled")
                    put("label", "iptables INPUT 规则链")
                    put("description", "由内核 netfilter/iptables 生效")
                    put("value", true)
                    put("canToggle", false)
                })
            })
            put("rules", rules)
            put("capabilities", jsonObj {
                put("addRule", res.ok)
                put("deleteRule", res.ok)
                put("reload", false)
            })
            putNullable("note", if (res.ok) null else res.stderr.ifBlank { "读取 iptables 失败" })
        }
    }

    fun addRule(action: String, port: String, protocol: String, from: String?): String {
        if (!privilege.hasRoot()) throw HttpApiException(403, "新增防火墙规则需要 Root 权限")
        val target = if (action == "deny") "DROP" else "ACCEPT"
        val cleanPort = port.trim()
        if (!Regex("^\\d{1,5}(:\\d{1,5})?$").matches(cleanPort)) {
            throw HttpApiException(400, "端口格式不合法，应为 80 或 8000:8010")
        }
        val proto = when (protocol.lowercase()) {
            "tcp" -> "tcp"
            "udp" -> "udp"
            else -> "tcp"
        }
        val args = mutableListOf("iptables", "-I", "INPUT", "1", "-p", proto, "--dport", cleanPort)
        if (!from.isNullOrBlank()) {
            if (!Regex("^[0-9a-fA-F.:/]+$").matches(from.trim())) {
                throw HttpApiException(400, "来源地址格式不合法")
            }
            args.addAll(listOf("-s", from.trim()))
        }
        args.addAll(listOf("-j", target))
        val cmd = args.joinToString(" ") { PersistentRootShell.shellQuote(it) }
        val res = privilege.exec(cmd, timeoutMs = 8_000, minTier = PrivilegeTier.ROOT)
        if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "添加规则失败" })
        return "已添加 iptables 规则：$target $proto/$cleanPort"
    }

    fun deleteRule(id: String): String {
        if (!privilege.hasRoot()) throw HttpApiException(403, "删除防火墙规则需要 Root 权限")
        val rawRule = id.substringAfter(':', "").substringAfter(':', "")
        if (!rawRule.startsWith("-A INPUT ")) {
            throw HttpApiException(400, "无法解析目标规则：$id")
        }
        val deleteSpec = rawRule.removePrefix("-A ")
        val res = privilege.exec("iptables -D $deleteSpec", timeoutMs = 8_000, minTier = PrivilegeTier.ROOT)
        if (!res.ok) throw HttpApiException(500, res.stderr.ifBlank { "删除规则失败" })
        return "已删除防火墙规则"
    }
}
