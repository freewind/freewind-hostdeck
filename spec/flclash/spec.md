# FlClash 模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 FlClash 功能的唯一真实来源规范：既定义持久化、外部控制器与宿主只读边界，也通过纯函数状态机与 JSON Traces 验证关键交互和防误操作不变量。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与宿主布局 | [storage.ts](src/storage.ts) | FlClash 目录只读边界、本应用 `flclash_rule_sets` 表 DDL、导出路径与上限 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 可用性状态、slug/规则规整去重、YAML 规则集渲染、FlClash Script 生成、`GEOIP.metadb` 解码、出口链推导 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | Mihomo 控制器读写 Port、宿主只读 Port、规则集存储 Port、剪贴板与审计埋点 |
| 语义组件清单 | [components.ts](src/components.ts) | 26 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [machine.ts](src/machine.ts) / [types.ts](src/types.ts) / [flclashMachine.ts](src/flclashMachine.ts) | 互斥弹窗、热操作防重复提交、规则集删除防悬空 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveFlClashView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/rule-set-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、持久化/解码夹具、随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/flclash/tsconfig.json --noEmit
pnpm exec vitest run spec/flclash/tests
```
