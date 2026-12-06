# Docker 页（经 Colima）可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 Docker 管理页面的唯一真实来源规范：定义 Colima 与 Docker CLI 调用/缓存边界、15 条前后端契约端点、表单与进度同构纯规则、5 个 URL 驱动分区、日志抽屉、新建容器表单与危险操作二次确认状态机。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与执行边界 | [storage.ts](src/storage.ts) | CLI 搜索路径与超时表、短 TTL 缓存与 15s 写宽限期、任务种类/目标锁键、URL tab 边界与无独立 SQLite 表声明 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 15 条 API 端点与 DTO、内置网络判定、新建容器表单校验与 `docker run` 参数构造、大小/时间/Colima/拉取层进度解析 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | Docker/Colima CLI Port、统一任务运行器 Port（`docker_action`/`docker_colima_action`）、URL tab Port 与审计事件 |
| 语义组件清单 | [components.ts](src/components.ts) | 22 个语义组件 ID、布局槽位、锚点与 shadcn `base-mira` 落地映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [dockerMachine.ts](src/dockerMachine.ts) | 5 分区切换、Colima 控制、容器启停删/日志/新建、镜像拉删、卷/网络删除、409 持续错误展示与 202/未知结果处理 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveDockerView(state)` 投影（含运行态按钮禁用、强删文案、内置网络禁用） |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/docker-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、CLI 输出与表单校验夹具、随机事件流不变量测试 |

## 核心业务边界

1. **URL 分区恢复**：页面分区（`overview` / `containers` / `images` / `volumes` / `networks`）通过 URL 参数 `tab` 管理，默认为 `containers`（回落默认值时不保留冗余参数）。
2. **双层缓存失效与写后重读核实**：列表只读带短 TTL 缓存（容器 3s、镜像/卷/网络/info 10s、Colima 5s、version 60s），父进程提交写请求前标记 15s 写宽限期跳过旧缓存，任务子进程写成功后亦按 `docker:` 前缀失效。所有写操作完成后均通过 `docker inspect` / `imageExists` / `volumeExists` / `networkExists` / `colima status` 复核真实状态，不以命令退出码为 0 谎报成功。
3. **危险动作与 409 状态冲突**：
   - 运行中容器 `kill` 与 `remove` 必须二次确认；删除运行中容器必须由用户显式选择「强制删除容器 X」（`force: true`），后端未带 `force` 返回 `409`。
   - 镜像被容器引用（`containers > 0`）提供普通删除与显式「强制删除镜像 X」入口；未带 `force` 被拒绝返回 `409`。
   - 在用卷（`inUse: true`）与内置网络（`bridge` / `host` / `none`，`builtin: true`）前端禁用删除按钮，后端仍拦截返回 `409`。
   - Colima `stop` / `restart` 二次确认并展示当前受影响的运行容器数量；运行中 `start` 或未运行 `stop`/`restart` 后端返回 `409`。
   - 新建容器若本地无该镜像（`!imageExists`）或名称已被占用，后端拒绝 `409`（不暗中 `docker pull`）。
4. **日志只按需读取**：`ContainerLogsSheet` 默认拉取末尾 200 行，不做定时轮询，显式标明读取时间（`fetchedAt`）并支持手动重新读取。

## 验证命令

```bash
pnpm exec tsc -p spec/docker/tsconfig.json --noEmit
pnpm exec vitest run spec/docker/tests
pnpm exec biome check spec/docker
```
