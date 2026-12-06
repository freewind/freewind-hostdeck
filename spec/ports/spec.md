# 端口管理页（Ports）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中端口管理页（`ports`）的唯一真实来源规范：定义本机 TCP/UDP 套接字扫描与 PID 元信息关联接口、服务端终止前二次端口核验与防误杀（跳过自身与未占用目标端口的 PID）、两阶段筛选管线（套接字层过滤 → 按端口聚合 → 关键词搜索 → 快捷视图与暴露面筛选）、快捷视图实时计数、响应式筛选折叠与危险终止弹窗防重入规则，并通过纯函数状态机、视图派生与 JSON Traces 验证交互不变量。

## 持久化边界说明

端口管理页属于纯实时采集与即时进程信号控制模块，**没有 SQLite 表或落盘文件**；每次请求 `GET /api/ports/bindings` 实时执行 `/usr/sbin/lsof` 与 `/bin/ps` 采集并组装结果，因此本目录不包含 `src/storage.ts`。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 2 个 API 端点 DTO、常用端口识别表、暴露面判定、套接字聚合、两阶段过滤、视图计数、排序、终止结果汇总与 `lsof` 解析 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | macOS `lsof`/`ps` 采集命令契约（10 秒超时）、二次核验后发送 `SIGTERM`、剪贴板、返回键浮层栈与可观测埋点 |
| 语义组件清单 | [components.ts](src/components.ts) | 19 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [portsMachine.ts](src/portsMachine.ts) | `idle` / `confirming` / `submitting` 终止确认分表、失败保留上下文、防重入、筛选视图、展开选中与自动刷新控制 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `derivePortsView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/port-bindings-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、样本夹具、协议纯规则测试与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/ports/tsconfig.json --noEmit
pnpm exec vitest run spec/ports/tests
pnpm exec biome check spec/ports
```
