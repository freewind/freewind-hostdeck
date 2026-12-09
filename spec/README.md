# Behavior Specs 总索引（SSOT）

本目录按页面与全局壳模块存放零 UI 框架依赖的可执行行为规范（Behavior Spec）：全量使用纯 TypeScript `type`（禁止 `interface` / `enum` / `any`）与语言无关 JSON Traces / Fixtures，可作为多端/跨语言实现的唯一真实来源（SSOT），也可直接通过 TypeScript 7、Vitest 与 Biome 执行验证。

## 公共基础设施

- [_shared/machine.ts](_shared/machine.ts)：零依赖纯函数状态机核心（`createStateTable`、`createStore`）。
- [_shared/component.ts](_shared/component.ts)：语义组件清单公共类型（`ComponentSpec`、`ComponentRole`）。
- [_shared/trace-runner.ts](_shared/trace-runner.ts)：语言无关 JSON Trace 加载与校验运行器。
- [_shared/invariants.ts](_shared/invariants.ts)：确定性伪随机数生成器（`createSeededRng`），用于随机事件流不变量测试。

## 页面与模块规范清单（共 26 个）

### 主路由页面（22 个，对应 `App.tsx` 的 `FEATURE_KEYS`）

| 页面 | 路由键值 | 规范入口 | 核心覆盖点 |
| :--- | :--- | :--- | :--- |
| 概览 | `overview` | [dashboard/spec.md](dashboard/spec.md) | 轮询与可见性恢复、排序与压力告警、不可用提示 |
| 主机设置 | `hosts` | [hosts/spec.md](hosts/spec.md) | 0.0.0.0 监听、本机 IPv4 筛选与手动 /24 局域网扫描、手动 IP 连接、顶部主机标签与反向代理隔离 |
| 文件管理 | `files` | [files/spec.md](files/spec.md) | 路径边界与符号链接防越界、重命名/删除确认、搜索、移动抽屉、分片上传、Finder 多标签/收藏/剪贴板/左右上下双屏拖拽 |
| 图片相册 | `photos` | [photos/spec.md](photos/spec.md) | 多目录扫描与缩略图缓存、每行列数调节、Shift 连续多选、上传/批量下载删除、灯箱预览 |
| 视频库 | `videos` | [videos/spec.md](videos/spec.md) | 多目录扫描与封面抽取、每行列数调节、Shift 连续多选、HTTP Range 流式播放与批量操作 |
| 音乐播放器 | `music` | [music/spec.md](music/spec.md) | 多目录音频扫描、HTTP Range 拖动播放、队列与顺序/单曲/随机模式、上传与批量操作 |
| 磁盘增长 | `disk-growth` | [disk-growth/spec.md](disk-growth/spec.md) | SQLite 快照存储、多选连续区间合并、Icicle 分布图聚焦栈、废纸篓删除保护 |
| 进程管理 | `processes` | [processes/spec.md](processes/spec.md) | 采集轮询、筛选排序、批量选中、详情抽屉、优雅/强杀二次确认防重入 |
| 流量监控 | `traffic` | [traffic/spec.md](traffic/spec.md) | SQLite 采样与快照、双频率轮询、代理进程过滤、域写锁与终止确认 |
| 端口管理 | `ports` | [ports/spec.md](ports/spec.md) | `lsof` 解析、两阶段过滤与端口聚合、视图计数一致性、杀进程重扫校验与二次确认 |
| Docker | `docker` | [docker/spec.md](docker/spec.md) | Colima 生命周期、容器/镜像/卷/网络分区、日志抽屉、创建容器、409 防线与双任务分离 |
| 数据库 | `database` | [database/spec.md](database/spec.md) | Worker 隔离查询/写入、筛选与表单校验、结果未知保护、备份与重启生效还原计划 |
| Pi Agent | `pi` | [pi/spec.md](pi/spec.md) | Provider/Model 配置与防悬空删除、全量测速防重、Lab 会话/Thinking 降级/Unknown、AI 助手设置 |
| AI 话题 | `ai-topics` | [ai-topics/spec.md](ai-topics/spec.md) | 话题 CRUD、空参选中态、SSE 流式问答与工具卡片、重连与停止生成 |
| AI 通话 | `ai-call` | [ai-call/spec.md](ai-call/spec.md) | 角色人设校验、按住说话与上滑取消、ASR/TTS 断句朗读、显式打断与气泡去重 |
| MCP Servers | `mcp-servers` | [mcp-servers/spec.md](mcp-servers/spec.md) | 启停与连接生命周期、stdio 日志、能力过期守卫、破坏性工具二次确认与超时未知态 |
| 硬件 | `hardware` | [hardware/spec.md](hardware/spec.md) | 采集汇总与节流刷新、分辨率/刷新率解析、敏感字段按需显隐与 JSON 导出 |
| FRP 内网穿透 | `frp` | [frp/spec.md](frp/spec.md) | TOML 配置与代理 CRUD、未保存丢弃确认、端口探活、服务启停与应用边界 |
| Caddy 网关 | `caddy` | [caddy/spec.md](caddy/spec.md) | Caddyfile 规则编辑、保存前阻塞闸门、离线禁写、应用/回滚任务与未知态核实 |
| 系统服务 | `system-services` | [system-services/spec.md](system-services/spec.md) | 全宽工作台与右侧排障抽屉、只读 root 服务守卫、重复 Label 精准卸载、plist 日志读取 |
| 权限矩阵 | `permissions` | [permissions/spec.md](permissions/spec.md) | 22 项 macOS 权限三层扫描（Info.plist/TCC.db/csreq）、`tccutil` 复位与系统设置悬浮拖拽助手 |
| FlClash | `flclash` | [flclash/spec.md](flclash/spec.md) | 外部控制器发现、模式/节点热操作、单条/全部断连确认、可复用规则集导入导出 |

### 全局壳与基础设施模块（3 个）

| 模块 | 作用域 | 规范入口 | 核心覆盖点 |
| :--- | :--- | :--- | :--- |
| 登录与鉴权 | 全局认证门禁 | [auth/spec.md](auth/spec.md) | 无状态 Cookie 核验、未配置密码一律拒绝、5 次失败 60s 限流、401 全局拦截与清缓存 |
| 任务中心 | 顶栏与后台任务 | [tasks/spec.md](tasks/spec.md) | 21 种任务策略、5s 同步/异步分流、Worker JSONL、PWA 恢复重查、离线/未认证停轮询 |
| 全局 AI 助手 | 顶栏弹窗 | [ai-assistant/spec.md](ai-assistant/spec.md) | 流式对话与工具渲染、未配置模型引导跳 Pi 设置、404 会话过期、Loopback API 安全边界 |
| 左侧导航栏 | 全局侧栏 | [sidebar/spec.md](sidebar/spec.md) | 常用外置与相似分组折叠、顶部搜索高亮与自动展开、宽度调节持久化与收起关闭 |

## 全量验证命令

```bash
# 1. 逐个检查所有 spec 的 TypeScript strict 类型
for d in spec/*/; do
  [ -f "$d/tsconfig.json" ] && pnpm exec tsc -p "$d/tsconfig.json" --noEmit
done

# 2. 运行全部 spec 测试（traces / invariants / storage / protocol）
pnpm exec vitest run spec

# 3. Biome 只读检查（格式、import 排序、禁止 interface/enum/default export 等）
pnpm exec biome check spec
```
