# 工程与平台备注

## 1. 本机实测的 FlClash v0.9.5 布局

- 数据目录：`~/Library/Application Support/com.follow.clash/`
- 运行时配置：`config.yaml`（含 `external-controller`、`secret`、`proxy-providers`、`proxy-groups`、`rules`、`tun`、`dns`、`mitm`）
- 宿主数据库：`database.sqlite`（Drift SQLite，本应用必须 `readOnly: true` 打开，严禁写入）
- 订阅原始文件：`profiles/<id>.yaml`
- GEO 数据库：`GeoSite.dat`、`GeoIP.dat`、`GEOIP.metadb`、`ASN.mmdb`

## 2. 关键坑与边界

1. **`GEOIP.metadb` 记录格式**：MetaCubeX 的 `GEOIP.metadb` 虽采用 MaxMind DB 二叉树编码，但数据段节点是 `string` 或 `string[]`（多标签分类），不是标准 MaxMind 的 `{ country: { iso_code } }`。`extractGeoIpDbLabels` 同时兼容两种格式。
2. **`secret` 绝不外泄**：服务端从 `config.yaml` 自动读取 `secret` 仅用于向回环地址发送 `Authorization: Bearer`，前端查看运行时配置时必须脱敏替换。
3. **HTTP 规则集鉴权**：复用应用统一的 `Authorization: Bearer <访问密码>` 中间件（Mihomo `rule-providers` 原生支持 `header` 字段），禁止通过 URL query 传递密码；本机 FlClash 优先推荐 `type: file` 直接读取导出的本地 YAML，离线亦可用。
4. **工具链约束**：本规范全部使用 `type`、无 `interface`、无 `enum`、无默认导出，并遵循仓库根 `biome.json` 的格式与规则。
