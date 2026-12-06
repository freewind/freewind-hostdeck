# Permissions 权限矩阵规范（SSOT）

本目录是 `freewind-computer-manager` macOS 权限矩阵页面（「已安装应用 × 22 项系统权限」）的唯一真实来源规范，移植自 `freewind-mac-perm-matrix` 并扩展支持网页端触发系统设置面板与原生悬浮拖拽助手。

## 核心业务边界

- **仅限 macOS 主机**：后端检测 `process.platform !== "darwin"` 时明确拒绝（`400`），配合多主机标签页在非 macOS 主机上仅页内提示不支持，不崩溃外壳。
- **三层独立数据来源**：
  1. `Info.plist` 的 `NS*UsageDescription`（无需完全磁盘访问）：识别应用声明使用的权限（`declared`）；
  2. 用户级 + 系统级 `TCC.db`（需要完全磁盘访问权限）：识别真实状态（`allowed` / `limited` / `denied`），不可读时降级为只展示声明层并在顶栏提示「未获得完全磁盘访问」及「去授权」入口；
  3. 代码签名 `csreq` 校验与 `ps`/可执行路径探测：识别「记录在但签名已变、实际失效」的条目（`outdated`）及正在运行的完整命令行。
- **归属与过滤规则**：只扫 `/Applications`、`/Applications/Utilities`、`~/Applications` 一层；TCC 记录按 `bundleId` → 精确路径 → 包内前缀（`app.path + "/"`）归属；未归属的外部客户端（CLI / 残留）独立成行并过滤掉与 22 项权限完全无关的系统噪音服务。
- **安全清除与例外**：单格清除与全量重置调用 `/usr/bin/tccutil`（严禁 shell 拼接）；`fullDisk`、`inputMonitoring`、`devTools`、`appManagement`、`location` 无法由应用自身重新弹窗请求，批量清除失效记录时自动跳过，单格菜单不提供自请求重置入口。
- **打开面板 + 悬浮拖放小面板**：点击格子或「去授权」时，主控机器本地将路径写入剪贴板、打开 `x-apple.systempreferences:com.apple.preference.security?<anchor>`，并在存在本地可执行/包路径时弹出原生悬浮拖拽助手（含应用图标与 `NSURL` 拖拽源，可直接拖进系统设置列表；不可用时回退 Finder 高亮定位 `open -R`）。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 权限目录与归属规则 | [storage.ts](src/storage.ts) | 22 项权限元数据、Info.plist 键、TCC 服务映射、归属算法与外部行过滤 |
| 前后端协议与校验 | [protocol.ts](src/protocol.ts) | API 路径、矩阵 DTO、bundleId/路径校验、乐观状态推导与重置确认文案规则 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | AppScanner、TCCReader、CsreqVerifier、CommandProbe、TccResetter、PanelDragHelper |
| 语义组件清单 | [components.ts](src/components.ts) | 矩阵顶栏、提示条、图标图例、矩阵表格、详情弹窗、确认对话框与底栏语义映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [permissionsMachine.ts](src/permissionsMachine.ts) | 扫描两阶段、搜索过滤、乐观覆盖、打开面板反馈、单格/全量/批量清除状态转移 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `derivePermissionsView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/permissions-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、三层合并与过滤夹具、纯规则测试与不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/permissions/tsconfig.json --noEmit
pnpm exec vitest run spec/permissions/tests
pnpm exec biome check spec/permissions
```
