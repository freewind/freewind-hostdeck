# 文件管理模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中文件管理页（`FilesPage`）的唯一真实来源规范：覆盖 `FILE_ROOT` 路径安全与符号链接禁止、原子写入/硬链接发布、域级互斥任务锁、结果未知防盲重传，以及纯函数状态机与语言无关 JSON Traces。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与边界约束 | [storage.ts](src/storage.ts) | `FILE_ROOT` 越界与符号链接禁令、临时后缀过滤、大小/并发/搜索硬上限、`files:mutations` 锁键 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 契约 DTO、错误码、名称校验、面包屑/父目录、目录优先排序、通配/内容搜索匹配、传输边界校验 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | 文件系统 Port、`/usr/bin/find` 只读搜索 Port、任务提交 Port、流式上传与结果未知核实 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 17 个语义组件 ID、布局槽位与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [filesMachine.ts](src/filesMachine.ts) | 互斥弹窗、提交中防关闭、部分失败保留选择、改名同步路径、未知上传防重传 |
| Finder 工作台 | [finderWorkspace.ts](src/finderWorkspace.ts) | 多标签页、常用目录收藏、左右/上下双屏分栏、剪切/复制/粘贴板与跨栏拖拽防自嵌套 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveFilesView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/directory-sample.json) / [tests/](tests/traces.test.ts) | JSON Traces、目录/批量夹具、协议校验与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/files/tsconfig.json --noEmit
pnpm exec vitest run spec/files/tests
pnpm exec biome check spec/files
```
