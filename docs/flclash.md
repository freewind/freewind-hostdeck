# FlClash 控制台与可复用规则集

本文说明 FlClash 模块的架构边界、控制接口自动发现、可复用规则集托管方式以及安全约束。行为与全链路边界唯一真源规范见 [`spec/flclash/spec.md`](../spec/flclash/spec.md)。

## 入口

| 入口 | 位置 |
| --- | --- |
| 页面 | 「FlClash」页（`FeatureKey = flclash`） |
| 深链 | `?feature=flclash`（分区参数 `flclashTab=status\|providers\|ruleSets\|routing\|resources`） |

## 环境变量

| 环境变量 | 作用 |
| --- | --- |
| `FLCLASH_DATA_DIR` | FlClash 应用数据目录，默认 `~/Library/Application Support/com.follow.clash` |
| `FLCLASH_RULE_SETS_DIR` | 本应用导出规则集 YAML 的目录，默认 `data/flclash/rule-sets` |
| `FLCLASH_CONTROLLER_URL` | 可选。显式指定回环控制接口（`http://127.0.0.1:<端口>` 或 `http://[::1]:<端口>`）；非回环或带凭据 URL 直接拒绝 |
| `FLCLASH_SECRET` | 可选。显式覆盖控制接口 secret；留空时自动从 `FLCLASH_DATA_DIR/config.yaml` 提取 |
| `FLCLASH_AUTO_DISCOVER` | 填 `0` 关闭从 `config.yaml` 自动发现，只认显式环境变量 |

## 控制接口自动发现与安全边界

1. 优先使用显式 `FLCLASH_CONTROLLER_URL`；否则只读解析 `config.yaml` 中的 `external-controller` 与 `secret`。
2. `external-controller` 为空时返回 `controller_disabled`，界面明确引导在 FlClash 设置中开启外部控制器。
3. 仅允许本机回环 HTTP 地址；`secret` 仅由服务端用于上游请求头，绝不写入日志或返回前端，运行时配置查看页会自动脱敏 `secret` 行。
4. 对 FlClash 宿主目录（`config.yaml`、`database.sqlite`、`profiles/*.yaml`、GEO 数据）一律**严格只读**，不修改 FlClash 私有库与偏好文件。

## 可复用规则集与跨订阅复用

- 规则集存储在 `settings.sqlite3` 的 `flclash_rule_sets` 表中，每条规则只存匹配条件（不写死出口组），保存时同步原子导出标准 Mihomo `classical` YAML 到 `data/flclash/rule-sets/<slug>.yaml`。
- **本机复用**：直接以 `type: file` 引用导出的本地 YAML，离线可用。
- **跨设备复用（手机 FlClash / 路由器 OpenClash）**：通过 `GET /api/flclash/rule-sets/:slug/yaml` 拉取，复用统一鉴权中间件（在 Mihomo `rule-providers` 中通过 `header.Authorization: ["Bearer <访问密码>"]` 传递，禁用 URL query 传凭据）。
- **合并进任意订阅**：在「规则集」页点击「导出脚本 / YAML」生成标准 FlClash `function main(config)` 覆写脚本，贴入 FlClash「脚本」页即可挂到任意机场订阅；同时支持从当前 `config.yaml`（按出口目标抽离）或历史 `clash_merge_config` 一键导入。

## GEO 数据库兼容

自动识别并兼容 FlClash 目录下的四份只读规则库：
- `GeoSite.dat` / `geosite.dat`
- `GeoIP.dat` / `geoip.dat`
- `GEOIP.metadb` / `geoip.metadb`（支持 MetaCubeX 多标签数组记录）及 `Country.mmdb` 回退
- `ASN.mmdb` / `GeoLite2-ASN.mmdb`
