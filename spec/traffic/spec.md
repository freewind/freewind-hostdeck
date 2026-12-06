# 流量监控页（Traffic）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中流量监控页（`traffic`）的唯一真实来源规范：定义 SQLite 采样与增量快照持久化表结构、旧库幂等迁移、1 秒后台采样与 5 秒实时明细双频率策略、增量快照链（保存 / 合并 / 删除重算）、两级进程流量聚合与代理进程忽略过滤、以及危险动作二次确认与域级任务锁防重入规则，并通过纯函数状态机、视图派生与 JSON Traces 验证交互不变量。

## 实现边界说明（忠实反映现有实现）

- 实时头部展示的是整机最新采样周期的下载/上传速率（`downloadRate = bytesOut / intervalSeconds`，`uploadRate = bytesIn / intervalSeconds`）与当前选定范围的累计入/出流量；**当前实现不含网卡选择器、折线图表或配额阈值设置**，范围切换采用「实时」与历史「增量快照」区间列表（含 Shift 连续范围选择与多选模式）。
- 采样周期固定为 `1` 秒（仅读写 SQLite 采样表），而实时进程明细刷新周期固定为 `5` 秒（需调用 `ps` 与分批 `lsof`，单轮约 1 秒量级），两者频率分离，防止每秒触发 `lsof`。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与数据库契约 | [storage.ts](src/storage.ts) | `cache.sqlite3` 中 `traffic_samples`、`traffic_snapshots`、`traffic_snapshot_entries` DDL、索引、WAL Pragmas 与 `traffic.sqlite3` 幂等迁移 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 7 个 API 端点 DTO、双频率推导、代理进程过滤、汇总统计、两级分组排序、`nettop`/`ps`/`lsof` 解析、进程身份细分与终止结果分类 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | `/usr/bin/nettop`、`/bin/ps`、`/usr/sbin/lsof` 采样契约、域级长任务调度、进程信号发送、剪贴板、历史返回栈与审计埋点 |
| 语义组件清单 | [components.ts](src/components.ts) | 20 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [trafficMachine.ts](src/trafficMachine.ts) | `idle` / `confirming` / `submitting` 确认流分表、实时/快照选择与 Shift/多选范围、快照域锁防重入与进程终止 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveTrafficView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/traffic-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、样本夹具、SQLite 存储与协议规则测试、随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/traffic/tsconfig.json --noEmit
pnpm exec vitest run spec/traffic/tests
pnpm exec biome check spec/traffic
```
