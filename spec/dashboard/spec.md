# 概览页（Dashboard）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中概览页（`overview`）的唯一真实来源规范：定义本机实时指标采集接口、轮询间隔与暂停策略、内存压力判定、Top 进程排序与端口摘要截断规则，并通过纯函数状态机、视图派生与 JSON Traces 验证交互不变量。

## 持久化边界说明

概览页属于纯实时采集与只读展示模块，**没有 SQLite 表或落盘文件**；后端仅维护内存短 TTL 缓存（磁盘卷 10 秒、监听端口 5 秒）与上一轮 CPU tick / 网络累计字节用于差分速率计算，因此本目录不包含 `src/storage.ts`。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 3 个 GET 端点 DTO、刷新间隔推导、内存压力与 Swap 阈值判定、进程排序、端口摘要截断与地址格式化 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | macOS 系统采样命令契约、内存缓存 TTL、功能页路由跳转与审计埋点 |
| 语义组件清单 | [components.ts](src/components.ts) | 18 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [dashboardMachine.ts](src/dashboardMachine.ts) | `polling` / `paused` 互斥轮询态、进程排序切换、三路采样结果与错误聚合 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveDashboardView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、随机事件流不变量测试与纯规则单元测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/dashboard/tsconfig.json --noEmit
pnpm exec vitest run spec/dashboard/tests
pnpm exec biome check spec/dashboard
```
