package aiassistant

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"

	"hostdeck/server/internal/httpx"
)

const maxToolLoopTurns = 25

// ExecutionEvent matches the SSE wire format sent to clients.
type ExecutionEvent struct {
	Type string
	Data any
}

// StreamableSession is the session contract consumed by Runner (shared by ai-assistant, ai-topic, and ai-call).
type StreamableSession interface {
	Subscribe(fn func(ExecutionEvent)) (unsubscribe func())
	Prompt(prompt string) error
	Abort()
	GetLastAssistantText() *string
	SerializeEntries() string
	Dispose()
}

// AgentSession implements StreamableSession with an OpenAI/Anthropic streaming + tool-calling loop.
type AgentSession struct {
	mu           sync.Mutex
	model        ResolvedModel
	systemPrompt string
	tools        []ToolDef
	toolMap      map[string]ToolDef
	messages     []ChatMessage
	lastText     string

	subNextID   int
	subscribers map[int]func(ExecutionEvent)

	cancelMu     sync.Mutex
	activeCancel context.CancelFunc
	disposed     bool
}

type BuildSessionOptions struct {
	ProviderID    string
	ModelID       string
	ThinkingLevel string
	SystemPrompt  string
	CustomTools   []ToolDef
	EnabledTools  []string
	EntriesText   string
	EntriesErrMsg string
}

// ParseStoredEntries parses JSONL history saved either by Go or by Pi's SessionManager.
func ParseStoredEntries(entriesText, errPrefix string) ([]ChatMessage, error) {
	if strings.TrimSpace(entriesText) == "" {
		return nil, nil
	}
	lines := strings.Split(entriesText, "\n")
	var out []ChatMessage
	validLines := 0
	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		var obj map[string]any
		if err := json.Unmarshal([]byte(line), &obj); err != nil {
			return nil, httpx.Internal(fmt.Sprintf("%s：%v", errPrefix, err))
		}
		validLines++
		// Format 1: Go AgentSession native format {"role":"user"|"assistant"|"tool", ...}
		if role, ok := obj["role"].(string); ok && (role == "user" || role == "assistant" || role == "tool") {
			var cm ChatMessage
			if err := json.Unmarshal([]byte(line), &cm); err == nil {
				out = append(out, cm)
			}
			continue
		}
		// Format 2: Pi SessionManager JSONL entry {"type":"message","message":{"role":...,"content":...}}
		if typ, _ := obj["type"].(string); typ == "message" {
			if msgMap, ok := obj["message"].(map[string]any); ok {
				role, _ := msgMap["role"].(string)
				text := extractPiContentText(msgMap["content"])
				switch role {
				case "user":
					if text != "" {
						out = append(out, ChatMessage{Role: "user", Content: text})
					}
				case "assistant":
					if text != "" {
						out = append(out, ChatMessage{Role: "assistant", Content: text})
					}
				}
			}
		}
	}
	if validLines == 0 {
		return nil, httpx.Internal(errPrefix)
	}
	return out, nil
}

func extractPiContentText(v any) string {
	switch c := v.(type) {
	case string:
		return c
	case []any:
		var parts []string
		for _, item := range c {
			m, ok := item.(map[string]any)
			if !ok {
				continue
			}
			if t, _ := m["type"].(string); t == "text" {
				if txt, ok := m["text"].(string); ok {
					parts = append(parts, txt)
				}
			}
		}
		return strings.Join(parts, "")
	}
	return ""
}

// BuildSession constructs an AgentSession using Pi models.json configuration and tools.
func (s *Service) BuildSession(opts BuildSessionOptions) (*AgentSession, error) {
	model, err := ResolveModelConfig(s.cfg.PiAgentDir, opts.ProviderID, opts.ModelID, opts.ThinkingLevel)
	if err != nil {
		return nil, err
	}
	errPrefix := opts.EntriesErrMsg
	if errPrefix == "" {
		errPrefix = "会话历史无法读取，不能继续对话"
	}
	history, err := ParseStoredEntries(opts.EntriesText, errPrefix)
	if err != nil {
		return nil, err
	}

	enabled := opts.EnabledTools
	if enabled == nil {
		enabled = DefaultTools
	}
	builtins := buildBuiltinTools(s.cfg.ProjectRoot, enabled)
	allTools := make([]ToolDef, 0, len(opts.CustomTools)+len(builtins))
	toolMap := make(map[string]ToolDef)
	for _, t := range opts.CustomTools {
		if _, exists := toolMap[t.Name]; !exists {
			allTools = append(allTools, t)
			toolMap[t.Name] = t
		}
	}
	for _, t := range builtins {
		if _, exists := toolMap[t.Name]; !exists {
			allTools = append(allTools, t)
			toolMap[t.Name] = t
		}
	}

	return &AgentSession{
		model:        model,
		systemPrompt: opts.SystemPrompt,
		tools:        allTools,
		toolMap:      toolMap,
		messages:     history,
		subscribers:  make(map[int]func(ExecutionEvent)),
	}, nil
}

func (a *AgentSession) Subscribe(fn func(ExecutionEvent)) func() {
	a.mu.Lock()
	defer a.mu.Unlock()
	id := a.subNextID
	a.subNextID++
	a.subscribers[id] = fn
	return func() {
		a.mu.Lock()
		delete(a.subscribers, id)
		a.mu.Unlock()
	}
}

func (a *AgentSession) emit(ev ExecutionEvent) {
	a.mu.Lock()
	subs := make([]func(ExecutionEvent), 0, len(a.subscribers))
	for _, fn := range a.subscribers {
		subs = append(subs, fn)
	}
	a.mu.Unlock()
	for _, fn := range subs {
		fn(ev)
	}
}

func (a *AgentSession) GetLastAssistantText() *string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.lastText == "" {
		return nil
	}
	v := a.lastText
	return &v
}

func (a *AgentSession) Abort() {
	a.cancelMu.Lock()
	cancel := a.activeCancel
	a.cancelMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (a *AgentSession) Dispose() {
	a.cancelMu.Lock()
	a.disposed = true
	cancel := a.activeCancel
	a.cancelMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (a *AgentSession) SerializeEntries() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if len(a.messages) == 0 {
		return ""
	}
	var b strings.Builder
	for _, m := range a.messages {
		raw, err := json.Marshal(m)
		if err != nil {
			continue
		}
		b.Write(raw)
		b.WriteByte('\n')
	}
	return b.String()
}

func (a *AgentSession) Prompt(prompt string) error {
	ctx, cancel := context.WithCancel(context.Background())
	a.cancelMu.Lock()
	if a.disposed {
		a.cancelMu.Unlock()
		cancel()
		return context.Canceled
	}
	a.activeCancel = cancel
	a.cancelMu.Unlock()
	defer func() {
		cancel()
		a.cancelMu.Lock()
		a.activeCancel = nil
		a.cancelMu.Unlock()
	}()

	a.mu.Lock()
	a.messages = append(a.messages, ChatMessage{Role: "user", Content: prompt})
	a.lastText = ""
	a.mu.Unlock()

	for turn := 0; turn < maxToolLoopTurns; turn++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		a.mu.Lock()
		msgsCopy := make([]ChatMessage, len(a.messages))
		copy(msgsCopy, a.messages)
		a.mu.Unlock()

		var turnText strings.Builder
		res, err := StreamChatTurn(ctx, a.model, a.systemPrompt, msgsCopy, a.tools, StreamCallbacks{
			OnTextDelta: func(delta string) {
				turnText.WriteString(delta)
				a.mu.Lock()
				a.lastText = turnText.String()
				a.mu.Unlock()
				a.emit(ExecutionEvent{
					Type: "delta",
					Data: map[string]any{"type": "text", "delta": delta},
				})
			},
			OnThinkingDelta: func(delta string) {
				a.emit(ExecutionEvent{
					Type: "delta",
					Data: map[string]any{"type": "thinking", "delta": delta},
				})
			},
		})
		if err != nil {
			return err
		}

		a.mu.Lock()
		if res.Text != "" {
			a.lastText = res.Text
		}
		a.messages = append(a.messages, ChatMessage{
			Role:      "assistant",
			Content:   res.Text,
			ToolCalls: res.ToolCalls,
		})
		a.mu.Unlock()

		a.emit(ExecutionEvent{
			Type: "message_end",
			Data: map[string]any{"role": "assistant"},
		})

		if len(res.ToolCalls) == 0 {
			return nil
		}

		for _, tc := range res.ToolCalls {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			var args map[string]any
			if strings.TrimSpace(tc.Arguments) != "" {
				_ = json.Unmarshal([]byte(tc.Arguments), &args)
			}
			if args == nil {
				args = map[string]any{}
			}
			a.emit(ExecutionEvent{
				Type: "tool",
				Data: map[string]any{
					"id":     tc.ID,
					"name":   tc.Name,
					"status": "running",
					"input":  args,
				},
			})

			var toolRes ToolResult
			if toolDef, ok := a.toolMap[tc.Name]; ok {
				toolRes = toolDef.Execute(ctx, tc.ID, args)
			} else {
				toolRes = ToolResult{Output: fmt.Sprintf("未知工具：%s", tc.Name), IsError: true}
			}

			status := "done"
			if toolRes.IsError {
				status = "error"
			}
			a.emit(ExecutionEvent{
				Type: "tool",
				Data: map[string]any{
					"id":     tc.ID,
					"name":   tc.Name,
					"status": status,
					"output": toolRes.Output,
				},
			})

			a.mu.Lock()
			a.messages = append(a.messages, ChatMessage{
				Role:       "tool",
				Content:    toolRes.Output,
				ToolCallID: tc.ID,
				ToolName:   tc.Name,
				IsError:    toolRes.IsError,
			})
			a.mu.Unlock()
		}
	}

	return fmt.Errorf("工具调用轮次超过上限（%d）", maxToolLoopTurns)
}
