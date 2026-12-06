# 进程管理页（Processes）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中进程管理页（`processes`）的唯一真实来源规范：定义本机全量进程采集与结束进程接口、受保护进程边界、范围筛选与搜索规则、表格列排序、资源详情折叠、多选批量操作、详情抽屉父子导航以及危险终止确认防重入行为，并通过纯函数状态机、视图派生与 JSON Traces 验证交互不变量。

## 持久化边界说明

进程管理页属于纯实时采集与即时进程信号控制模块，**没有 SQLite 表或落盘文件**；后端仅维护进程内短 TTL 内存缓存（全量进程 `1500ms`、线程数 `5000ms`、监听端口 `5000ms`），因此本目录不包含 `src/storage.ts`。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | `GET /api/processes` 与 `POST /api/processes/kill` DTO、受保护 PID 规则、`ps` 状态/归属/时长解析、范围过滤、关键词搜索、排序与终止结果汇总 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | macOS `ps`/`lsof` 采集命令契约、`SIGTERM`/`SIGKILL` 信号发送、剪贴板、返回键浮层栈与可观测埋点 |
| 语义组件清单 | [components.ts](src/components.ts) | 18 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [processesMachine.ts](src/processesMachine.ts) | `idle` / `confirming` / `submitting` 终止流分表、防重入、筛选排序勾选、详情抽屉与自动刷新控制 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveProcessesView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/process-list-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、样本夹具、随机事件流不变量测试与纯规则单元测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/processes/tsconfig.json --noEmit
pnpm exec vitest run spec/processes/tests
pnpm exec biome check spec/processes
```
