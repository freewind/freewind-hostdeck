/**
 * FlClash / Mihomo 配置参考示例（仅用于读懂常见字段，不参与运行）。
 */
export const SAMPLE_FLCLASH_CONFIG = `# ============================================================
# FlClash / Mihomo 配置参考（字段精简、附中文说明）
# 说明：这份示例只用于查字段含义；你机器真正生效的配置请看「运行时配置」。
# ============================================================

# ---------- 一、基础入站与控制接口 ----------
mixed-port: 7890
allow-lan: false
mode: rule                      # rule 按规则分流 / global 全局代理 / direct 全部直连
log-level: error
ipv6: false
unified-delay: true
tcp-concurrent: true
find-process-mode: always

# 外部控制器：在 FlClash 设置里开启后自动写入 config.yaml（带随机 secret）
external-controller: "127.0.0.1:9090"
secret: "<由 FlClash 自动生成>"

# ---------- 二、TUN 虚拟网卡 ----------
tun:
  enable: true
  device: "FlClash"
  stack: "mixed"                # system / gvisor / mixed
  auto-route: true
  auto-detect-interface: true
  dns-hijack:
    - "any:53"

# ---------- 三、多机场聚合（proxy-providers + use/filter） ----------
# FlClash v0.9+ 原生支持把多个订阅同时挂为 proxy-providers，
# 再在 proxy-groups 里用 use + filter 按地区或用途动态筛选，不再需要手工拼单文件。
proxy-providers:
  机场A:
    type: file
    path: "./profiles/airport-a.yaml"
  机场B:
    type: file
    path: "./profiles/airport-b.yaml"

proxy-groups:
  - name: "AI美国"
    type: url-test
    use: ["机场A"]
    filter: "(?i)🇺🇸|美国|美西|美东|united states|\\\\bus\\\\b"
    url: "https://www.gstatic.com/generate_204"
    interval: 300
    tolerance: 100
  - name: "自动选择"
    type: url-test
    use: ["机场A", "机场B"]
    url: "https://www.gstatic.com/generate_204"
    interval: 600
    tolerance: 50

# ---------- 四、可复用规则集（rule-providers + RULE-SET） ----------
# 规则集只放匹配条件、不写死出口；在不同配置或手机/路由器里通过 RULE-SET 绑定出口。
rule-providers:
  ai-us:
    type: file                  # 本机推荐 file（离线可用）；手机/路由器可用 http + Authorization header
    behavior: classical
    format: yaml
    path: "/path/to/data/flclash/rule-sets/ai-us.yaml"

# ---------- 五、DNS 与 GEO ----------
geox-url:
  mmdb: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip.metadb"
  asn: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/GeoLite2-ASN.mmdb"
  geoip: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip.dat"
  geosite: "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat"

dns:
  enable: true
  enhanced-mode: fake-ip
  nameserver:
    - "https://doh.pub/dns-query"
    - "https://dns.alidns.com/dns-query"

# ---------- 六、分流规则（自上而下首条命中即停） ----------
rules:
  - "RULE-SET,ai-us,AI美国"
  - "GEOIP,CN,DIRECT"
  - "MATCH,自动选择"
`
