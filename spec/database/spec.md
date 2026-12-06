# Database 模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中「数据库」页（通用 SQLite 数据浏览编辑 + 数据库备份与恢复）的唯一真实来源规范：定义双库与旁置文件存储契约、Worker 进程隔离边界、值语义与错误码纯规则、纯函数状态机与语言无关 JSON Traces。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与文件布局 | [storage.ts](src/storage.ts) | 设置库/缓存库边界、PRAGMA 约束、备份目录 `0700`/`0600`、`manifest.json` v1、`restore-plan.json` v1、容量与超时上限 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 五类 SQLite 值语义（int64 十进制串）、只读/列禁用原因、筛选/排序校验、备份文件名编解码、恢复状态转移、URL 导航解析 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | Query/Mutation/Validation 一次性子进程 Port、流式上传/下载传输 Port、启动前恢复屏障 Port、审计事件 |
| 语义组件清单 | [components.ts](src/components.ts) | 语义组件 ID、布局槽位、锚点关系与 shadcn `base-mira` / 项目组件映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [databaseMachine.ts](src/databaseMachine.ts) | 互斥弹窗、未保存草稿切表/换库阻断、结构签名过期校验、并发写锁、结果未知核实流、备份逐项删除与恢复计划编排 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveDatabaseView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/sqlite-values-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、契约夹具与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/database/tsconfig.json --noEmit
pnpm exec vitest run spec/database/tests
pnpm exec biome check spec/database
```
