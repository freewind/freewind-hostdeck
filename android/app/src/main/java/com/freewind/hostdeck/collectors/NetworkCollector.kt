package com.freewind.hostdeck.collectors

import android.content.Context
import android.net.ConnectivityManager
import com.freewind.hostdeck.AgentConfig
import com.freewind.hostdeck.http.jsonArr
import com.freewind.hostdeck.http.jsonObj
import com.freewind.hostdeck.http.putNullable
import com.freewind.hostdeck.privilege.PrivilegeEngine
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface

class NetworkCollector(
    private val context: Context,
    private val config: AgentConfig,
    private val privilege: PrivilegeEngine,
) {
    fun collectNetworkOverview(): JSONObject {
        val interfaces = JSONArray()
        val routes = JSONArray()
        val dnsSet = linkedSetOf<String>()
        val services = JSONArray()

        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
            for (iface in ifaces.sortedBy { it.name }) {
                val addrs = JSONArray()
                val ipv4List = mutableListOf<String>()
                for (ia in iface.interfaceAddresses) {
                    val host = ia.address?.hostAddress?.substringBefore('%') ?: continue
                    val isV4 = ia.address is Inet4Address
                    addrs.put(jsonObj {
                        put("family", if (isV4) "ipv4" else "ipv6")
                        put("address", host)
                        put("prefixLength", ia.networkPrefixLength.toInt().coerceAtLeast(0))
                    })
                    if (isV4 && !ia.address.isLoopbackAddress) ipv4List.add(host)
                }
                val mac = runCatching {
                    iface.hardwareAddress?.joinToString(":") { "%02x".format(it) }
                }.getOrNull()
                interfaces.put(jsonObj {
                    put("name", iface.name)
                    putNullable("mac", mac)
                    put("state", if (iface.isUp) "UP" else "DOWN")
                    put("mtu", runCatching { iface.mtu }.getOrDefault(1500))
                    put("addresses", addrs)
                    put("isLoopback", iface.isLoopback)
                })
                if (!iface.isLoopback && ipv4List.isNotEmpty()) {
                    services.put(jsonObj {
                        put("id", iface.name)
                        put("name", iface.name)
                        putNullable("type", if (iface.name.startsWith("wlan")) "Wi-Fi" else "Network")
                        putNullable("device", iface.name)
                        put("active", iface.isUp)
                        put("ipv4Mode", "dhcp")
                        put("addresses", jsonArr { ipv4List.forEach { put(it) } })
                        put("subnetMasks", JSONArray())
                        put("routers", JSONArray())
                        put("dnsServers", JSONArray())
                    })
                }
            }
        }

        // 读取系统活跃网络链路属性（DNS / 路由）
        runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val active = cm.activeNetwork
            val lp = if (active != null) cm.getLinkProperties(active) else null
            lp?.dnsServers?.forEach { addr ->
                addr.hostAddress?.let { dnsSet.add(it) }
            }
            lp?.routes?.forEach { r ->
                routes.put(jsonObj {
                    put("destination", r.destination?.toString() ?: "0.0.0.0/0")
                    putNullable("gateway", r.gateway?.hostAddress)
                    putNullable("interfaceName", r.`interface`)
                    putNullable("metric", null)
                })
            }
        }

        if (routes.length() == 0 && privilege.hasElevatedShell()) {
            val res = privilege.exec("ip route show 2>/dev/null", timeoutMs = 4_000)
            for (line in res.stdout.lineSequence()) {
                val cols = line.trim().split(Regex("\\s+"))
                if (cols.isEmpty() || cols[0].isBlank()) continue
                val dst = if (cols[0] == "default") "0.0.0.0/0" else cols[0]
                val viaIdx = cols.indexOf("via")
                val devIdx = cols.indexOf("dev")
                routes.put(jsonObj {
                    put("destination", dst)
                    putNullable("gateway", if (viaIdx >= 0) cols.getOrNull(viaIdx + 1) else null)
                    putNullable("interfaceName", if (devIdx >= 0) cols.getOrNull(devIdx + 1) else null)
                    putNullable("metric", null)
                })
            }
        }

        return jsonObj {
            put("platform", "android")
            put("hostname", config.displayName)
            put("sampledAt", System.currentTimeMillis())
            put("interfaces", interfaces)
            put("routes", routes)
            put("dnsServers", jsonArr { dnsSet.forEach { put(it) } })
            put("dnsSearch", JSONArray())
            put("services", services)
            put("capabilities", jsonObj {
                put("backend", "android-connectivity")
                put("configureDns", false)
                put("configureIpv4", false)
            })
            putNullable("note", "Android 网络信息由系统 ConnectivityManager 与网卡接口采集（当前只读）。")
        }
    }
}
