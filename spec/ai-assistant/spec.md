# AI 助手模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 **AI 助手（`ai-assistant`）** 功能的唯一真实来源规范：定义助手配置与会话历史的 SQLite 持久化契约、前后端与 SSE 断线重连协议、本应用 API 调用工具守卫、页面快照脱敏与截断规则、全局浮层弹窗与 Pi 助手设置卡片状态机、无副作用视图派生及语言无关 JSON Traces。

## 核心业务边界

- **全局浮层单例 + 跨开关保留会话**：各页工具栏的 `AiAssistantButton`（可附带页面快照 `context`）统一打开全局 `AiAssistantDialog`（右侧 `Sheet`）；关闭浮层不清空 `sessionId`，重新打开继续同一会话。
- **未配置模型显式引导**：未同时配置 `providerId` 与 `modelId` 时不展示对话区，呈现「助手还没有选择模型」与「去设置模型」按钮，点击后关闭浮层并导航到 Pi 页 `assistant` 子标签（`?feature=pi&piTab=assistant`）。
- **执行归服务端，断线不取消**：SSE 提交后通过响应头回传 `x-ai-assistant-session-id` 与 `x-ai-assistant-execution-id`；客户端断线只退订，不中止服务端执行，可按 `executionId` 重新订阅或查询状态；仅显式点击停止才请求 `/execution/stop`。
- **新建对话互斥与 404 过期引导**：流式生成中（`submitted` / `streaming`）禁止点击「新建对话」；当服务端返回 404（服务重启或 30 分钟空闲回收）时展示「会话已过期」提示，绝不自动重发旧输入。
- **工具调用只读展示与防绕过守卫**：`call_computer_manager_api` 仅允许 `127.0.0.1` 当前端口下的 `/api/*`，拒绝 `/api/ai-assistant/*` 与 `/api/auth/*`（防止递归与改密），写操作自动附加由 `toolCallId` 派生的 `x-task-request-id`；前端工具卡片只读展示结果。
- **独立设置与乐观锁**：`ai_assistant_settings` 与话题设置、Pi 全局 `settings.json` 完全隔离，带 SHA-256 签名乐观锁（409 冲突提示刷新核实），仅在模型目录已就绪且所选 Provider 与模型有效时允许保存。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与数据库契约 | [storage.ts](src/storage.ts) | `ai_assistant_settings` / `ai_assistant_session` 两表 DDL、`request_id` 迁移、30 天保留清理与重启恢复 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 契约 DTO、SSE 事件、API 工具路径归一化守卫、页面快照脱敏截断、工具卡片 part 映射与消息合并 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | 存储、模型运行时、执行运行器、SSE 流/重连、Loopback API 工具、路由导航与遥测 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 语义组件 ID、槽位、锚点与 shadcn `base-mira` / Agent Elements 映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [aiAssistantMachine.ts](src/aiAssistantMachine.ts) | 浮层开关、上下文预填消费、未配置跳转、流式对话/工具卡片/停止/新建互斥与设置卡片乐观锁 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveAiAssistantView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/assistant-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、持久化/协议测试、随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/ai-assistant/tsconfig.json --noEmit
pnpm exec vitest run spec/ai-assistant/tests
pnpm exec biome check spec/ai-assistant
```
