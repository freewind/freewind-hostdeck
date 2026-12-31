import { describe, expect, it } from "vitest"
import {
  parseFail2banJailList,
  parseFail2banJailStatus,
  parseHysteria2ConfigSummary,
  parseJournaldConfig,
  parseJournaldUsage,
  parsePingSummary,
  parseSshdEffective,
  parseTcpSnmpStats,
  parseTcpTimeouts,
  parseWgConfigText,
  parseWgDump,
  parseXrayConfigSummary,
  parseXrayLogSummary,
} from "./parsers"
import { parseLinuxIpNeigh } from "./service"
import { buildWireguardTopology } from "./topology"

describe("wireguard parsers", () => {
  it("解析 wg 配置时提取备注与 AllowedIPs 且丢弃 PrivateKey", () => {
    const raw = `
[Interface]
Address = 10.100.0.1/24
ListenPort = 48173
PrivateKey = SUPER_SECRET_PRIVATE_KEY

# router (192.168.1.2)
[Peer]
PublicKey = PUB_ROUTER
AllowedIPs = 10.100.0.2/32, 192.168.1.0/24

# phone
[Peer]
PublicKey = PUB_PHONE
AllowedIPs = 10.100.0.4/32
`
    const parsed = parseWgConfigText(raw)
    expect(JSON.stringify(parsed)).not.toContain("SUPER_SECRET_PRIVATE_KEY")
    expect(parsed).toMatchInlineSnapshot(`
      {
        "address": "10.100.0.1/24",
        "listenPort": 48173,
        "peerAllowedIps": {
          "PUB_PHONE": [
            "10.100.0.4/32",
          ],
          "PUB_ROUTER": [
            "10.100.0.2/32",
            "192.168.1.0/24",
          ],
        },
        "peerLabels": {
          "PUB_PHONE": "phone",
          "PUB_ROUTER": "router (192.168.1.2)",
        },
      }
    `)
  })

  it("解析 wg show all dump 计算在线状态与流量", () => {
    const now = 1000
    const raw = [
      "wg0\tPRIV_IGNORED\tSERVER_PUB\t48173\toff",
      "wg0\tPEER_ONLINE\t(none)\t[240e::1]:51234\t10.100.0.2/32,192.168.1.0/24\t960\t1024\t2048\t25",
      "wg0\tPEER_OFFLINE\t(none)\t(none)\t10.100.0.3/32\t0\t0\t0\toff",
    ].join("\n")
    const parsed = parseWgDump(raw, now)
    expect(JSON.stringify(parsed)).not.toContain("PRIV_IGNORED")
    expect(parsed).toMatchInlineSnapshot(`
      [
        {
          "listenPort": 48173,
          "name": "wg0",
          "peers": [
            {
              "allowedIps": [
                "10.100.0.2/32",
                "192.168.1.0/24",
              ],
              "endpoint": "[240e::1]:51234",
              "handshakeAgeSec": 40,
              "latestHandshakeAt": 960,
              "online": true,
              "persistentKeepalive": 25,
              "publicKey": "PEER_ONLINE",
              "rxBytes": 1024,
              "txBytes": 2048,
            },
            {
              "allowedIps": [
                "10.100.0.3/32",
              ],
              "endpoint": null,
              "handshakeAgeSec": null,
              "latestHandshakeAt": null,
              "online": false,
              "persistentKeepalive": null,
              "publicKey": "PEER_OFFLINE",
              "rxBytes": 0,
              "txBytes": 0,
            },
          ],
          "publicKey": "SERVER_PUB",
        },
      ]
    `)
  })

  it("解析 Xray 配置摘要时严格脱敏敏感字段", () => {
    const raw = JSON.stringify({
      inbounds: [
        {
          tag: "vless-reality-v6",
          listen: "2602:f873:11:611:0:1:9557:a13d",
          port: 443,
          protocol: "vless",
          settings: { clients: [{ id: "SECRET_UUID" }] },
          streamSettings: {
            security: "reality",
            realitySettings: {
              serverNames: ["www.oracle.com"],
              privateKey: "SECRET_PRIVKEY",
              shortIds: ["SECRET_SHORT_ID"],
              minClientVer: "0.0.0",
            },
          },
        },
      ],
    })
    const parsed = parseXrayConfigSummary(raw)
    const serialized = JSON.stringify(parsed)
    expect(serialized).not.toContain("SECRET_UUID")
    expect(serialized).not.toContain("SECRET_PRIVKEY")
    expect(serialized).not.toContain("SECRET_SHORT_ID")
    expect(parsed).toMatchInlineSnapshot(`
      [
        {
          "listen": "2602:f873:11:611:0:1:9557:a13d",
          "minClientVer": "0.0.0",
          "port": 443,
          "protocol": "vless",
          "security": "reality",
          "serverNames": [
            "www.oracle.com",
          ],
          "tag": "vless-reality-v6",
        },
      ]
    `)
  })

  it("解析 fail2ban 列表、jail 详情、sshd -T 与 ping 输出", () => {
    expect(parseFail2banJailList("|- Jail list:\tsshd, custom-1")).toEqual([
      "sshd",
      "custom-1",
    ])
    expect(
      parseFail2banJailStatus(
        "sshd",
        [
          "Status for the jail: sshd",
          "|- Filter",
          "|  |- Currently failed:\t2",
          "|  |- Total failed:\t15",
          "`- Actions",
          "   |- Currently banned:\t1",
          "   |- Total banned:\t4",
          "   `- Banned IP list:\t193.3.23.253",
        ].join("\n")
      )
    ).toMatchInlineSnapshot(`
      {
        "bannedIps": [
          "193.3.23.253",
        ],
        "currentlyBanned": 1,
        "currentlyFailed": 2,
        "name": "sshd",
        "totalBanned": 4,
        "totalFailed": 15,
      }
    `)
    expect(
      parseSshdEffective(
        "addressfamily inet6\npermitrootlogin no\npasswordauthentication no\nmaxauthtries 3\nlogingracetime 30"
      )
    ).toMatchInlineSnapshot(`
      {
        "addressFamily": "inet6",
        "allowTcpForwarding": null,
        "available": true,
        "kbdInteractiveAuthentication": null,
        "loginGraceTime": 30,
        "maxAuthTries": 3,
        "passwordAuthentication": "no",
        "permitRootLogin": "no",
        "x11Forwarding": null,
      }
    `)
    expect(
      parsePingSummary(
        "3 packets transmitted, 3 received, 0% packet loss, time 2002ms\nrtt min/avg/max/mdev = 45.946/46.328/47.047/0.508 ms",
        "10.101.0.1"
      )
    ).toMatchInlineSnapshot(`
      {
        "avgMs": 46.328,
        "packetLossPercent": 0,
        "rawSummary": "3 packets transmitted, 3 received, 0% packet loss, time 2002ms | rtt min/avg/max/mdev = 45.946/46.328/47.047/0.508 ms",
        "reachable": true,
        "received": 3,
        "target": "10.101.0.1",
        "transmitted": 3,
      }
    `)
  })

  it("基于公钥自动匹配推导 WireGuard 拓扑与桥接网段", () => {
    const emptyBase = {
      sampledAt: 1000,
      platform: "linux",
      wireguardInstalled: true,
      sudoReadAvailable: true,
      ipForwardEnabled: true,
      unattendedUpgradesState: "active",
      xray: {
        installed: false,
        serviceState: "not_installed",
        version: null,
        inbounds: [],
      },
      fail2ban: { installed: false, serviceState: "not_installed", jails: [] },
      ssh: {
        available: false,
        addressFamily: null,
        permitRootLogin: null,
        passwordAuthentication: null,
        kbdInteractiveAuthentication: null,
        x11Forwarding: null,
        maxAuthTries: null,
        loginGraceTime: null,
        allowTcpForwarding: null,
      },
      nftables: {
        installed: false,
        serviceState: "not_installed",
        ruleset: null,
      },
      warnings: [],
    }

    const topology = buildWireguardTopology(
      [
        {
          id: "h1",
          name: "alpha",
          hostAddress: "10.0.0.1:51510",
          overview: {
            ...emptyBase,
            hostname: "alpha",
            interfaces: [
              {
                name: "wg0",
                serviceState: "active",
                address: "10.0.0.1/24",
                listenPort: 50000,
                publicKey: "PUB_ALPHA",
                peers: [
                  {
                    publicKey: "PUB_BETA",
                    label: "beta-note",
                    endpoint: "203.0.113.2:1234",
                    allowedIps: ["10.0.0.2/32", "192.168.50.0/24"],
                    latestHandshakeAt: 990,
                    handshakeAgeSec: 10,
                    online: true,
                    rxBytes: 100,
                    txBytes: 200,
                    persistentKeepalive: 25,
                  },
                  {
                    publicKey: "PUB_MOBILE",
                    label: "mobile-client",
                    endpoint: null,
                    allowedIps: ["10.0.0.3/32"],
                    latestHandshakeAt: null,
                    handshakeAgeSec: null,
                    online: false,
                    rxBytes: 0,
                    txBytes: 0,
                    persistentKeepalive: null,
                  },
                ],
              },
            ],
          },
        },
        {
          id: "h2",
          name: "beta",
          hostAddress: "10.0.0.2:51510",
          overview: {
            ...emptyBase,
            hostname: "beta",
            interfaces: [
              {
                name: "wg0",
                serviceState: "active",
                address: "10.0.0.2/24",
                listenPort: 40000,
                publicKey: "PUB_BETA",
                peers: [
                  {
                    publicKey: "PUB_ALPHA",
                    label: null,
                    endpoint: "203.0.113.1:50000",
                    allowedIps: ["10.0.0.0/24"],
                    latestHandshakeAt: 990,
                    handshakeAgeSec: 10,
                    online: true,
                    rxBytes: 200,
                    txBytes: 100,
                    persistentKeepalive: 25,
                  },
                ],
              },
            ],
          },
        },
      ],
      [],
      1000
    )

    expect(topology.subnets).toHaveLength(1)
    expect(topology.subnets[0]).toMatchInlineSnapshot(`
      {
        "cidr": "10.0.0.0/24",
        "hubAddress": "10.0.0.1/24",
        "hubDetected": true,
        "hubInterface": "wg0",
        "hubName": "alpha",
        "hubNodeId": "h1",
        "listenPort": 50000,
        "members": [
          {
            "allowedIps": [
              "10.0.0.2/32",
              "192.168.50.0/24",
            ],
            "bridgedCidrs": [
              "192.168.50.0/24",
            ],
            "endpoint": "203.0.113.2:1234",
            "handshakeAgeSec": 10,
            "kind": "host",
            "name": "beta",
            "nodeId": "h2",
            "online": true,
            "rxBytes": 100,
            "txBytes": 200,
            "wgIp": "10.0.0.2",
          },
          {
            "allowedIps": [
              "10.0.0.3/32",
            ],
            "bridgedCidrs": [],
            "endpoint": null,
            "handshakeAgeSec": null,
            "kind": "peer",
            "name": "mobile-client",
            "nodeId": "peer:PUB_MOBILE",
            "online": false,
            "rxBytes": 0,
            "txBytes": 0,
            "wgIp": "10.0.0.3",
          },
        ],
      }
    `)
  })

  it("仅探测到单个连向上游的客户端时不误标为中心", () => {
    const emptyBase = {
      sampledAt: 1000,
      platform: "linux",
      wireguardInstalled: true,
      sudoReadAvailable: true,
      ipForwardEnabled: true,
      unattendedUpgradesState: "active",
      xray: {
        installed: false,
        serviceState: "not_installed",
        version: null,
        inbounds: [],
      },
      fail2ban: { installed: false, serviceState: "not_installed", jails: [] },
      ssh: {
        available: false,
        addressFamily: null,
        permitRootLogin: null,
        passwordAuthentication: null,
        kbdInteractiveAuthentication: null,
        x11Forwarding: null,
        maxAuthTries: null,
        loginGraceTime: null,
        allowTcpForwarding: null,
      },
      nftables: {
        installed: false,
        serviceState: "not_installed",
        ruleset: null,
      },
      warnings: [],
    }

    const topology = buildWireguardTopology(
      [
        {
          id: "h-client",
          name: "client-only",
          hostAddress: "10.0.0.2:51510",
          overview: {
            ...emptyBase,
            hostname: "client-only",
            interfaces: [
              {
                name: "wg1",
                serviceState: "active",
                address: "10.0.1.2/24",
                listenPort: 47000,
                publicKey: "PUB_CLIENT",
                peers: [
                  {
                    publicKey: "PUB_UPSTREAM_MISSING",
                    label: "upstream",
                    endpoint: "203.0.113.9:48000",
                    allowedIps: ["10.0.1.0/24"],
                    latestHandshakeAt: 990,
                    handshakeAgeSec: 10,
                    online: true,
                    rxBytes: 10,
                    txBytes: 20,
                    persistentKeepalive: 25,
                  },
                ],
              },
            ],
          },
        },
      ],
      [],
      1000
    )

    expect(topology.subnets[0]?.hubDetected).toBe(false)
  })

  it("解析 Hysteria2 配置时严格脱敏 password 与 tls.key", () => {
    const raw = `
listen: "[2602:f873::1]:443"
tls:
  cert: /etc/hysteria/server.crt
  key: /etc/hysteria/server.key
auth:
  type: password
  password: "SUPER_SECRET_HY2_PASSWORD"
bandwidth:
  up: 200 mbps
  down: 200 mbps
ignoreClientBandwidth: false
quic:
  initStreamReceiveWindow: 8388608
  maxStreamReceiveWindow: 8388608
  initConnReceiveWindow: 20971520
  maxConnReceiveWindow: 20971520
masquerade:
  type: proxy
  proxy:
    url: https://www.oracle.com
    rewriteHost: true
`
    const parsed = parseHysteria2ConfigSummary(raw)
    expect(JSON.stringify(parsed)).not.toContain("SUPER_SECRET_HY2_PASSWORD")
    expect(JSON.stringify(parsed)).not.toContain("server.key")
    expect(parsed).toMatchInlineSnapshot(`
      {
        "bandwidthDown": "200 mbps",
        "bandwidthUp": "200 mbps",
        "ignoreClientBandwidth": false,
        "listen": "[2602:f873::1]:443",
        "masqueradeUrl": "https://www.oracle.com",
        "quicInitConnReceiveWindow": 20971520,
        "quicInitStreamReceiveWindow": 8388608,
        "quicMaxConnReceiveWindow": 20971520,
        "quicMaxStreamReceiveWindow": 8388608,
        "tlsCertPath": "/etc/hysteria/server.crt",
      }
    `)
  })

  it("解析 Xray 日志摘要、TCP 重传率、TCPTimeouts 与 journald 配置", () => {
    expect(
      parseXrayLogSummary(
        JSON.stringify({ log: { access: "none", loglevel: "warning" } })
      )
    ).toEqual({ accessLog: "none", logLevel: "warning" })

    const snmp = [
      "Tcp: RtoAlgorithm RtoMin RtoMax MaxConn ActiveOpens PassiveOpens AttemptFails EstabResets CurrEstab InSegs OutSegs RetransSegs InErrs OutRsts InCsumErrors",
      "Tcp: 1 200 120000 -1 10 20 1 2 3 1000 10000 762 0 0 0",
    ].join("\n")
    expect(parseTcpSnmpStats(snmp)).toEqual({
      tcpOutSegs: 10000,
      tcpRetransSegs: 762,
      tcpRetransPercent: 7.62,
    })

    const netstat = [
      "TcpExt: SyncookiesSent TCPTimeouts TCPLossProbes",
      "TcpExt: 0 114090 137026",
    ].join("\n")
    expect(parseTcpTimeouts(netstat)).toBe(114090)

    expect(
      parseJournaldConfig([
        "[Journal]\nSystemMaxUse=100M\nRuntimeMaxUse=50M\n",
        "[Journal]\nSystemMaxUse=500M\nMaxRetentionSec=14day\n",
      ])
    ).toEqual({
      systemMaxUse: "500M",
      runtimeMaxUse: "50M",
      maxRetentionSec: "14day",
    })

    expect(
      parseJournaldUsage(
        "Archived and active journals take up 96.0M in the file system."
      )
    ).toEqual({
      diskUsageText: "96.0M",
      diskUsageBytes: 100663296,
    })

    const ipNeighJson = JSON.stringify([
      { dst: "172.17.0.4", dev: "docker0", state: ["FAILED"] },
      { dst: "192.168.1.73", dev: "enp4s0", state: ["INCOMPLETE"] },
      {
        dst: "8.8.8.8",
        dev: "enp4s0",
        lladdr: "aa:bb:cc:dd:ee:ff",
        state: ["REACHABLE"],
      },
      {
        dst: "192.168.1.72",
        dev: "enp4s0",
        lladdr: "46:31:6B:F1:76:71",
        state: ["STALE"],
      },
      {
        dst: "192.168.1.72",
        dev: "enp4s0",
        lladdr: "46:31:6B:F1:76:71",
        state: ["REACHABLE"],
      },
    ])
    expect(parseLinuxIpNeigh(ipNeighJson)).toEqual([
      {
        ip: "192.168.1.72",
        mac: "46:31:6b:f1:76:71",
        interfaceName: "enp4s0",
        state: "STALE",
      },
    ])
  })
})
