package aiassistant

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"regexp"
	"sort"
	"strings"

	"hostdeck/server/internal/httpx"
)

const (
	TaskRequestIDHeader = "x-task-request-id"

	AITopicTitleMax      = 200
	AITopicBodyMax       = 20_000
	AIPromptMax          = 10_000
	AITopicThreadLimit   = 300
	AITopicMessageLimit  = 500
	AITopicEntriesMaxLen = 16 * 1024 * 1024
)

var (
	DefaultTools = []string{"read", "bash", "write", "edit", "grep", "ls"}

	ValidThinkingLevels = map[string]bool{
		"off":     true,
		"minimal": true,
		"low":     true,
		"medium":  true,
		"high":    true,
		"xhigh":   true,
		"max":     true,
	}

	taskRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
)

const DefaultAssistantSystemPrompt = `你是 freewind-hostdeck 的 AI 操作助手。用户通过本应用与你对话，你能查看和操作本机的流量、磁盘、进程、端口、文件、系统服务、Docker 容器、Caddy、FRP 等功能。

优先使用 call_hostdeck_api 工具操作应用能力：它通过本应用 API（127.0.0.1）调用，入参会按应用契约校验，写操作会带上任务请求标识并走任务运行时，覆盖全部只读与写操作端点。写操作返回 202 只表示任务已被接收，必须再用 GET /api/tasks 核实结果，不能当成已完成。

当应用 API 无法满足（如读取项目源码、运行 git 命令、查看本机任意文件）时，可使用内置的 read/bash/write/edit/grep/ls 工具；它们的默认工作目录是项目根，这只是默认目录，不是沙箱，仍受本机与当前用户的权限约束。

规则：危险动作（杀进程、删文件、重启服务、覆盖配置）必须先说明目标与影响，并得到用户的明确确认后才执行；写操作不自动重试；请求中断标"结果未知"；敏感信息不写入日志。`

const DefaultTopicSystemPrompt = `你是 freewind-hostdeck 的 AI 话题助手。用户在一个话题里与你持续对话，话题下按线程（thread）组织具体问题：一个线程对应一个问题。

线程规则：
1. 用户消息来自某个线程，消息里会标注线程 id 与标题；默认把回答写回该线程。
2. 回答用户问题时必须调用 reply_thread 把内容写进线程，不要只在正文里直接作答。
3. 用户的问题里包含多个互不相关的问题时，用 create_thread 分别建线程，再用 reply_thread 把各问题的答案写进对应线程。
4. 线程标题不再能说明内容时用 rename_thread 改名；已经解决且不再跟进的问题用 archive_thread 归档。
5. 需要确认线程 id 时先调用 list_threads。
6. 你不能删除线程或话题；用户要求删除时，让他在界面上确认。
7. 所有线程共享同一对话上下文：你在任何线程里讨论过的内容都仍然有效，不要声称“看不到之前的对话”。

操作规则：优先使用 call_hostdeck_api 操作本应用能力（127.0.0.1）。写操作返回 202 只表示任务已被接收，必须再用 GET /api/tasks 核实结果，不能当成已完成。危险动作（杀进程、删文件、重启服务、覆盖配置）必须先说明目标与影响，得到用户明确确认后才执行。写操作不自动重试；请求中断标“结果未知”；敏感信息不写入日志。`

const TopicToolRules = `线程工具规则（必须遵守）：
1. 回答用户问题时必须调用 reply_thread 把内容写进线程，不要只在正文里直接作答；threadId 省略表示本次提问所在线程。
2. 一个问题里包含多个互不相关的问题时，用 create_thread 分别建线程，再用 reply_thread 把答案写进对应线程。
3. 需要确认线程 id 时先调用 list_threads；线程标题失效用 rename_thread；已解决不再跟进用 archive_thread。
4. 所有线程共享同一对话上下文：你在任何线程里讨论过的内容都仍然有效。
5. 你不能删除线程或话题；用户要求删除时，让他在界面上确认。`

// --- AI Assistant DTOs ---

type AssistantSettings struct {
	ProviderID    *string  `json:"providerId,omitempty"`
	ModelID       *string  `json:"modelId,omitempty"`
	ThinkingLevel *string  `json:"thinkingLevel,omitempty"`
	SystemPrompt  *string  `json:"systemPrompt,omitempty"`
	EnabledTools  []string `json:"enabledTools,omitempty"`
}

type AssistantSettingsDefaults struct {
	SystemPrompt string   `json:"systemPrompt"`
	EnabledTools []string `json:"enabledTools"`
}

type AssistantSettingsResponse struct {
	Settings  AssistantSettings         `json:"settings"`
	Signature string                    `json:"signature"`
	UpdatedAt int64                     `json:"updatedAt"`
	Defaults  AssistantSettingsDefaults `json:"defaults"`
}

type AssistantSettingsMutation struct {
	Signature   string            `json:"signature"`
	Settings    AssistantSettings `json:"settings"`
	ClearFields []string          `json:"clearFields"`
}

type SessionSummary struct {
	ID           string `json:"id"`
	CreatedAt    int64  `json:"createdAt"`
	UpdatedAt    int64  `json:"updatedAt"`
	Status       string `json:"status"`
	MessageCount int    `json:"messageCount"`
}

type HistoryMessage struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

type ExecutionSnapshot struct {
	ID         string  `json:"id"`
	SessionID  string  `json:"sessionId"`
	Status     string  `json:"status"`
	Cancelled  bool    `json:"cancelled"`
	Prompt     string  `json:"prompt"`
	Answer     *string `json:"answer"`
	Message    *string `json:"message"`
	StartedAt  int64   `json:"startedAt"`
	FinishedAt *int64  `json:"finishedAt"`
	EventCount int     `json:"eventCount"`
}

type ExecutionResponse struct {
	Execution ExecutionSnapshot `json:"execution"`
	Messages  []HistoryMessage  `json:"messages"`
}

type AssistantMessageRequest struct {
	SessionID *string `json:"sessionId,omitempty"`
	Prompt    string  `json:"prompt"`
}

// --- AI Topic DTOs ---

type TopicSettings struct {
	ProviderID    *string `json:"providerId,omitempty"`
	ModelID       *string `json:"modelId,omitempty"`
	ThinkingLevel *string `json:"thinkingLevel,omitempty"`
	SystemPrompt  *string `json:"systemPrompt,omitempty"`
}

type TopicSettingsDefaults struct {
	SystemPrompt string `json:"systemPrompt"`
}

type TopicSettingsResponse struct {
	Settings  TopicSettings         `json:"settings"`
	Signature string                `json:"signature"`
	UpdatedAt int64                 `json:"updatedAt"`
	Defaults  TopicSettingsDefaults `json:"defaults"`
}

type TopicSettingsMutation struct {
	Signature   string        `json:"signature"`
	Settings    TopicSettings `json:"settings"`
	ClearFields []string      `json:"clearFields"`
}

type Topic struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Status      string `json:"status"`
	CreatedAt   int64  `json:"createdAt"`
	UpdatedAt   int64  `json:"updatedAt"`
	ThreadCount int    `json:"threadCount"`
	UnreadCount int    `json:"unreadCount"`
}

type TopicThread struct {
	ID           string `json:"id"`
	TopicID      string `json:"topicId"`
	Title        string `json:"title"`
	ArchivedAt   *int64 `json:"archivedAt"`
	CreatedBy    string `json:"createdBy"`
	Position     int    `json:"position"`
	CreatedAt    int64  `json:"createdAt"`
	UpdatedAt    int64  `json:"updatedAt"`
	MessageCount int    `json:"messageCount"`
	UnreadCount  int    `json:"unreadCount"`
}

type TopicMessage struct {
	ID        string `json:"id"`
	ThreadID  string `json:"threadId"`
	Role      string `json:"role"`
	Body      string `json:"body"`
	Seq       int    `json:"seq"`
	CreatedAt int64  `json:"createdAt"`
}

type TopicDetailResponse struct {
	Topic   Topic         `json:"topic"`
	Threads []TopicThread `json:"threads"`
}

type TopicThreadResponse struct {
	Thread TopicThread `json:"thread"`
}

type TopicThreadMessagesResponse struct {
	Thread   TopicThread    `json:"thread"`
	Messages []TopicMessage `json:"messages"`
}

type TopicExecutionResponse struct {
	Execution *ExecutionSnapshot `json:"execution"`
}

type TopicMessageRequest struct {
	ThreadID string `json:"threadId"`
	Prompt   string `json:"prompt"`
}

// --- Shared helpers ---

// ReadRequestID validates the optional x-task-request-id header.
func ReadRequestID(r *http.Request) (*string, error) {
	val := r.Header.Get(TaskRequestIDHeader)
	if val == "" {
		return nil, nil
	}
	if !taskRequestIDPattern.MatchString(val) {
		return nil, httpx.BadRequest("请求标识格式不合法")
	}
	return &val, nil
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// serializeSortedMap produces deterministic sorted-key JSON matching TS serialize().
func serializeSortedMap(m map[string]any) (string, error) {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteByte('{')
	for i, k := range keys {
		if i > 0 {
			b.WriteByte(',')
		}
		kb, err := json.Marshal(k)
		if err != nil {
			return "", err
		}
		vb, err := json.Marshal(m[k])
		if err != nil {
			return "", err
		}
		b.Write(kb)
		b.WriteByte(':')
		b.Write(vb)
	}
	b.WriteByte('}')
	return b.String(), nil
}

func isValidSessionStatus(s string) bool {
	return s == "idle" || s == "running" || s == "done" || s == "unknown"
}

func BuildTopicSystemPrompt(resp TopicSettingsResponse) string {
	if resp.Settings.SystemPrompt != nil {
		trimmed := strings.TrimSpace(*resp.Settings.SystemPrompt)
		if trimmed != "" {
			return trimmed + "\n\n" + TopicToolRules
		}
	}
	return DefaultTopicSystemPrompt
}
