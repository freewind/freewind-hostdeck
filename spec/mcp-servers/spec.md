# MCP Servers 模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中「MCP Servers」页（stdio 本机子进程与 Streamable HTTP 远程服务器配置、连接管理、能力浏览、工具试用与危险调用确认、调用记录与子进程日志）的唯一真实来源规范。

## 核心业务边界

- **设置库存储与历史保留**：服务器配置、最近能力快照（`capabilities_json` / `capabilities_fetched_at`）与调用记录（`mcp_call`）存入设置库 `settings.sqlite3`（WAL + `NORMAL`）；每台服务器保留最近 200 条调用记录；修改传输方式/命令/参数/地址时同步断开旧连接并清空旧能力快照；删除服务器在事务中级联清理 `mcp_call` 与 `mcp_server`。
- **配置与连接分离、停用禁连**：新增/编辑只写入配置，不会自动拉起子进程或发起网络请求；`enabled === false` 的服务器禁止连接（运行时 409 `disabled`）；连接失败归为业务态 `failed` 并保留可读错误及上次能力快照（页面标注「可能已过期」）。
- **连接前展示与前后端双重确认**：页面只读展示将执行的 `command + args` 或 `url`；工具 annotations 缺失 `destructiveHint` 时按 `true`（宁严勿松）处理；前端经 `DestructiveToolConfirmDialog` 确认，后端再校验 `acknowledgedRisk === true`（否则 409 拦截）。
- **防重复提交与结果未知语义**：同一调用在途时拒绝并发（409 `duplicate_call`），前端 `retry: false` 不重放；等待超时记为 `timeout-unknown`（结果未知），不提供自动重试按钮。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与数据库契约 | [storage.ts](src/storage.ts) | `settings.sqlite3` 中 `mcp_server` / `mcp_call` DDL、`timeout_seconds` 迁移补列、各类内容字节/条数/超时上限 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 契约 DTO、URL 位置解析、入参清洗与目标变更判定、Schema/Annotations 归一化、标准 `mcpServers` JSON 导入解析、表单校验 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | `McpServerStorePort`、`McpRuntimePort`（Stdio/HTTP 传输）、剪贴板与可观测审计事件 |
| 语义组件清单 | [components.ts](src/components.ts) | 22 个语义组件 ID、布局槽位、锚点与 shadcn `base-mira` / 项目组件落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [mcpServersMachine.ts](src/mcpServersMachine.ts) | 互斥弹窗（表单/删除/破坏性工具确认）、停用与忙碌保护、选态防悬空与 `timeout-unknown` 留痕 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveMcpServersView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/mcp-config-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces（`server-lifecycle-and-capabilities.spec.json` / `destructive-tool-and-timeout-unknown.spec.json`）、夹具与测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/mcp-servers/tsconfig.json --noEmit
pnpm exec vitest run spec/mcp-servers/tests
pnpm exec biome check spec/mcp-servers
```
