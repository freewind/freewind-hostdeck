# Pi 模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中「Pi 模型管理」页（模型与 Provider 配置、首字测速与历史、Pi 全局设置、有界能力探测、Playground 对话、AI 助手模型配置）的唯一真实来源规范。

## 核心业务边界

- **本地配置与单库隔离**：Provider/模型写入 `PI_CODING_AGENT_DIR/models.json`，全局设置写入 `settings.json`（均带进程内串行锁、SHA-256 乐观锁与 `.models-<hex>.tmp` 原子写）；测速历史与 Lab 记录存入缓存库 `cache.sqlite3`（`pi_benchmark_record` / `pi_lab_run`）；AI 助手设置独立存入设置库 `settings.sqlite3` 单行表 `ai_assistant_settings`。
- **凭据防泄漏与禁止命令执行**：列表接口对 `apiKey` 仅返回掩码（长度 > 8 露末 4 位，其余 `••••`），`models.json` 中任一以 `!` 开头的凭据命令在运行时均以 `403` 拒绝。
- **测速与 Lab 陈旧判据及防重**：单次测速上限 60s + 5s 宽限 = `65s`（`65_000ms`），Lab 进度超过 `70s`（`70_000ms`）未更新判为 `unknown` 并停止轮询；「全部测速」始终针对全量模型，不受列表搜索关键词缩减；Lab 切换 Provider/模型立即轮换 `sessionId`，提交响应未知时保留 `activeRunId` 供核实而不重发。
- **默认项与目录一致性保护**：不能删除 `settings.json` 中正在引用的默认 Provider 或默认模型（409 冲突）；每个 Provider 至少保留 1 个模型；AI 助手设置必须校验所选 Provider/模型仍在目录中。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与文件布局 | [storage.ts](src/storage.ts) | `PI_AGENT_DIR` 下 `models.json`/`settings.json`/`auth.json` 读写边界、缓存库 `pi_benchmark_record`/`pi_lab_run` DDL、设置库 `ai_assistant_settings` DDL、留存与容量上限 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 6 分区 URL 深链解析、Provider ID 校验、API Key 掩码、凭据命令 `!` 阻断、测速 65s/实验 70s 陈旧判据、Thinking 档位降级、探测矩阵生成 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | 配置文件原子读写与串行锁 Port、Pi SDK ModelRuntime Port、任务受理运行器 Port、剪贴板与审计事件 |
| 语义组件清单 | [components.ts](src/components.ts) | 24 个语义组件 ID、布局槽位、锚点与 shadcn `base-mira` / 项目组件落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [piMachine.ts](src/piMachine.ts) | 互斥弹窗与 Playground 抽屉、测速并发防重、Lab 会话切换隔离与中止/清空约束、Settings 与 AI 助手目录校验 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `derivePiView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/pi-config-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces（`providers-and-benchmark.spec.json` / `lab-probe-and-assistant.spec.json`）、配置/协议夹具、存储契约测试与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/pi/tsconfig.json --noEmit
pnpm exec vitest run spec/pi/tests
pnpm exec biome check spec/pi
```
