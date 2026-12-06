# 系统服务页（System Services）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中系统服务管理页面的唯一真实来源规范：定义 macOS `launchd` 三目录 plist 扫描边界、重复 Label 精准识别与卸载规则、只读日志尾读契约、全宽工作台 + 右侧排障抽屉状态机及视图投影。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与宿主边界 | [storage.ts](src/storage.ts) | launchd 扫描目录（`user`/`global`/`system`）、系统命令白名单、废纸篓迁移策略、日志尾读上限与统一任务锁键 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 9 条 API 端点与 DTO、Label/plist 文件名校验、短名与命令摘要、智能排序、筛选汇总、进程时长与端口解析 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | launchd 扫描与控制 Port、日志尾读 Port、统一任务运行器 Port、剪贴板 Port 与审计事件 |
| 语义组件清单 | [components.ts](src/components.ts) | 20 个语义组件 ID、布局槽位、锚点与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [systemServicesMachine.ts](src/systemServicesMachine.ts) | 筛选排序、右侧排障抽屉（概览/日志/plist）、危险动作二次确认、`requiresRoot` 拦截与 202/未知结果处理 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveSystemServicesView(state)` 投影（含重复 Label 警示与精准卸载文案派生） |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/services-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、重复 Label 与日志/解析夹具样本、随机事件流不变量测试 |

## 核心业务边界

1. **三域扫描与权限边界**：`user`（`~/Library/LaunchAgents`）可读写；`global`（`/Library/LaunchAgents`）与 `system`（`/Library/LaunchDaemons`）标记 `requiresRoot: true`，所有写操作（`start`/`stop`/`restart`/`load`/`unload`/`enable`/`disable`）前后端均拒绝（后端 403，前端不弹确认框），仅允许只读查看、日志排查与 Finder 定位（`reveal`）。
2. **重复 Label 精准定位与卸载**：同目录可能存在多个共用同一 `Label` 的 plist 文件。服务端通过 `domain + label + 可选 fileName`（拒绝路径穿越）精确定位目标文件并校验文件内 `Label` 一致（不一致回 409）。卸载（`unload`）时若检测同目录仍有其他 plist 共用该 `Label`，跳过 `launchctl bootout`（避免误杀同 Label 正常服务），仅将该副本移入 `~/.Trash`。
3. **日志路径只读且不信任前端**：`GET /api/system-services/logs` 仅接受 `label`、`domain`、可选 `fileName`、`stream`（`stderr`/`stdout`）与 `lines`（10–1000，前端默认 300），真实文件路径由服务端从 plist 的 `StandardErrorPath`/`StandardOutPath` 读取，末尾最多读取 `256 KiB` 并按行截断。
4. **全宽工作台 + 右侧排障抽屉**：桌面端为全宽表格，手机端为单列卡片；点击行/日志打开右侧 `ServiceDetailSheet`（`overview` / `logs` / `plist` 三标签）。在抽屉内触发需要确认的动作（`stop` / `restart` / `unload` / `disable`）时保留抽屉上下文；若对当前正在查看的 `filePath` 执行 `unload` 成功，自动关闭抽屉。

## 验证命令

```bash
pnpm exec tsc -p spec/system-services/tsconfig.json --noEmit
pnpm exec vitest run spec/system-services/tests
pnpm exec biome check spec/system-services
```
