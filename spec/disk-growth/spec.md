# 磁盘增长模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中磁盘增长页（`DiskGrowthPage`）的唯一真实来源规范：覆盖缓存库 `scan` / `entry` SQLite Schema 与增量回收、定时快照保留与手动只对比不落库、连续区间多选合并、分布图布局派生，以及纯函数状态机与语言无关 JSON Traces。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与扫描策略 | [storage.ts](src/storage.ts) | `cache.sqlite3` 表 DDL、`auto_vacuum=INCREMENTAL`、`KEEP_SNAPSHOTS=2`、折叠/剪枝目录集、`files:mutations` 废纸篓锁 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 契约 DTO、快照区间与基线推导、合并计划、分布图块布局计算、废纸篓路径边界校验 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | `fd + xargs stat` 扫描 Port、SQLite 存储 Port、访达/废纸篓 OS Port、任务提交 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 17 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [diskGrowthMachine.ts](src/diskGrowthMachine.ts) | 互斥危险确认弹窗、连续多选区间合并、视图切换联动排序、扫描完成后重置 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveDiskGrowthView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/snapshots-sample.json) / [tests/](tests/traces.test.ts) | JSON Traces、快照与子树夹具、协议校验与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/disk-growth/tsconfig.json --noEmit
pnpm exec vitest run spec/disk-growth/tests
pnpm exec biome check spec/disk-growth
```
