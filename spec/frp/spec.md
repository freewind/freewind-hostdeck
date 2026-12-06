# FRP 内网穿透模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 FRP 内网穿透页面的唯一真实来源规范：定义 launchd plist 解析、TOML 配置文件读写与未建模字段保留策略、异步保存任务与 TCP 连通性探测边界、纯函数状态机及视图投影。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与文件边界 | [storage.ts](src/storage.ts) | launchd plist 唯一入口、TOML 覆盖与底稿保留规则、域级任务锁与无独立 SQLite 表声明 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | API DTO / 错误码、配置签名 `configSignature`、代理表单校验、筛选汇总、TOML 解析与保底序列化 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | launchd (`plutil`/`launchctl`/`ps`)、配置文件读写、TCP 探测、统一任务运行器、剪贴板与审计事件 |
| 语义组件清单 | [components.ts](src/components.ts) | 20 个语义组件 ID、布局槽位、锚点与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [frpMachine.ts](src/frpMachine.ts) | 草稿编辑、互斥弹窗、异步保存（200/202/未知结果）、放弃草稿失败保留、探测并发约束 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveFrpView(state)` 投影（含 `dirty` 与 `editProtected` 派生） |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/frpc-config-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、TOML 保底读写与校验夹具、随机事件流不变量测试 |

## 业务边界要点

1. **路径不信任前端**：`configPath`、`binaryPath`、`launchdLabel` 与运行态（`state` / `pid` / `startedAt`）全部由服务端从 `~/Library/LaunchAgents/com.pengli.frpc-xianyu.plist`、`launchctl`、`ps` 实时解析，保存入参仅接受 `serverAddr` / `serverPort` / `authMethod` / `authToken` 与 `proxies`。
2. **保存落盘与重载分离**：`PUT /api/frp/config` 经统一任务运行器（kind `frp_config_save`，目标锁 `frp:config`，幂等头 `x-task-request-id`）写回配置文件并保留原 TOML 中的未建模字段；写盘成功不代表 frpc 已重载生效，受理 `202` 也不代表已保存。
3. **草稿保护**：新增/修改/删除隧道只在前端本地草稿生效；放弃草稿必须重新读取磁盘配置，读取失败则保留当前草稿不丢数据。

## 验证命令

```bash
pnpm exec tsc -p spec/frp/tsconfig.json --noEmit
pnpm exec vitest run spec/frp/tests
pnpm exec biome check spec/frp
```
