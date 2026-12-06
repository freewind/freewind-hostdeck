# AI 通话模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 **AI 通话（`ai-call`）** 功能的唯一真实来源规范：定义通话角色、线性会话与消息的 SQLite 持久化契约、录音落盘与语音识别接口、前后端与 SSE 流式协议、按住说话与 TTS 朗读打断边界、纯函数状态机、无副作用视图派生以及语言无关 JSON Traces。

## 核心业务边界

- **线性通话，没有线程与未读数**：一次通话是一个 `ai_call_session`，消息按 `seq` 线性排列；回答直接来自 Agent 正文（同时显示并朗读），不经额外写线程工具。
- **独立通话角色（Persona），无内置默认角色**：每个角色自带 `name`、`systemPrompt` 与可选 `providerId`/`modelId`（留空时回退到 AI 助手当前模型）；没有角色时禁止发起通话，点击「新通话」直接打开角色管理弹窗。
- **说话规则不可丢失**：无论角色是否自定义 `systemPrompt`，服务端都强制拼接 `AI_CALL_SPEAK_RULES`，禁止 markdown/列表/代码块/符号，保持口语短句。
- **按住说话与语音识别**：AudioWorklet 常驻采集（16k 单声道 PCM），按下解锁 TTS 并立刻停声、松手后补录 500ms 尾音；上滑超过 `60px` 松手撤销并丢弃音频；`< 0.5s` 误触直接忽略；松手后串行排队识别并在队列清空后等待 `800ms` 合并窗口再发送。
- **执行归服务端与打断标记**：复用 `ai-assistant` 的 `runner`；浏览器断线不取消服务端执行。显式打断先在会话记 `interrupted_at`，再调用 `stopExecution`，等 `finishCallRun` 收尾后把 `interrupted = 1` 落到最后一条 `agent` 消息上；进程重启将残留 `running` 统一恢复为 `unknown`。
- **防重复气泡**：`TranscriptList` 当最后一条已落盘 `agent` 消息的 `body.trim()` 以 `liveText.trim()` 结尾时不再渲染临时气泡。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与数据库契约 | [storage.ts](src/storage.ts) | `ai_call_persona` / `ai_call_session` / `ai_call_message` 三表 DDL、`persona_id` 迁移、启动恢复、`ai-call-audio` 音频留存与限制 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 契约 DTO、SSE 事件、说话提示词拼接、按句切分与去排版规则、阶段/状态标签派生、去重气泡判断与删会话守卫 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | 存储、模型运行时、ASR 转写、SSE 流传输、AudioWorklet 录音、SpeechSynthesis 朗读与遥测 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 语义组件 ID、槽位、锚点与 shadcn `base-mira` 映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [aiCallMachine.ts](src/aiCallMachine.ts) | 互斥浮层、无角色引导、按住说话/上滑取消、串行识别与打断状态转移 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveAiCallView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/call-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、持久化/协议测试、随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/ai-call/tsconfig.json --noEmit
pnpm exec vitest run spec/ai-call/tests
pnpm exec biome check spec/ai-call
```
