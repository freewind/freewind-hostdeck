# Auth 模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 访问密码鉴权与登录门禁的唯一真实来源规范：覆盖 `.env` 密码来源、无状态 Cookie 契约、`/api` 拦截与 IP 限流、客户端 `401` 拦截及可见性/联网静默复核、登录页状态机与视图投影。

## 核心业务边界

- **无状态核验**：服务端不保存进程内或数据库 session，每次请求直接用恒定时间比较核对 `COMPUTER_MANAGER_PASSWORD`（兼容回退 `MAC_MANAGER_PASSWORD`）。dev 热重载与进程重启不会导致用户被动登出。
- **Fail-closed**：未配置密码时，所有非免鉴权 `/api` 请求一律返回 `401`，不因本机或局域网而放行。
- **双渠道凭据、禁 query token**：普通 fetch/XHR 请求由前端读取非 HttpOnly Cookie 填入 `Authorization: Bearer`；浏览器原生下载与 `<img>` 依赖同名 Cookie 自动携带。服务端按 `Bearer` 优先、Cookie 回退提取，严禁从 `?token=` 查询参数读取。
- **共享 IP 限流**：鉴权中间件与 `POST /api/auth/login` 共用同一份按 TCP 对端 IP（剥离 `::ffff:`，不信任 `X-Forwarded-For`）的计数；连续失败 5 次锁定 60 秒并返回 `429` + `Retry-After`，锁定期间失败不延长锁，锁过期自动恢复，认证成功清零。
- **无服务端 logout 端点**：退出登录由前端以匹配属性清除 Cookie（`Max-Age=0`）后整页刷新回到登录门禁。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 存储与环境配置 | [storage.ts](src/storage.ts) | `.env` 密码回退规则、Cookie 名称/属性/编解码/清除契约、内存限流参数与历史废弃 Cookie 清单 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | API 路径与免鉴权白名单、DTO、凭据提取、IP 归一、纯函数限流与服务端中间件/登录/状态判别 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | Cookie 读写、环境配置、Auth API、页面生命周期事件、时钟与可观测埋点 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 10 个语义组件 ID、布局槽位与 shadcn `base-mira` / `App.tsx` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [authMachine.ts](src/authMachine.ts) | 6 态互斥门禁、登录防重入、`401` 拦截清缓存、静默复核与无状态登出 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveAuthView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/auth-requests.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、请求/Cookie 样本夹具、纯规则测试与随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/auth/tsconfig.json --noEmit
pnpm exec vitest run spec/auth/tests
pnpm exec biome check spec/auth
```
