export type RouteGlossaryCategory =
  | "internal"
  | "domestic"
  | "international"
  | "ix"
  | "concept"

export type RouteGlossaryEntry = {
  id: string
  category: RouteGlossaryCategory
  title: string
  shortLabel: string
  asn?: string
  summary: string
  detail: string
  quality?: "premium" | "optimized" | "standard" | "neutral"
}

export const ROUTE_GLOSSARY_CATEGORY_LABELS: Record<
  RouteGlossaryCategory,
  string
> = {
  internal: "内网与隧道",
  domestic: "国内骨干网",
  international: "国际骨干网",
  ix: "交换中心 (IX)",
  concept: "核心概念",
}

/**
 * 线路百科词条（前后端共用唯一来源）。
 * 面向不熟悉网络术语的用户，用大白话解释 AS 号、骨干网级别与常见探测现象。
 */
export const ROUTE_GLOSSARY: readonly RouteGlossaryEntry[] = [
  // ---- 内网与隧道 ----
  {
    id: "lan-private",
    category: "internal",
    title: "局域网私有网段 (LAN)",
    shortLabel: "局域网",
    summary: "只在家里或公司内部使用的地址（如 192.168.x.x、10.x.x.x）。",
    detail:
      "这些地址不会直接暴露在互联网上，数据包不出路由器时延迟通常不到 1~5 ms。如果访问家里其他设备却延迟几十毫秒，说明可能走了中转或 WireGuard 隧道。",
    quality: "neutral",
  },
  {
    id: "wireguard-tunnel",
    category: "internal",
    title: "虚拟隧道 / CGNAT (100.64.x / WG)",
    shortLabel: "隧道/组网",
    summary:
      "加密隧道网卡或运营商大内网地址段，常见于 WireGuard、Tailscale 或家庭宽带。",
    detail:
      "100.64.0.0/10 是运营商共享大内网（CGNAT），也常被 Tailscale/组网软件复用。如果出现 10.100.x.x 等网段，通常是你在走自己的 WireGuard 加密隧道跨机访问。",
    quality: "neutral",
  },
  {
    id: "loopback",
    category: "internal",
    title: "本机回环 / 链路本地地址",
    shortLabel: "本机/链路",
    summary: "127.x.x.x 或 169.254.x.x / fe80::，不离开本机或直连网线。",
    detail:
      "回环地址代表本机自己和自己通信；链路本地地址（fe80:: / 169.254.x.x）只在直连网卡或同一二层局域网内有效，不会被路由器转发到外网。",
    quality: "neutral",
  },
  // ---- 国内骨干网 ----
  {
    id: "ct-163",
    category: "domestic",
    title: "中国电信 163 骨干网",
    shortLabel: "电信 163",
    asn: "AS4134",
    summary: "电信最普及的普通民用国际出口（路由里常出现 202.97.*）。",
    detail:
      "覆盖面最广、成本最低，平时表现尚可，但晚上 20:00–23:00 高峰期国际出口拥堵明显，容易丢包和延迟飙升。",
    quality: "standard",
  },
  {
    id: "ct-cn2-gt",
    category: "domestic",
    title: "中国电信 CN2 GT",
    shortLabel: "电信 CN2 GT",
    asn: "AS4809",
    summary: "电信半程精品线：国内省网走 163，出海段才进 59.43.*（CN2）。",
    detail:
      "比纯 163 好一些，但因为国内到国际出口这一段仍和普通民用流量挤在一起，晚高峰偶尔也会变慢。路由特征是同时出现 202.97.* 和 59.43.*。",
    quality: "optimized",
  },
  {
    id: "ct-cn2-gia",
    category: "domestic",
    title: "中国电信 CN2 GIA",
    shortLabel: "电信 CN2 GIA",
    asn: "AS4809",
    summary: "电信顶级精品线：全程走 59.43.* 独立高速通道。",
    detail:
      "负载低、抖动小、晚高峰依然很稳，是目前国内访问海外最贵也最稳的线路之一。路由里从进入电信骨干起基本全程都是 59.43.*，不混入 202.97.*。",
    quality: "premium",
  },
  {
    id: "cu-4837",
    category: "domestic",
    title: "中国联通 169 / 4837",
    shortLabel: "联通 4837",
    asn: "AS4837",
    summary: "联通普通骨干网（常见 219.158.*），性价比口碑一直不错。",
    detail:
      "虽然是普通民用线，但近年扩容较充足，很多美西/欧洲方向在非极端高峰下表现稳定，常作为经济型优化线路卖点。",
    quality: "optimized",
  },
  {
    id: "cu-9929",
    category: "domestic",
    title: "中国联通 9929 / A网",
    shortLabel: "联通 9929",
    asn: "AS9929",
    summary: "联通政企精品网（常见 218.105.* / 210.51.*），对标电信 CN2 GIA。",
    detail:
      "用户量少、带宽富裕，晚高峰极少拥堵，去欧洲、美西和日韩都表现非常出色。",
    quality: "premium",
  },
  {
    id: "cm-cmi",
    category: "domestic",
    title: "中国移动国际 CMI",
    shortLabel: "移动 CMI",
    asn: "AS58453",
    summary: "移动的国际出口与海外骨干（常见 223.120.*），亚太表现尤其好。",
    detail:
      "去香港、新加坡、日本等亚太节点通常很快，但晚高峰部分欧美线路可能会出现抖动或绕路。",
    quality: "optimized",
  },
  {
    id: "cm-cmin2",
    category: "domestic",
    title: "中国移动精品 CMIN2",
    shortLabel: "移动 CMIN2",
    asn: "AS58807",
    summary: "移动新一代高端精品线，对标电信 CN2 GIA 和联通 9929。",
    detail:
      "专门为低延迟、高稳定跨境业务打造，路由特征是 AS58807（常见 223.120.* / 120.241.*），价格更高但晚高峰非常坚挺。",
    quality: "premium",
  },
  {
    id: "cm-domestic",
    category: "domestic",
    title: "中国移动国内骨干",
    shortLabel: "移动骨干",
    asn: "AS9808",
    summary: "中国移动国内省际骨干网，出海前先交接给 CMI 或 CMIN2。",
    detail:
      "正常国内段延迟低，出现 AS58453 或 AS58807 就说明数据包已经到达移动的国际出口。",
    quality: "standard",
  },
  {
    id: "cernet",
    category: "domestic",
    title: "中国教育和科研计算机网 (CERNET)",
    shortLabel: "教育网",
    asn: "AS4538",
    summary: "高校和科研机构专用骨干网，有独立的国际出口。",
    detail:
      "和三大运营商是平行体系，国内互访高校极快，但访问普通商业宽带时有时需要绕行互联互通点。",
    quality: "neutral",
  },
  // ---- 国际骨干网 ----
  {
    id: "intl-ntt",
    category: "international",
    title: "NTT Communications",
    shortLabel: "国际 NTT",
    asn: "AS2914",
    summary: "日本电信巨头旗下的全球一级骨干（Tier 1），亚太与跨太平洋主力。",
    detail:
      "覆盖面极广，但晚高峰回国或与电信 163 互联时常出现丢包波动；去日本本土和欧美之间通常很稳。",
    quality: "standard",
  },
  {
    id: "intl-pccw",
    category: "international",
    title: "PCCW Global (电讯盈科)",
    shortLabel: "香港 PCCW",
    asn: "AS3491",
    summary: "香港老牌国际运营商，亚太方向与全球互联能力强。",
    detail:
      "在香港和东南亚地位很高，不少香港服务器和移动/联通方向都会经过 PCCW，部分线路晚高峰电信直连会拥堵。",
    quality: "optimized",
  },
  {
    id: "intl-arelion",
    category: "international",
    title: "Arelion (原 Telia)",
    shortLabel: "欧洲 Arelion",
    asn: "AS1299",
    summary: "全球体量最大的 Tier 1 骨干之一，欧美之间非常快。",
    detail:
      "过去叫 Telia Carrier，在欧洲几乎是必经高速；如果你在国内访问欧洲看到 AS1299，说明已经顺利接入欧洲主力骨干。",
    quality: "optimized",
  },
  {
    id: "intl-cogent",
    category: "international",
    title: "Cogent Communications",
    shortLabel: "国际 Cogent",
    asn: "AS174",
    summary: "著名的廉价大容量 Tier 1 骨干，欧美机房广泛采用。",
    detail:
      "价格便宜、带宽大，但和中国大陆普通宽带互联质量一般，晚高峰容易抖动。",
    quality: "standard",
  },
  {
    id: "intl-lumen",
    category: "international",
    title: "Lumen (原 Level 3)",
    shortLabel: "国际 Lumen",
    asn: "AS3356",
    summary: "北美与全球核心 Tier 1 骨干，承载大量跨洋流量。",
    detail: "前身是大名鼎鼎的 Level 3，连接欧美各大云厂和 ISP 的主力干道。",
    quality: "optimized",
  },
  {
    id: "intl-gtt",
    category: "international",
    title: "GTT Communications",
    shortLabel: "国际 GTT",
    asn: "AS3257",
    summary: "跨大西洋和欧美主干 Tier 1 运营商，常出现在国际中转段。",
    detail: "欧美之间连接质量很好，中国大陆方向通常需要经由其他出口接驳。",
    quality: "standard",
  },
  {
    id: "intl-he",
    category: "international",
    title: "Hurricane Electric (HE)",
    shortLabel: "国际 HE",
    asn: "AS6939",
    summary: "全球互联网络数最多的 IPv6 巨头，也提供便宜的国际传输。",
    detail:
      "在 IPv6 领域地位极高，很多免费的 IPv6 隧道就是它提供的；和中国三网互联时高峰延迟波动较大。",
    quality: "standard",
  },
  {
    id: "intl-tata",
    category: "international",
    title: "Tata Communications",
    shortLabel: "国际 Tata",
    asn: "AS6453",
    summary: "拥有庞大的全球自有海缆网络，在新加坡/印度/亚欧方向很强。",
    detail: "亚太至欧洲方向常见的一级骨干。",
    quality: "standard",
  },
  {
    id: "intl-softbank",
    category: "international",
    title: "SoftBank / BBTEC (日本软银)",
    shortLabel: "日本软银",
    asn: "AS17676",
    summary: "日本主流宽带与国际出口，对国内联通方向口碑极好。",
    detail:
      "很多人买日本 VPS 会专挑软银线，尤其是联通用户白天和多数晚上延迟都很低。",
    quality: "optimized",
  },
  {
    id: "intl-iij",
    category: "international",
    title: "IIJ (Internet Initiative Japan)",
    shortLabel: "日本 IIJ",
    asn: "AS2497",
    summary: "日本老牌优质商业运营商，对国内三网相对均衡。",
    detail: "相比纯 NTT，IIJ 在日本方向的整体稳定性和均衡度通常更好。",
    quality: "optimized",
  },
  {
    id: "intl-cloudflare",
    category: "international",
    title: "Cloudflare 边缘网络",
    shortLabel: "Cloudflare",
    asn: "AS13335",
    summary: "全球最大的 CDN 与任播（Anycast）网络之一。",
    detail:
      "同样访问 1.1.1.1，不同地区不同运营商会被自动导向距离或成本最近的节点，所以它可能落到香港、日本，也可能被绕去美西。",
    quality: "neutral",
  },
  {
    id: "intl-google",
    category: "international",
    title: "Google 全球骨干网",
    shortLabel: "Google",
    asn: "AS15169",
    summary: "Google 自建的海底光缆与全球边缘节点（如 8.8.8.8）。",
    detail:
      "数据包一旦进入 AS15169，后续大部分路程都跑在 Google 自己的私有高速光纤里，不再经过普通公网拥堵段。",
    quality: "premium",
  },
  // ---- IX 交换中心 ----
  {
    id: "ix-hub",
    category: "ix",
    title: "互联网交换中心 (IX / IXP)",
    shortLabel: "IX 交换中心",
    summary: "运营商与大厂面对面“免费换流量”的大集市。",
    detail:
      "常见如香港 HKIX、日本 JPIX/BBIX、新加坡 SGIX、法兰克福 DE-CIX。经过 IX 通常意味着两家网络直接握手，少绕一圈中间商。",
    quality: "optimized",
  },
  // ---- 核心概念 ----
  {
    id: "hop-ttl",
    category: "concept",
    title: "跳 (Hop) 与 TTL",
    shortLabel: "跳 / TTL",
    summary: "数据包每经过 1 个路由器就是 1 跳；TTL 是防绕圈的计数器。",
    detail:
      "Trace 工具故意把 TTL 从 1、2、3 慢慢加起，让沿途每个路由器因 TTL 归零而回复超时消息，从而逐站把地址“问”出来。跳数多不一定慢，地理位置和是否绕路更关键。",
    quality: "neutral",
  },
  {
    id: "icmp-ratelimit",
    category: "concept",
    title: "ICMP 限速（假丢包）",
    shortLabel: "假丢包",
    summary: "中间某一跳丢包率很高甚至显示 * * *，但终点却完全正常。",
    detail:
      "很多骨干网路由器为了省 CPU，会故意不回复或限量回复探测包。判断线路好坏主要看“最后一跳（终点）”及后面连续多跳是否一起丢包/变慢。",
    quality: "neutral",
  },
  {
    id: "detour",
    category: "concept",
    title: "绕路（例如绕美 / 绕欧）",
    shortLabel: "绕路",
    summary: "物理距离很近的两个地方，数据包却先飞到另一个大洲再折返。",
    detail:
      "比如从国内去日本或新加坡却先跳到了美国（延迟从 50ms 飙升到 180ms+），通常是运营商之间没有直连互联或为了省成本走绕行路由。",
    quality: "neutral",
  },
  {
    id: "asymmetric-route",
    category: "concept",
    title: "去程与回程（不对称路由）",
    shortLabel: "去程/回程",
    summary: "你发过去叫去程，对方发回来叫回程，两条路经常完全不一样。",
    detail:
      "很多海外服务器只给好回程（比如三网回程 CN2 GIA / 9929），因为下载和网页响应主要吃回程带宽。想看真实回程，必须从对端主机反过来测你（HostDeck 的双向互测就是干这个的）。",
    quality: "neutral",
  },
  {
    id: "ecmp",
    category: "concept",
    title: "多路径负载均衡 (ECMP)",
    shortLabel: "多路径",
    summary: "同一跳出现多个不同 IP，说明运营商开了多条并行通道分摊流量。",
    detail:
      "看到同一跳列着 2~3 个 IP 是正常现象，不代表线路坏了；不同端口或协议的流量可能会走其中某一条。",
    quality: "neutral",
  },
  {
    id: "mtr-jitter",
    category: "concept",
    title: "MTR 与抖动 (Jitter)",
    shortLabel: "MTR / 抖动",
    summary: "MTR 连续发多轮包；抖动反映延迟忽快忽慢的程度。",
    detail:
      "单次 Trace 只是抓拍；MTR 能看出晚高峰是否偶发丢包或抖动。如果平均延迟 50ms 但最大冲到 300ms，说明线路不稳定（游戏、语音、SSH 会明显卡顿）。",
    quality: "neutral",
  },
] as const

const GLOSSARY_BY_ID = new Map<string, RouteGlossaryEntry>(
  ROUTE_GLOSSARY.map((item) => [item.id, item])
)

export const getRouteGlossaryEntry = (
  id: string
): RouteGlossaryEntry | undefined => GLOSSARY_BY_ID.get(id)

export type RouteLineTag = {
  label: string
  glossaryId: string
  quality: "premium" | "optimized" | "standard" | "neutral"
}

/** 识别 IPv4 是否为私网/内网/回环/CGNAT/链路本地地址（绝不发往外部查询接口）。 */
export const classifySpecialIp = (
  ip: string
): {
  scope: "loopback" | "lan" | "tunnel" | "link-local" | "public"
  label: string
  glossaryId: string
} => {
  const clean = ip.trim().toLowerCase()
  if (!clean) {
    return { scope: "public", label: "未知", glossaryId: "hop-ttl" }
  }
  if (clean.includes(":")) {
    if (clean === "::1") {
      return { scope: "loopback", label: "本机回环", glossaryId: "loopback" }
    }
    if (
      clean.startsWith("fe80:") ||
      clean.startsWith("fe8") ||
      clean.startsWith("fe9") ||
      clean.startsWith("fea") ||
      clean.startsWith("feb")
    ) {
      return {
        scope: "link-local",
        label: "链路本地 IPv6",
        glossaryId: "loopback",
      }
    }
    if (clean.startsWith("fc") || clean.startsWith("fd")) {
      return {
        scope: "tunnel",
        label: "私有/隧道 IPv6",
        glossaryId: "wireguard-tunnel",
      }
    }
    return { scope: "public", label: "公网 IPv6", glossaryId: "hop-ttl" }
  }

  const parts = clean.split(".").map((part) => Number.parseInt(part, 10))
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return { scope: "public", label: "公网", glossaryId: "hop-ttl" }
  }
  const a = parts[0] ?? 0
  const b = parts[1] ?? 0
  if (a === 127) {
    return { scope: "loopback", label: "本机回环", glossaryId: "loopback" }
  }
  if (a === 169 && b === 254) {
    return {
      scope: "link-local",
      label: "链路本地",
      glossaryId: "loopback",
    }
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return {
      scope: "tunnel",
      label: "CGNAT / 虚拟组网",
      glossaryId: "wireguard-tunnel",
    }
  }
  if (a === 10) {
    return {
      scope: "lan",
      label: b >= 100 ? "内网 / 隧道 (10.x)" : "局域网 (10.x)",
      glossaryId: b >= 100 ? "wireguard-tunnel" : "lan-private",
    }
  }
  if (a === 192 && b === 168) {
    return { scope: "lan", label: "局域网", glossaryId: "lan-private" }
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return { scope: "lan", label: "局域网 / 容器网", glossaryId: "lan-private" }
  }
  return { scope: "public", label: "公网", glossaryId: "hop-ttl" }
}

/** 结合 IP 前缀、ASN 与运营商名称为单跳生成直观中文标签与关联词条。 */
export const detectLineTagFromHop = (input: {
  ip: string | null
  asn: string | null
  org: string | null
  hostLabel?: string | null
}): RouteLineTag | null => {
  if (input.hostLabel) {
    return {
      label: `HostDeck · ${input.hostLabel}`,
      glossaryId: "lan-private",
      quality: "neutral",
    }
  }
  const ip = input.ip?.trim() ?? ""
  if (ip) {
    const special = classifySpecialIp(ip)
    if (special.scope !== "public") {
      return {
        label: special.label,
        glossaryId: special.glossaryId,
        quality: "neutral",
      }
    }
    // 典型国内运营商核心 IP 段优先匹配（比单纯 ASN 更能区分 CN2 GIA / 9929）
    if (ip.startsWith("59.43.")) {
      return {
        label: "电信 CN2",
        glossaryId: "ct-cn2-gia",
        quality: "premium",
      }
    }
    if (ip.startsWith("202.97.")) {
      return {
        label: "电信 163",
        glossaryId: "ct-163",
        quality: "standard",
      }
    }
    if (ip.startsWith("218.105.") || ip.startsWith("210.51.")) {
      return {
        label: "联通 9929",
        glossaryId: "cu-9929",
        quality: "premium",
      }
    }
    if (ip.startsWith("219.158.")) {
      return {
        label: "联通 4837",
        glossaryId: "cu-4837",
        quality: "optimized",
      }
    }
  }

  const asn = (input.asn ?? "").toUpperCase().trim()
  const org = (input.org ?? "").toLowerCase()

  if (
    asn === "AS4809" ||
    org.includes("cn2") ||
    org.includes("chinatelecom-global")
  ) {
    return { label: "电信 CN2", glossaryId: "ct-cn2-gia", quality: "premium" }
  }
  if (asn === "AS4134" || org.includes("chinanet")) {
    return { label: "电信 163", glossaryId: "ct-163", quality: "standard" }
  }
  if (asn === "AS9929" || asn === "AS10099") {
    return { label: "联通 9929", glossaryId: "cu-9929", quality: "premium" }
  }
  if (asn === "AS4837" || org.includes("china169")) {
    return { label: "联通 4837", glossaryId: "cu-4837", quality: "optimized" }
  }
  if (asn === "AS58807" || org.includes("cmin2")) {
    return { label: "移动 CMIN2", glossaryId: "cm-cmin2", quality: "premium" }
  }
  if (
    asn === "AS58453" ||
    org.includes("cmi") ||
    org.includes("china mobile international")
  ) {
    return { label: "移动 CMI", glossaryId: "cm-cmi", quality: "optimized" }
  }
  if (asn === "AS9808" || org.includes("china mobile")) {
    return { label: "移动骨干", glossaryId: "cm-domestic", quality: "standard" }
  }
  if (asn === "AS4538" || org.includes("cernet")) {
    return { label: "教育网", glossaryId: "cernet", quality: "neutral" }
  }
  if (asn === "AS2914" || org.includes("ntt")) {
    return { label: "国际 NTT", glossaryId: "intl-ntt", quality: "standard" }
  }
  if (asn === "AS3491" || org.includes("pccw")) {
    return { label: "香港 PCCW", glossaryId: "intl-pccw", quality: "optimized" }
  }
  if (asn === "AS1299" || org.includes("arelion") || org.includes("telia")) {
    return {
      label: "欧洲 Arelion",
      glossaryId: "intl-arelion",
      quality: "optimized",
    }
  }
  if (asn === "AS174" || org.includes("cogent")) {
    return {
      label: "国际 Cogent",
      glossaryId: "intl-cogent",
      quality: "standard",
    }
  }
  if (asn === "AS3356" || org.includes("lumen") || org.includes("level 3")) {
    return {
      label: "国际 Lumen",
      glossaryId: "intl-lumen",
      quality: "optimized",
    }
  }
  if (asn === "AS3257" || org.includes("gtt")) {
    return { label: "国际 GTT", glossaryId: "intl-gtt", quality: "standard" }
  }
  if (asn === "AS6939" || org.includes("hurricane")) {
    return { label: "国际 HE", glossaryId: "intl-he", quality: "standard" }
  }
  if (asn === "AS6453" || org.includes("tata")) {
    return { label: "国际 Tata", glossaryId: "intl-tata", quality: "standard" }
  }
  if (asn === "AS17676" || org.includes("softbank") || org.includes("bbtec")) {
    return {
      label: "日本软银",
      glossaryId: "intl-softbank",
      quality: "optimized",
    }
  }
  if (asn === "AS2497" || org.includes("iij")) {
    return { label: "日本 IIJ", glossaryId: "intl-iij", quality: "optimized" }
  }
  if (asn === "AS13335" || org.includes("cloudflare")) {
    return {
      label: "Cloudflare",
      glossaryId: "intl-cloudflare",
      quality: "neutral",
    }
  }
  if (asn === "AS15169" || org.includes("google")) {
    return { label: "Google", glossaryId: "intl-google", quality: "premium" }
  }
  if (
    org.includes("hkix") ||
    org.includes("jpix") ||
    org.includes("bbix") ||
    org.includes("de-cix") ||
    org.includes("sgix") ||
    org.includes("ams-ix") ||
    org.includes("equinix ix")
  ) {
    return { label: "IX 交换中心", glossaryId: "ix-hub", quality: "optimized" }
  }
  return null
}

/** 根据国家代码判断是否属于亚太近程区域（用于粗略判断“绕美/绕欧”）。 */
export const isAsiaPacificCountry = (
  code: string | null | undefined
): boolean => {
  if (!code) return false
  return new Set([
    "CN",
    "HK",
    "MO",
    "TW",
    "JP",
    "KR",
    "SG",
    "MY",
    "TH",
    "VN",
    "PH",
  ]).has(code.toUpperCase())
}
