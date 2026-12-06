# 硬件页（Hardware）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中硬件页的唯一真实来源规范：定义九组本机硬件配置 DTO、敏感字段默认遮蔽与导出脱敏契约、300 秒低频缓存策略与交互状态机，并通过 JSON Traces、夹具样本与不变量测试完成验证。

## 持久化边界说明

硬件页属于低频只读采集模块，**没有 SQLite 表或落盘持久化文件**；后端仅维护 300 秒（`300_000 ms`）内存 Promise 去重缓存（失败时立即清除缓存项，避免缓存错误），前端导出仅通过浏览器 Blob 触发 `hardware-overview.txt` 下载，因此本目录不包含 `src/storage.ts`。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 9 组硬件 DTO、`system_profiler` 13 个数据类型与 11 个 `sysctl` 键、格式化、敏感字段遮蔽与脱敏文本导出 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | macOS `system_profiler`/`sysctl`/`sw_vers`/`df` 采集 Port、剪贴板 Port、文本下载导出 Port 与审计埋点 |
| 语义组件清单 | [components.ts](src/components.ts) | 20 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [hardwareMachine.ts](src/hardwareMachine.ts) | 加载/就绪/错误三态、刷新防重入、9 组折叠切换、敏感字段按需显隐与复制/导出守卫 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveHardwareView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/hardware-overview-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、敏感脱敏夹具样本与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/hardware/tsconfig.json --noEmit
pnpm exec vitest run spec/hardware/tests
pnpm exec biome check spec/hardware
```
