# Hosts 多主机管理、/24 局域网扫描与标签切换规范（SSOT）

本目录是 `freewind-computer-manager` 多服务器/多主机管理、本机局域网 IPv4 筛选与手动 `/24` 扫描、主机设置页面、顶部主机标签页与反向代理路由的唯一真实来源规范。

## 核心业务边界

- **全网卡监听，按 lan-scan 规则筛选本机可用 IPv4**：每台主机后端启动时（dev 与生产）均监听 `0.0.0.0:<port>`。在多网卡/多 IP 环境下，通过 `os.networkInterfaces()` 过滤黑名单虚拟/隧道/蜂窝接口（`lo`/`tun`/`utun`/`tap`/`wg`/`ppp`/`rmnet`/`ccmni`/`pdp`/`dummy`/`docker`/`br-`/`veth`/`virbr`/`ipsec`/`awdl`/`llw`/`anpi`/`gif`/`stf`/`ap`），排除 `0/8`、`127/8`、`169.254/16`、CGNAT `100.64/10`、Clash FakeIP `198.18/15` 与组播保留段，按 `物理网卡+RFC1918 > 其他网卡+RFC1918 > 物理网卡+公网 > 其他网卡+公网` 排序去重；网卡为空时用无包 UDP 路由探测兜底。
- **手动点击才触发 /24 扫描，无后台自动探测**：仅当用户在「主机设置」点击「扫描局域网」时，由本机可用 IPv4 推导 `/24` 网段（`A.B.C.1`~`A.B.C.254` 并排除自身），以并发限流（24）与短超时（1200ms）探测配置端口（dev + prod）的免鉴权 `/api/hosts/beacon`，并通过进程内随机 `runtimeToken` 识别自身防止回环。
- **双通道主机接入**：既可在「主机设置」中一键选择手动扫描发现到的其他主机（自动带入其 IP 与端口），也可手动输入 IP/主机名、端口与可选访问密码添加并测试连接。
- **主机配置入主控台设置库**：本机设置（`host_local_settings`）与远程主机清单（`host_remote`）持久化在主控端 `settings.sqlite3`（表名前缀 `host_`），手机 PWA 与桌面浏览器共享同一份主机列表；远程访问密码仅存服务端并在列表响应中脱敏（仅返回 `hasPassword`）。
- **顶部主机标签页隔离视图**：顶部常驻主机标签栏（默认首项为「本机」，其余为已启用的远程主机），每个标签对应一台电脑的完整视图；切换主机标签时，`?host=` 同步 URL，按 `hostId` 隔离 TanStack Query 缓存、文件/任务等主机局部状态与 `client-api` 传输前缀。
- **同源服务端流式代理与 401 隔离**：前端所有对远程主机的 JSON、SSE（AI 助手/话题/通话/协作）、文件上传/下载及数据库备份传输请求均经主控端 `/api/hosts/:hostId/proxy/*` 流式转发，杜绝浏览器跨域/Cookie/混合内容限制并防递归 SSRF（禁止代理 `/api/hosts/`）。远程主机返回的 `401` 携带 `x-host-proxy-upstream: 1`，绝不触发主控台整站登出。
- **功能差异按页显错不崩壳**：不同电脑的操作系统、工具链或目录配置可能不同；所有功能菜单保持可见，打开该主机上缺失或异常的功能时仅在该功能内容区展示错误信息，绝不崩溃外壳、不影响主机标签切换或主机设置。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 存储与网卡筛选契约 | [storage.ts](src/storage.ts) | `settings.sqlite3` 表结构、端口/长度限制、接口黑名单与 IPv4 筛选排序及 `/24` 目标生成规则 |
| 协议与代理同构规则 | [protocol.ts](src/protocol.ts) | API 路径、Host DTO、IP/端口校验、代理目标路径防越界与防环规则、上游 401 隔离判别、URL `?host=` 规范化 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | SQLite HostStore、本机网卡与 UDP 路由兜底、手动 `/24` 扫描 Port、HTTP/SSE 流式代理、连通性探针与时钟 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 顶部主机标签栏、主机设置入口、功能错误边界与主机设置页语义组件及 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [hostsMachine.ts](src/hostsMachine.ts) | 主机切换、手动发现刷新、选中预填、手动增删改查、测试连接与远程功能错误/401 隔离状态转移 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveHostsView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/hosts-samples.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、多网卡/扫描夹具、纯规则测试与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/hosts/tsconfig.json --noEmit
pnpm exec vitest run spec/hosts/tests
pnpm exec biome check spec/hosts
```
