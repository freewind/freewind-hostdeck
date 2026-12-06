# Tasks 模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 任务中心与后台长任务恢复机制的唯一真实来源规范：覆盖 `cache.sqlite3` 中 `task_record` 表结构、客户端 `localStorage` 待核实请求持久化、服务端 5 秒阈值切换（200/201 vs 202）、受控子进程执行器协议、PWA 前台/联网恢复核实、防重入与终态去重通知。

## 核心业务边界

- **先登记再执行**：服务端在开始副作用前写入 `task_record`（`status = 'running'`），通过 `lock_target` 部分唯一索引保证同锁并发互斥，通过 `request_id` + SHA-256 载荷指纹实现同标识幂等复用与异载荷 `409` 拒绝。
- **真实五态模型（无 `queued` / `cancelled` 库状态）**：任务记录仅包含 `running` / `done` / `partial` / `failed` / `unknown` 五种状态；并发上限（`TASK_MAX_CONCURRENCY = 4`）的排队发生在父进程 `worker-host` 内存中（库内已登记为 `running`）；关闭任务抽屉仅隐藏界面、不取消任务；服务关闭时中止子进程并标为 `unknown`。
- **终态只写一次**：进度更新与终态落库均约束 `WHERE id = ? AND status = 'running'`；服务启动仅在 `owner_pid` 确已退出（`ESRCH`）时标为 `unknown`，无法证明死亡的旧记录保守保留锁。
- **进度绝不伪造百分比**：`total` / `bytesTotal` 为 `null` 时展示不确定态进度条；「已运行 N 秒」仅作等待时长，不参与百分比推导。
- **先落本地再发写请求、结果未知不自动重发**：前端先持久化待核实 `requestId` 到 `localStorage` 再发起写请求；仅当确认执行前被拒（如离线未发送、400、409 `not_started` / `failed`）才移除，超时/断网/5xx/409 `unknown` 均保留记录、保持按钮 `busy` 并阻止 PWA 更新，等待恢复前台或联网后只读核实。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与数据库契约 | [storage.ts](src/storage.ts) | `cache.sqlite3` 的 `task_record` 表 DDL、升级迁移保护、裁剪策略、策略常量与客户端 `localStorage` 待核实结构 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 21 种任务种类与中文标签、5 态契约、作用域目标构造函数、HTTP 映射、执行前拒绝判定、进度推导与 Worker JSONL 协议 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | SQLite TaskStore、受控子进程 WorkerHost、数据库维护屏障、前端查询/持久化/完成回调/PWA 恢复与更新拦截 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 15 个语义组件 ID、布局槽位与 shadcn `base-mira` / `TaskCenter` / `TaskCard` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [tasksMachine.ts](src/tasksMachine.ts) | 任务抽屉 + 历史栈回退、写操作防重入、5s 阈值分流、离线停轮询、PWA 可见性/联网恢复与终态单次通知去重 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveTasksView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/task-records.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、库行/Worker 协议样本夹具、规则测试与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/tasks/tsconfig.json --noEmit
pnpm exec vitest run spec/tasks/tests
pnpm exec biome check spec/tasks
```
