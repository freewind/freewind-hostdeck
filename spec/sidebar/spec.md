# Sidebar 左侧栏分组、搜索高亮与尺寸控制规范（SSOT）

本目录是 `freewind-computer-manager` 左侧导航栏（`AppSidebar`）的唯一真实来源规范：覆盖顶部快速搜索与关键字高亮、常用区外置、相似功能分组折叠、关闭/收起与宽度持久化控制（不修改 shadcn `ui/sidebar` 源码）。

## 核心业务边界

- **常用外置 + 相似分组**：高频入口（概览、文件管理、进程管理、流量监控、端口管理）平铺放在顶部「常用」区；其余入口按领域收进「媒体库」（图片相册、视频库、音乐播放器）、「AI 与模型」（Pi Agent、AI 话题、AI 通话、MCP Servers）、「网络与服务」（FRP 内网穿透、Caddy 网关、FlClash、系统服务）、「系统与运维」（磁盘增长、Docker、数据库、硬件、权限矩阵、主机设置）4 个可折叠分组。
- **顶部快速搜索与高亮**：侧栏最顶部提供搜索框，按中文标题、英文键值或别名拼音首字母/关键词匹配；非空搜索时自动展开命中分组并过滤未命中项，命中文本片段返回 `[start, end)` 高亮区间；清空搜索恢复用户原分组折叠状态。
- **收起/关闭与宽度调节**：桌面支持拖拽右侧边缘调节宽度（clamp 在 `200px` ~ `400px`）与点击收起/关闭侧栏（通过 `SidebarProvider` 公开样式 `--sidebar-width` 注入，不手改 `ui/sidebar.tsx` 源码），宽度与分组折叠态持久化在浏览器 `localStorage`。

## 验证命令

```bash
pnpm exec tsc -p spec/sidebar/tsconfig.json --noEmit
pnpm exec vitest run spec/sidebar/tests
pnpm exec biome check spec/sidebar
```
