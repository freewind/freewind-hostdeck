# AI 话题模块可执行行为与边界规范（SSOT）

本目录是 `freewind-computer-manager` 中 **AI 话题（`ai-topics`）** 功能的唯一真实来源规范：定义话题/线程/消息/独立设置的 SQLite 持久化契约、前后端与 SSE 协议、工具与模型运行时 Ports、纯函数状态机、无副作用视图投影及语言无关 JSON Traces。

## 核心业务边界

- **一个话题一个 Agent 对话，线程只是组织方式**：所有线程共享同一个话题上下文（`ai_topic.entries` JSONL），Agent 通过 `reply_thread` / `create_thread` / `rename_thread` / `archive_thread` / `list_threads` 管理线程，**严禁 Agent 删除线程或话题**。
- **话题配置独立于 AI 助手**：存入独立的 `ai_topic_settings` 表，带 SHA-256 签名乐观锁；保存后仅回收空闲的话题会话，不影响正在执行的对话。
- **未配置模型时的显式引导**：未同时选择 `providerId` 与 `modelId` 时，隐藏三栏工作区并展示「还没有选择 AI 模型」引导条，直达「话题设置」弹窗。
- **URL 位置规范与空参兜底**：`?topic=` / `?thread=` 空串按 `null` 处理；切换话题必清 `thread`；未显式选中线程时自动落到第一个未归档线程。
- **执行互斥与写操作保护**：同一话题同时只允许一次执行；执行期间禁用线程的新建/重命名/归档/删除入口，并开启 2500ms 轮询同步跨线程写入。
- **归档与删除守卫**：归档线程只读展示历史、禁止提问；归档立即清零该线程未读数；话题内最后一个未归档线程禁止删除（409）；删除线程前必须经 `AlertDialog` 二次确认并明示消息条数。

## 分层索引

| 层级 | 文件 | 职责 |
| --- | --- | --- |
| 持久化与数据库契约 | [storage.ts](src/storage.ts) | `ai_topic_settings` / `ai_topic` / `ai_topic_thread` / `ai_topic_message` 四表 DDL、上限、启动恢复与未读推导规则 |
| 协议与同构纯规则 | [protocol.ts](src/protocol.ts) | 契约 DTO、SSE 事件、URL 空参规整、线程回退选择、系统提示词拼接、工具活动文案与删线程守卫 |
| 外部能力 Ports | [ports.ts](src/ports.ts) | 存储、模型运行时、SSE 流传输、URL 位置同步与可观测事件 Port |
| 语义组件清单 | [components.ts](src/components.ts) | 语义组件 ID、槽位、锚点与 shadcn `base-mira` / Agent Elements 映射 |
| 纯函数状态机 | [types.ts](src/types.ts) / [aiTopicsMachine.ts](src/aiTopicsMachine.ts) | 互斥浮层、未配置模型引导、执行期写锁、归档只读与删线程防悬空 |
| 视图派生 | [view.ts](src/view.ts) | 无副作用 `deriveAiTopicsView(state)` 投影 |
| 验收契约 | [traces/](traces/README.md) / [fixtures/](fixtures/topic-sample.json) / [tests/](tests/traces.test.ts) | 语言无关 JSON Traces、持久化/协议测试、随机事件流不变量测试 |

## 验证命令

```bash
pnpm exec tsc -p spec/ai-topics/tsconfig.json --noEmit
pnpm exec vitest run spec/ai-topics/tests
pnpm exec biome check spec/ai-topics
```
