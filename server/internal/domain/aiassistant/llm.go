package aiassistant

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"hostdeck/server/internal/httpx"
)

type ResolvedModel struct {
	ProviderID    string
	ModelID       string
	API           string // "openai" or "anthropic"
	BaseURL       string
	APIKey        string
	AuthHeader    bool
	Headers       map[string]string
	MaxTokens     int
	ThinkingLevel string
}

type ToolCall struct {
	ID        string
	Name      string
	Arguments string // raw JSON object string
}

type ChatMessage struct {
	Role       string     `json:"role"` // "user", "assistant", "tool"
	Content    string     `json:"content"`
	ToolCalls  []ToolCall `json:"toolCalls,omitempty"`
	ToolCallID string     `json:"toolCallId,omitempty"`
	ToolName   string     `json:"toolName,omitempty"`
	IsError    bool       `json:"isError,omitempty"`
}

type StreamCallbacks struct {
	OnTextDelta     func(delta string)
	OnThinkingDelta func(delta string)
}

type StreamTurnResult struct {
	Text      string
	Thinking  string
	ToolCalls []ToolCall
}

func rejectCommandCredentials(v any, modelsPath string) error {
	switch val := v.(type) {
	case string:
		if strings.HasPrefix(strings.TrimLeft(val, " \t\r\n"), "!") {
			return httpx.Forbidden(fmt.Sprintf("AI 助手不执行配置中的凭据命令：%s", modelsPath))
		}
	case []any:
		for _, item := range val {
			if err := rejectCommandCredentials(item, modelsPath); err != nil {
				return err
			}
		}
	case map[string]any:
		for _, item := range val {
			if err := rejectCommandCredentials(item, modelsPath); err != nil {
				return err
			}
		}
	}
	return nil
}

func readAuthCredential(authPath, providerID string) string {
	raw, err := os.ReadFile(authPath)
	if err != nil {
		return ""
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return ""
	}
	entry, ok := doc[providerID]
	if !ok {
		return ""
	}
	switch v := entry.(type) {
	case string:
		return strings.TrimSpace(v)
	case map[string]any:
		for _, k := range []string{"apiKey", "key", "access", "token"} {
			if s, ok := v[k].(string); ok && strings.TrimSpace(s) != "" {
				return strings.TrimSpace(s)
			}
		}
	}
	return ""
}

// ResolveModelConfig reads <piAgentDir>/models.json (and auth.json fallback) and returns the resolved model endpoint.
func ResolveModelConfig(piAgentDir, providerID, modelID, thinkingLevel string) (ResolvedModel, error) {
	providerID = strings.TrimSpace(providerID)
	modelID = strings.TrimSpace(modelID)
	if providerID == "" || modelID == "" {
		return ResolvedModel{}, httpx.BadRequest("请先在设置中选择模型")
	}
	modelsPath := filepath.Join(piAgentDir, "models.json")
	authPath := filepath.Join(piAgentDir, "auth.json")

	rawBytes, err := os.ReadFile(modelsPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ResolvedModel{}, httpx.NotFound(fmt.Sprintf("读取或解析模型配置文件失败（%s）：%v", modelsPath, err))
		}
		return ResolvedModel{}, httpx.BadRequest(fmt.Sprintf("读取或解析模型配置文件失败（%s）：%v", modelsPath, err))
	}
	var rawDoc any
	if err := json.Unmarshal(rawBytes, &rawDoc); err != nil {
		return ResolvedModel{}, httpx.BadRequest(fmt.Sprintf("读取或解析模型配置文件失败（%s）：%v", modelsPath, err))
	}
	if err := rejectCommandCredentials(rawDoc, modelsPath); err != nil {
		return ResolvedModel{}, err
	}

	rootMap, ok := rawDoc.(map[string]any)
	if !ok {
		return ResolvedModel{}, httpx.NotFound("所选模型不在当前 Pi 配置中")
	}
	providers, ok := rootMap["providers"].(map[string]any)
	if !ok {
		return ResolvedModel{}, httpx.NotFound("所选模型不在当前 Pi 配置中")
	}
	provRaw, ok := providers[providerID].(map[string]any)
	if !ok {
		return ResolvedModel{}, httpx.NotFound("所选模型不在当前 Pi 配置中")
	}

	modelsArr, _ := provRaw["models"].([]any)
	var matchedModel map[string]any
	for _, item := range modelsArr {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if id, _ := m["id"].(string); id == modelID {
			matchedModel = m
			break
		}
	}
	if matchedModel == nil {
		return ResolvedModel{}, httpx.NotFound("所选模型不在当前 Pi 配置中")
	}

	baseURL, _ := provRaw["baseUrl"].(string)
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" {
		return ResolvedModel{}, httpx.BadRequest("所选模型 provider 缺少 baseUrl")
	}

	apiKey, _ := provRaw["apiKey"].(string)
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		apiKey = readAuthCredential(authPath, providerID)
	}
	// Resolve env var reference if apiKey is an env var name (Pi convention when not a raw key).
	if apiKey != "" && !strings.Contains(apiKey, " ") && strings.ToUpper(apiKey) == apiKey && strings.Contains(apiKey, "_") {
		if envVal := strings.TrimSpace(os.Getenv(apiKey)); envVal != "" {
			apiKey = envVal
		}
	}

	apiType, _ := provRaw["api"].(string)
	if mAPI, ok := matchedModel["api"].(string); ok && strings.TrimSpace(mAPI) != "" {
		apiType = mAPI
	}
	proto := "openai"
	if strings.Contains(strings.ToLower(apiType), "anthropic") {
		proto = "anthropic"
	}

	authHeader := true
	if ah, ok := provRaw["authHeader"].(bool); ok {
		authHeader = ah
	}

	headers := make(map[string]string)
	if hm, ok := provRaw["headers"].(map[string]any); ok {
		for k, v := range hm {
			if vs, ok := v.(string); ok {
				headers[k] = vs
			}
		}
	}

	maxTokens := 8192
	if mt, ok := matchedModel["maxTokens"].(float64); ok && mt > 0 {
		maxTokens = int(mt)
	}

	return ResolvedModel{
		ProviderID:    providerID,
		ModelID:       modelID,
		API:           proto,
		BaseURL:       baseURL,
		APIKey:        apiKey,
		AuthHeader:    authHeader,
		Headers:       headers,
		MaxTokens:     maxTokens,
		ThinkingLevel: thinkingLevel,
	}, nil
}

var llmHTTPClient = &http.Client{
	Timeout: 0, // Controlled via request context; streaming can run for minutes.
	Transport: &http.Transport{
		ResponseHeaderTimeout: 120 * time.Second,
	},
}

// StreamChatTurn dispatches a single streaming LLM turn using OpenAI or Anthropic protocol.
func StreamChatTurn(
	ctx context.Context,
	model ResolvedModel,
	systemPrompt string,
	messages []ChatMessage,
	tools []ToolDef,
	cb StreamCallbacks,
) (StreamTurnResult, error) {
	if model.API == "anthropic" {
		return streamAnthropicTurn(ctx, model, systemPrompt, messages, tools, cb)
	}
	return streamOpenAITurn(ctx, model, systemPrompt, messages, tools, cb)
}

func streamOpenAITurn(
	ctx context.Context,
	model ResolvedModel,
	systemPrompt string,
	messages []ChatMessage,
	tools []ToolDef,
	cb StreamCallbacks,
) (StreamTurnResult, error) {
	reqMessages := make([]map[string]any, 0, len(messages)+1)
	if strings.TrimSpace(systemPrompt) != "" {
		reqMessages = append(reqMessages, map[string]any{
			"role":    "system",
			"content": systemPrompt,
		})
	}
	for _, m := range messages {
		switch m.Role {
		case "user":
			reqMessages = append(reqMessages, map[string]any{
				"role":    "user",
				"content": m.Content,
			})
		case "assistant":
			entry := map[string]any{
				"role": "assistant",
			}
			if m.Content != "" {
				entry["content"] = m.Content
			} else if len(m.ToolCalls) == 0 {
				entry["content"] = ""
			}
			if len(m.ToolCalls) > 0 {
				tcs := make([]map[string]any, 0, len(m.ToolCalls))
				for _, tc := range m.ToolCalls {
					args := tc.Arguments
					if strings.TrimSpace(args) == "" {
						args = "{}"
					}
					tcs = append(tcs, map[string]any{
						"id":   tc.ID,
						"type": "function",
						"function": map[string]any{
							"name":      tc.Name,
							"arguments": args,
						},
					})
				}
				entry["tool_calls"] = tcs
			}
			reqMessages = append(reqMessages, entry)
		case "tool":
			reqMessages = append(reqMessages, map[string]any{
				"role":         "tool",
				"tool_call_id": m.ToolCallID,
				"content":      m.Content,
			})
		}
	}

	payload := map[string]any{
		"model":    model.ModelID,
		"messages": reqMessages,
		"stream":   true,
	}
	if len(tools) > 0 {
		oaiTools := make([]map[string]any, 0, len(tools))
		for _, t := range tools {
			oaiTools = append(oaiTools, map[string]any{
				"type": "function",
				"function": map[string]any{
					"name":        t.Name,
					"description": t.Description,
					"parameters":  t.Parameters,
				},
			})
		}
		payload["tools"] = oaiTools
	}
	if model.ThinkingLevel != "" && model.ThinkingLevel != "off" {
		switch model.ThinkingLevel {
		case "minimal", "low":
			payload["reasoning_effort"] = "low"
		case "medium":
			payload["reasoning_effort"] = "medium"
		case "high", "xhigh", "max":
			payload["reasoning_effort"] = "high"
		}
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return StreamTurnResult{}, err
	}
	endpoint := model.BaseURL + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return StreamTurnResult{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	if model.APIKey != "" && model.AuthHeader {
		req.Header.Set("Authorization", "Bearer "+model.APIKey)
	}
	for k, v := range model.Headers {
		req.Header.Set(k, v)
	}

	resp, err := llmHTTPClient.Do(req)
	if err != nil {
		return StreamTurnResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return StreamTurnResult{}, fmt.Errorf("模型请求失败（HTTP %d）：%s", resp.StatusCode, strings.TrimSpace(string(errBody)))
	}

	type accCall struct {
		id   string
		name string
		args strings.Builder
	}
	accCalls := make(map[int]*accCall)
	var maxIdx = -1
	var textBuf, thinkBuf strings.Builder

	reader := bufio.NewReaderSize(resp.Body, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		if line != "" {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "data:") {
				data := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
				if data == "[DONE]" {
					break
				}
				if data != "" {
					var chunk struct {
						Choices []struct {
							Delta struct {
								Content          string `json:"content"`
								ReasoningContent string `json:"reasoning_content"`
								Reasoning        string `json:"reasoning"`
								ToolCalls        []struct {
									Index    int    `json:"index"`
									ID       string `json:"id"`
									Function struct {
										Name      string `json:"name"`
										Arguments string `json:"arguments"`
									} `json:"function"`
								} `json:"tool_calls"`
							} `json:"delta"`
						} `json:"choices"`
						Error *struct {
							Message string `json:"message"`
						} `json:"error"`
					}
					if jErr := json.Unmarshal([]byte(data), &chunk); jErr == nil {
						if chunk.Error != nil && chunk.Error.Message != "" {
							return StreamTurnResult{}, errors.New(chunk.Error.Message)
						}
						if len(chunk.Choices) > 0 {
							d := chunk.Choices[0].Delta
							think := d.ReasoningContent
							if think == "" {
								think = d.Reasoning
							}
							if think != "" {
								thinkBuf.WriteString(think)
								if cb.OnThinkingDelta != nil {
									cb.OnThinkingDelta(think)
								}
							}
							if d.Content != "" {
								textBuf.WriteString(d.Content)
								if cb.OnTextDelta != nil {
									cb.OnTextDelta(d.Content)
								}
							}
							for _, tc := range d.ToolCalls {
								acc, ok := accCalls[tc.Index]
								if !ok {
									acc = &accCall{}
									accCalls[tc.Index] = acc
									if tc.Index > maxIdx {
										maxIdx = tc.Index
									}
								}
								if tc.ID != "" {
									acc.id = tc.ID
								}
								if tc.Function.Name != "" {
									acc.name += tc.Function.Name
								}
								if tc.Function.Arguments != "" {
									acc.args.WriteString(tc.Function.Arguments)
								}
							}
						}
					}
				}
			}
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return StreamTurnResult{Text: textBuf.String(), Thinking: thinkBuf.String()}, err
		}
	}

	var calls []ToolCall
	for i := 0; i <= maxIdx; i++ {
		if acc, ok := accCalls[i]; ok && acc.name != "" {
			id := acc.id
			if id == "" {
				id = fmt.Sprintf("call_%d", i)
			}
			calls = append(calls, ToolCall{
				ID:        id,
				Name:      acc.name,
				Arguments: acc.args.String(),
			})
		}
	}
	return StreamTurnResult{
		Text:      textBuf.String(),
		Thinking:  thinkBuf.String(),
		ToolCalls: calls,
	}, nil
}

func streamAnthropicTurn(
	ctx context.Context,
	model ResolvedModel,
	systemPrompt string,
	messages []ChatMessage,
	tools []ToolDef,
	cb StreamCallbacks,
) (StreamTurnResult, error) {
	reqMessages := make([]map[string]any, 0, len(messages))
	for _, m := range messages {
		switch m.Role {
		case "user":
			reqMessages = append(reqMessages, map[string]any{
				"role":    "user",
				"content": m.Content,
			})
		case "assistant":
			blocks := make([]map[string]any, 0, 1+len(m.ToolCalls))
			if m.Content != "" {
				blocks = append(blocks, map[string]any{
					"type": "text",
					"text": m.Content,
				})
			}
			for _, tc := range m.ToolCalls {
				var inputObj any = map[string]any{}
				if strings.TrimSpace(tc.Arguments) != "" {
					_ = json.Unmarshal([]byte(tc.Arguments), &inputObj)
				}
				blocks = append(blocks, map[string]any{
					"type":  "tool_use",
					"id":    tc.ID,
					"name":  tc.Name,
					"input": inputObj,
				})
			}
			if len(blocks) == 0 {
				blocks = append(blocks, map[string]any{"type": "text", "text": ""})
			}
			reqMessages = append(reqMessages, map[string]any{
				"role":    "assistant",
				"content": blocks,
			})
		case "tool":
			block := map[string]any{
				"type":        "tool_result",
				"tool_use_id": m.ToolCallID,
				"content":     m.Content,
			}
			if m.IsError {
				block["is_error"] = true
			}
			// Merge consecutive tool results into a single user message per Anthropic API rules.
			if len(reqMessages) > 0 && reqMessages[len(reqMessages)-1]["role"] == "user" {
				if existing, ok := reqMessages[len(reqMessages)-1]["content"].([]map[string]any); ok {
					reqMessages[len(reqMessages)-1]["content"] = append(existing, block)
					continue
				}
			}
			reqMessages = append(reqMessages, map[string]any{
				"role":    "user",
				"content": []map[string]any{block},
			})
		}
	}

	maxTokens := model.MaxTokens
	if maxTokens <= 0 {
		maxTokens = 8192
	}
	payload := map[string]any{
		"model":      model.ModelID,
		"max_tokens": maxTokens,
		"messages":   reqMessages,
		"stream":     true,
	}
	if strings.TrimSpace(systemPrompt) != "" {
		payload["system"] = systemPrompt
	}
	if len(tools) > 0 {
		anthTools := make([]map[string]any, 0, len(tools))
		for _, t := range tools {
			anthTools = append(anthTools, map[string]any{
				"name":         t.Name,
				"description":  t.Description,
				"input_schema": t.Parameters,
			})
		}
		payload["tools"] = anthTools
	}
	if model.ThinkingLevel != "" && model.ThinkingLevel != "off" {
		budget := 2048
		switch model.ThinkingLevel {
		case "minimal":
			budget = 1024
		case "low":
			budget = 2048
		case "medium":
			budget = 4096
		case "high", "xhigh", "max":
			budget = 8192
		}
		if maxTokens <= budget {
			payload["max_tokens"] = budget + 4096
		}
		payload["thinking"] = map[string]any{
			"type":          "enabled",
			"budget_tokens": budget,
		}
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return StreamTurnResult{}, err
	}
	endpoint := model.BaseURL + "/v1/messages"
	if strings.HasSuffix(model.BaseURL, "/v1") {
		endpoint = model.BaseURL + "/messages"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return StreamTurnResult{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("anthropic-version", "2023-06-01")
	if model.APIKey != "" {
		if model.AuthHeader {
			req.Header.Set("x-api-key", model.APIKey)
		} else {
			req.Header.Set("Authorization", "Bearer "+model.APIKey)
		}
	}
	for k, v := range model.Headers {
		req.Header.Set(k, v)
	}

	resp, err := llmHTTPClient.Do(req)
	if err != nil {
		return StreamTurnResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return StreamTurnResult{}, fmt.Errorf("模型请求失败（HTTP %d）：%s", resp.StatusCode, strings.TrimSpace(string(errBody)))
	}

	type accBlock struct {
		kind string
		id   string
		name string
		args strings.Builder
	}
	blocks := make(map[int]*accBlock)
	var maxIdx = -1
	var textBuf, thinkBuf strings.Builder

	reader := bufio.NewReaderSize(resp.Body, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		if line != "" {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "data:") {
				data := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
				if data != "" {
					var ev struct {
						Type         string `json:"type"`
						Index        int    `json:"index"`
						ContentBlock struct {
							Type string `json:"type"`
							ID   string `json:"id"`
							Name string `json:"name"`
						} `json:"content_block"`
						Delta struct {
							Type        string `json:"type"`
							Text        string `json:"text"`
							Thinking    string `json:"thinking"`
							PartialJSON string `json:"partial_json"`
						} `json:"delta"`
						Error *struct {
							Message string `json:"message"`
						} `json:"error"`
					}
					if jErr := json.Unmarshal([]byte(data), &ev); jErr == nil {
						switch ev.Type {
						case "error":
							if ev.Error != nil && ev.Error.Message != "" {
								return StreamTurnResult{}, errors.New(ev.Error.Message)
							}
						case "content_block_start":
							b := &accBlock{
								kind: ev.ContentBlock.Type,
								id:   ev.ContentBlock.ID,
								name: ev.ContentBlock.Name,
							}
							blocks[ev.Index] = b
							if ev.Index > maxIdx {
								maxIdx = ev.Index
							}
						case "content_block_delta":
							switch ev.Delta.Type {
							case "text_delta":
								if ev.Delta.Text != "" {
									textBuf.WriteString(ev.Delta.Text)
									if cb.OnTextDelta != nil {
										cb.OnTextDelta(ev.Delta.Text)
									}
								}
							case "thinking_delta":
								if ev.Delta.Thinking != "" {
									thinkBuf.WriteString(ev.Delta.Thinking)
									if cb.OnThinkingDelta != nil {
										cb.OnThinkingDelta(ev.Delta.Thinking)
									}
								}
							case "input_json_delta":
								if b, ok := blocks[ev.Index]; ok {
									b.args.WriteString(ev.Delta.PartialJSON)
								}
							}
						case "message_stop":
							goto done
						}
					}
				}
			}
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return StreamTurnResult{Text: textBuf.String(), Thinking: thinkBuf.String()}, err
		}
	}

done:
	var calls []ToolCall
	for i := 0; i <= maxIdx; i++ {
		if b, ok := blocks[i]; ok && b.kind == "tool_use" && b.name != "" {
			calls = append(calls, ToolCall{
				ID:        b.id,
				Name:      b.name,
				Arguments: b.args.String(),
			})
		}
	}
	return StreamTurnResult{
		Text:      textBuf.String(),
		Thinking:  thinkBuf.String(),
		ToolCalls: calls,
	}, nil
}
