# Caddy 网关模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 Caddy 网关页面的唯一真实来源规范：定义 `caddy_rule` / `caddy_apply` 数据库表结构、Caddyfile 受管区域解析/生成/原子替换规则、备份与六阶段应用管道（预检 → 校验 → 备份 → 原子写 → 平滑加载 → 运行配置核实）、历史版本恢复以及页面纯函数状态机。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与备份边界 | [storage.ts](src/storage.ts) | `caddy_rule` / `caddy_apply` DDL、宿主默认路径、受管标记、20 份备份保留与六阶段失败语义 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | API DTO / 错误码、`parseCaddyfile`、域名/路径/上游校验、路径重叠判定、受管片段生成/替换、指纹与四道写闸门 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | launchd/version/admin 探测、`caddy validate/reload` 命令、运行配置读取、备份原子写、SQLite Store 与任务运行器 |
| 语义组件清单 | [components.ts](src/components.ts) | 22 个语义组件 ID、布局槽位、锚点与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [caddyMachine.ts](src/caddyMachine.ts) | 三分区导航、离线全局禁写、互斥确认弹窗（停用/删除/应用/恢复）、202 后台任务与结果未知态 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveCaddyView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/caddyfile-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、Caddyfile 解析/生成/替换夹具、随机事件流不变量测试 |

## 业务边界要点

1. **数据库草稿 vs 真实配置文件**：新增/修改/启停/删除/导入规则只写 `caddy_rule` 表，不动 `Caddyfile`；只有「应用变更」和「恢复此版本」才经任务运行器（kind `caddy_config_apply`，锁 `caddy:config`）执行写盘与 `caddy reload`。
2. **四道安全闸门**：缺成对受管标记、存在无法识别的行、存在尚未接管的外部规则、或「从未应用且空库但受管区域已有规则」任一满足时，前端与后端同时拒绝应用（409）。
3. **失败与结果未知严格区分**：`caddy reload` 非 0 退出必须从备份自动还原文件并记 `failed`；`caddy reload` 超时/被信号终止不得还原文件且记 `unknown`；`GET /config/` 核实缺少任一启用目标时记 `failed` 且不留 `running_fingerprint`。

## 验证命令

```bash
pnpm exec tsc -p spec/caddy/tsconfig.json --noEmit
pnpm exec vitest run spec/caddy/tests
pnpm exec biome check spec/caddy
```
