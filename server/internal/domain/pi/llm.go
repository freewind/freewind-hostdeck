package pi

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

type resolvedProviderModel struct {
	providerID       string
	modelID          string
	baseURL          string
	api              string
	apiKey           string
	authHeader       bool
	headers          map[string]string
	maxTokens        int
	reasoning        bool
	thinkingLevelMap map[string]*string
}

type llmStreamRequest struct {
	systemPrompt  string
	prompt        string
	maxTokens     int
	thinkingLevel string
	maxBytes      int
	onPayload     func(body map[string]any)
	onFirstEvent  func()
	onFirstText   func()
	onDelta       func(kind, delta string)
}

type llmUsage struct {
	Input      int
	Output     int
	CacheRead  int
	CacheWrite int
	Total      int
	Reasoning  *int
}

type llmStreamResult struct {
	StopReason    string
	Usage         *llmUsage
	OutputLimited bool
	ErrorMessage  string
}

func (s *Service) resolveProviderModel(providerID, modelID string) (*resolvedProviderModel, error) {
	loaded, err := s.readModelsDocument()
	if err != nil {
		return nil, err
	}
	if err := rejectCredentialCommands(loaded.doc, s.modelsPath()); err != nil {
		return nil, err
	}
	prov, ok := loaded.providers[providerID]
	if !ok {
		return nil, httpx.NotFound("Pi Provider 或模型不存在")
	}
	var foundModel map[string]any
	if models, ok := prov["models"].([]any); ok {
		for _, m := range models {
			if mm, ok := m.(map[string]any); ok {
				if id, _ := mm["id"].(string); id == modelID {
					foundModel = mm
					break
				}
			}
		}
	}
	if foundModel == nil {
		return nil, httpx.NotFound("Pi Provider 或模型不存在")
	}

	apiKey, _ := prov["apiKey"].(string)
	if apiKey == "" {
		apiKey = s.readAuthFallback(providerID)
	}
	if strings.HasPrefix(strings.TrimSpace(apiKey), "!") {
		return nil, httpx.Forbidden("测试台不执行配置中的凭据命令：" + s.modelsPath())
	}

	baseURL, _ := prov["baseUrl"].(string)
	apiName, _ := prov["api"].(string)
	authHeader, _ := prov["authHeader"].(bool)

	headers := make(map[string]string)
	if rawHdrs, ok := prov["headers"].(map[string]any); ok {
		for k, v := range rawHdrs {
			if sv, ok := v.(string); ok {
				headers[k] = sv
			}
		}
	}

	maxTokens := 0
	if mt, ok := foundModel["maxTokens"].(float64); ok {
		maxTokens = int(mt)
	}
	reasoning, _ := foundModel["reasoning"].(bool)
	var tlm map[string]*string
	if rawTLM, ok := foundModel["thinkingLevelMap"].(map[string]any); ok {
		tlm = make(map[string]*string, len(rawTLM))
		for k, v := range rawTLM {
			if v == nil {
				tlm[k] = nil
			} else if sv, ok := v.(string); ok {
				cp := sv
				tlm[k] = &cp
			}
		}
	}

	return &resolvedProviderModel{
		providerID:       providerID,
		modelID:          modelID,
		baseURL:          strings.TrimRight(baseURL, "/"),
		api:              strings.ToLower(apiName),
		apiKey:           apiKey,
		authHeader:       authHeader,
		headers:          headers,
		maxTokens:        maxTokens,
		reasoning:        reasoning,
		thinkingLevelMap: tlm,
	}, nil
}

func (s *Service) readAuthFallback(providerID string) string {
	authPath := filepath.Join(s.piAgentDir, "auth.json")
	data, err := os.ReadFile(authPath)
	if err != nil {
		return ""
	}
	var parsed map[string]any
	if err := json.Unmarshal(data, &parsed); err != nil {
		return ""
	}
	entry, ok := parsed[providerID].(map[string]any)
	if !ok {
		return ""
	}
	if key, ok := entry["key"].(string); ok && key != "" {
		return key
	}
	if key, ok := entry["apiKey"].(string); ok && key != "" {
		return key
	}
	if tok, ok := entry["access"].(string); ok && tok != "" {
		return tok
	}
	return ""
}

func (pm *resolvedProviderModel) supportsOffThinking() bool {
	if pm.thinkingLevelMap == nil {
		return true
	}
	v, exists := pm.thinkingLevelMap["off"]
	if !exists {
		return true
	}
	return v != nil
}

func (pm *resolvedProviderModel) mappedThinking(level string) string {
	if pm.thinkingLevelMap != nil {
		if v, exists := pm.thinkingLevelMap[level]; exists {
			if v == nil {
				return ""
			}
			return *v
		}
	}
	return level
}

func streamLLM(ctx context.Context, pm *resolvedProviderModel, req llmStreamRequest) (llmStreamResult, error) {
	switch {
	case strings.Contains(pm.api, "anthropic"):
		return streamAnthropic(ctx, pm, req)
	case strings.Contains(pm.api, "responses"):
		return streamOpenAIResponses(ctx, pm, req)
	case strings.Contains(pm.api, "google") || strings.Contains(pm.api, "gemini"):
		return streamGoogleGemini(ctx, pm, req)
	default:
		return streamOpenAIChat(ctx, pm, req)
	}
}

func doStreamPost(ctx context.Context, endpoint string, body map[string]any, headers map[string]string, onPayload func(map[string]any)) (*http.Response, error) {
	if onPayload != nil {
		onPayload(body)
	}
	encoded, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "text/event-stream")
	for k, v := range headers {
		httpReq.Header.Set(k, v)
	}
	client := &http.Client{
		Transport: &http.Transport{
			ResponseHeaderTimeout: 60 * time.Second,
		},
	}
	resp, err := client.Do(httpReq)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		errBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		msg := strings.TrimSpace(string(errBytes))
		if msg == "" {
			msg = fmt.Sprintf("HTTP %d", resp.StatusCode)
		} else {
			msg = fmt.Sprintf("HTTP %d: %s", resp.StatusCode, msg)
		}
		return nil, errors.New(msg)
	}
	return resp, nil
}

func readSSEEvents(body io.Reader, onData func(event, data string) bool) error {
	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	eventName := ""
	var dataLines []string

	flush := func() bool {
		if len(dataLines) == 0 {
			eventName = ""
			return true
		}
		joined := strings.Join(dataLines, "\n")
		ev := eventName
		dataLines = nil
		eventName = ""
		return onData(ev, joined)
	}

	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			if !flush() {
				return nil
			}
			continue
		}
		if strings.HasPrefix(line, ":") {
			continue
		}
		if strings.HasPrefix(line, "event:") {
			eventName = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		} else if strings.HasPrefix(line, "data:") {
			dataLines = append(dataLines, strings.TrimSpace(strings.TrimPrefix(line, "data:")))
		}
	}
	flush()
	return scanner.Err()
}

func intFromAny(v any) (int, bool) {
	if f, ok := v.(float64); ok {
		return int(f), true
	}
	return 0, false
}

func streamOpenAIChat(ctx context.Context, pm *resolvedProviderModel, req llmStreamRequest) (llmStreamResult, error) {
	messages := make([]map[string]any, 0, 2)
	if req.systemPrompt != "" {
		messages = append(messages, map[string]any{"role": "system", "content": req.systemPrompt})
	}
	messages = append(messages, map[string]any{"role": "user", "content": req.prompt})

	body := map[string]any{
		"model":          pm.modelID,
		"messages":       messages,
		"max_tokens":     req.maxTokens,
		"stream":         true,
		"stream_options": map[string]any{"include_usage": true},
	}
	if req.thinkingLevel != "" && req.thinkingLevel != "off" && pm.reasoning {
		if effort := pm.mappedThinking(req.thinkingLevel); effort != "" {
			body["reasoning_effort"] = effort
		}
	}

	hdrs := make(map[string]string, len(pm.headers)+1)
	for k, v := range pm.headers {
		hdrs[k] = v
	}
	if pm.apiKey != "" {
		hdrs["Authorization"] = "Bearer " + pm.apiKey
	}

	endpoint := pm.baseURL + "/chat/completions"
	resp, err := doStreamPost(ctx, endpoint, body, hdrs, req.onPayload)
	if err != nil {
		return llmStreamResult{ErrorMessage: err.Error()}, err
	}
	defer resp.Body.Close()

	var result llmStreamResult
	usage := &llmUsage{}
	hasUsage := false
	firstEvent := false
	firstText := false
	totalBytes := 0

	scanErr := readSSEEvents(resp.Body, func(_ string, data string) bool {
		if ctx.Err() != nil {
			return false
		}
		if data == "[DONE]" {
			return false
		}
		var chunk map[string]any
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return true
		}
		if !firstEvent {
			firstEvent = true
			if req.onFirstEvent != nil {
				req.onFirstEvent()
			}
		}
		if errObj, ok := chunk["error"].(map[string]any); ok {
			if msg, ok := errObj["message"].(string); ok {
				result.ErrorMessage = msg
			} else {
				b, _ := json.Marshal(errObj)
				result.ErrorMessage = string(b)
			}
			return false
		}
		if u, ok := chunk["usage"].(map[string]any); ok {
			hasUsage = true
			if v, ok := intFromAny(u["prompt_tokens"]); ok {
				usage.Input = v
			}
			if v, ok := intFromAny(u["completion_tokens"]); ok {
				usage.Output = v
			}
			if v, ok := intFromAny(u["total_tokens"]); ok {
				usage.Total = v
			}
			if pd, ok := u["prompt_tokens_details"].(map[string]any); ok {
				if v, ok := intFromAny(pd["cached_tokens"]); ok {
					usage.CacheRead = v
				}
			}
			if cd, ok := u["completion_tokens_details"].(map[string]any); ok {
				if v, ok := intFromAny(cd["reasoning_tokens"]); ok {
					rv := v
					usage.Reasoning = &rv
				}
			}
		}
		if choices, ok := chunk["choices"].([]any); ok && len(choices) > 0 {
			if ch, ok := choices[0].(map[string]any); ok {
				if fr, ok := ch["finish_reason"].(string); ok && fr != "" {
					result.StopReason = fr
				}
				if delta, ok := ch["delta"].(map[string]any); ok {
					if rc, ok := delta["reasoning_content"].(string); ok && rc != "" {
						totalBytes += len(rc)
						if req.maxBytes > 0 && totalBytes > req.maxBytes {
							result.OutputLimited = true
							result.StopReason = "output_limit"
							return false
						}
						if req.onDelta != nil {
							req.onDelta("thinking_delta", rc)
						}
					} else if r, ok := delta["reasoning"].(string); ok && r != "" {
						totalBytes += len(r)
						if req.maxBytes > 0 && totalBytes > req.maxBytes {
							result.OutputLimited = true
							result.StopReason = "output_limit"
							return false
						}
						if req.onDelta != nil {
							req.onDelta("thinking_delta", r)
						}
					}
					if c, ok := delta["content"].(string); ok && c != "" {
						if !firstText {
							firstText = true
							if req.onFirstText != nil {
								req.onFirstText()
							}
						}
						totalBytes += len(c)
						if req.maxBytes > 0 && totalBytes > req.maxBytes {
							result.OutputLimited = true
							result.StopReason = "output_limit"
							return false
						}
						if req.onDelta != nil {
							req.onDelta("text_delta", c)
						}
					}
				}
			}
		}
		return true
	})

	if hasUsage {
		if usage.Total == 0 {
			usage.Total = usage.Input + usage.Output
		}
		result.Usage = usage
	}
	if result.ErrorMessage != "" {
		return result, errors.New(result.ErrorMessage)
	}
	if scanErr != nil && ctx.Err() == nil {
		result.ErrorMessage = scanErr.Error()
		return result, scanErr
	}
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	if result.StopReason == "" {
		result.StopReason = "stop"
	}
	return result, nil
}

func streamOpenAIResponses(ctx context.Context, pm *resolvedProviderModel, req llmStreamRequest) (llmStreamResult, error) {
	body := map[string]any{
		"model":             pm.modelID,
		"input":             req.prompt,
		"max_output_tokens": req.maxTokens,
		"stream":            true,
	}
	if req.systemPrompt != "" {
		body["instructions"] = req.systemPrompt
	}
	if req.thinkingLevel != "" && req.thinkingLevel != "off" && pm.reasoning {
		if effort := pm.mappedThinking(req.thinkingLevel); effort != "" {
			body["reasoning"] = map[string]any{"effort": effort}
		}
	}

	hdrs := make(map[string]string, len(pm.headers)+1)
	for k, v := range pm.headers {
		hdrs[k] = v
	}
	if pm.apiKey != "" {
		hdrs["Authorization"] = "Bearer " + pm.apiKey
	}

	endpoint := pm.baseURL + "/responses"
	resp, err := doStreamPost(ctx, endpoint, body, hdrs, req.onPayload)
	if err != nil {
		return llmStreamResult{ErrorMessage: err.Error()}, err
	}
	defer resp.Body.Close()

	var result llmStreamResult
	firstEvent := false
	firstText := false
	totalBytes := 0

	scanErr := readSSEEvents(resp.Body, func(ev string, data string) bool {
		if ctx.Err() != nil {
			return false
		}
		if data == "[DONE]" {
			return false
		}
		var chunk map[string]any
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return true
		}
		if !firstEvent {
			firstEvent = true
			if req.onFirstEvent != nil {
				req.onFirstEvent()
			}
		}
		typ, _ := chunk["type"].(string)
		if typ == "" {
			typ = ev
		}
		switch typ {
		case "response.output_text.delta":
			if d, ok := chunk["delta"].(string); ok && d != "" {
				if !firstText {
					firstText = true
					if req.onFirstText != nil {
						req.onFirstText()
					}
				}
				totalBytes += len(d)
				if req.maxBytes > 0 && totalBytes > req.maxBytes {
					result.OutputLimited = true
					result.StopReason = "output_limit"
					return false
				}
				if req.onDelta != nil {
					req.onDelta("text_delta", d)
				}
			}
		case "response.reasoning_summary_text.delta", "response.reasoning.delta":
			if d, ok := chunk["delta"].(string); ok && d != "" {
				totalBytes += len(d)
				if req.maxBytes > 0 && totalBytes > req.maxBytes {
					result.OutputLimited = true
					result.StopReason = "output_limit"
					return false
				}
				if req.onDelta != nil {
					req.onDelta("thinking_delta", d)
				}
			}
		case "response.completed", "response.incomplete":
			if rObj, ok := chunk["response"].(map[string]any); ok {
				if st, _ := rObj["status"].(string); st == "incomplete" {
					result.StopReason = "length"
				} else {
					result.StopReason = "stop"
				}
				if u, ok := rObj["usage"].(map[string]any); ok {
					usage := &llmUsage{}
					if v, ok := intFromAny(u["input_tokens"]); ok {
						usage.Input = v
					}
					if v, ok := intFromAny(u["output_tokens"]); ok {
						usage.Output = v
					}
					if v, ok := intFromAny(u["total_tokens"]); ok {
						usage.Total = v
					}
					if id, ok := u["input_tokens_details"].(map[string]any); ok {
						if v, ok := intFromAny(id["cached_tokens"]); ok {
							usage.CacheRead = v
						}
					}
					if od, ok := u["output_tokens_details"].(map[string]any); ok {
						if v, ok := intFromAny(od["reasoning_tokens"]); ok {
							rv := v
							usage.Reasoning = &rv
						}
					}
					result.Usage = usage
				}
			}
		case "error", "response.failed":
			if errObj, ok := chunk["error"].(map[string]any); ok {
				if msg, ok := errObj["message"].(string); ok {
					result.ErrorMessage = msg
				}
			}
			if result.ErrorMessage == "" {
				result.ErrorMessage = data
			}
			return false
		}
		return true
	})

	if result.ErrorMessage != "" {
		return result, errors.New(result.ErrorMessage)
	}
	if scanErr != nil && ctx.Err() == nil {
		result.ErrorMessage = scanErr.Error()
		return result, scanErr
	}
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	if result.StopReason == "" {
		result.StopReason = "stop"
	}
	return result, nil
}

func streamAnthropic(ctx context.Context, pm *resolvedProviderModel, req llmStreamRequest) (llmStreamResult, error) {
	body := map[string]any{
		"model":      pm.modelID,
		"max_tokens": req.maxTokens,
		"stream":     true,
		"messages": []map[string]any{
			{"role": "user", "content": req.prompt},
		},
	}
	if req.systemPrompt != "" {
		body["system"] = req.systemPrompt
	}
	if req.thinkingLevel != "" && req.thinkingLevel != "off" && pm.reasoning {
		budget := 1024
		switch req.thinkingLevel {
		case "low":
			budget = 1024
		case "medium":
			budget = 2048
		case "high", "xhigh", "max":
			budget = 4096
		}
		if budget >= req.maxTokens && req.maxTokens > 1024 {
			budget = req.maxTokens - 256
		}
		if req.maxTokens > budget {
			body["thinking"] = map[string]any{
				"type":          "enabled",
				"budget_tokens": budget,
			}
		}
	}

	hdrs := make(map[string]string, len(pm.headers)+2)
	for k, v := range pm.headers {
		hdrs[k] = v
	}
	hdrs["anthropic-version"] = "2023-06-01"
	if pm.apiKey != "" {
		if pm.authHeader {
			hdrs["Authorization"] = "Bearer " + pm.apiKey
		} else {
			hdrs["x-api-key"] = pm.apiKey
		}
	}

	endpoint := pm.baseURL + "/v1/messages"
	if strings.HasSuffix(pm.baseURL, "/v1") {
		endpoint = pm.baseURL + "/messages"
	}
	resp, err := doStreamPost(ctx, endpoint, body, hdrs, req.onPayload)
	if err != nil {
		return llmStreamResult{ErrorMessage: err.Error()}, err
	}
	defer resp.Body.Close()

	var result llmStreamResult
	usage := &llmUsage{}
	hasUsage := false
	firstEvent := false
	firstText := false
	totalBytes := 0

	scanErr := readSSEEvents(resp.Body, func(_ string, data string) bool {
		if ctx.Err() != nil {
			return false
		}
		var chunk map[string]any
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return true
		}
		if !firstEvent {
			firstEvent = true
			if req.onFirstEvent != nil {
				req.onFirstEvent()
			}
		}
		typ, _ := chunk["type"].(string)
		switch typ {
		case "message_start":
			if msg, ok := chunk["message"].(map[string]any); ok {
				if u, ok := msg["usage"].(map[string]any); ok {
					hasUsage = true
					if v, ok := intFromAny(u["input_tokens"]); ok {
						usage.Input = v
					}
					if v, ok := intFromAny(u["cache_read_input_tokens"]); ok {
						usage.CacheRead = v
					}
					if v, ok := intFromAny(u["cache_creation_input_tokens"]); ok {
						usage.CacheWrite = v
					}
				}
			}
		case "content_block_delta":
			if delta, ok := chunk["delta"].(map[string]any); ok {
				dt, _ := delta["type"].(string)
				if dt == "text_delta" {
					if text, ok := delta["text"].(string); ok && text != "" {
						if !firstText {
							firstText = true
							if req.onFirstText != nil {
								req.onFirstText()
							}
						}
						totalBytes += len(text)
						if req.maxBytes > 0 && totalBytes > req.maxBytes {
							result.OutputLimited = true
							result.StopReason = "output_limit"
							return false
						}
						if req.onDelta != nil {
							req.onDelta("text_delta", text)
						}
					}
				} else if dt == "thinking_delta" {
					if th, ok := delta["thinking"].(string); ok && th != "" {
						totalBytes += len(th)
						if req.maxBytes > 0 && totalBytes > req.maxBytes {
							result.OutputLimited = true
							result.StopReason = "output_limit"
							return false
						}
						if req.onDelta != nil {
							req.onDelta("thinking_delta", th)
						}
					}
				}
			}
		case "message_delta":
			if delta, ok := chunk["delta"].(map[string]any); ok {
				if sr, ok := delta["stop_reason"].(string); ok && sr != "" {
					if sr == "max_tokens" {
						result.StopReason = "length"
					} else {
						result.StopReason = sr
					}
				}
			}
			if u, ok := chunk["usage"].(map[string]any); ok {
				hasUsage = true
				if v, ok := intFromAny(u["output_tokens"]); ok {
					usage.Output = v
				}
			}
		case "error":
			if errObj, ok := chunk["error"].(map[string]any); ok {
				if msg, ok := errObj["message"].(string); ok {
					result.ErrorMessage = msg
				}
			}
			if result.ErrorMessage == "" {
				result.ErrorMessage = data
			}
			return false
		}
		return true
	})

	if hasUsage {
		usage.Total = usage.Input + usage.Output + usage.CacheRead + usage.CacheWrite
		result.Usage = usage
	}
	if result.ErrorMessage != "" {
		return result, errors.New(result.ErrorMessage)
	}
	if scanErr != nil && ctx.Err() == nil {
		result.ErrorMessage = scanErr.Error()
		return result, scanErr
	}
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	if result.StopReason == "" {
		result.StopReason = "stop"
	}
	return result, nil
}

func streamGoogleGemini(ctx context.Context, pm *resolvedProviderModel, req llmStreamRequest) (llmStreamResult, error) {
	body := map[string]any{
		"contents": []map[string]any{
			{
				"role":  "user",
				"parts": []map[string]any{{"text": req.prompt}},
			},
		},
		"generationConfig": map[string]any{
			"maxOutputTokens": req.maxTokens,
		},
	}
	if req.systemPrompt != "" {
		body["systemInstruction"] = map[string]any{
			"parts": []map[string]any{{"text": req.systemPrompt}},
		}
	}

	hdrs := make(map[string]string, len(pm.headers)+1)
	for k, v := range pm.headers {
		hdrs[k] = v
	}
	if pm.apiKey != "" {
		if pm.authHeader {
			hdrs["Authorization"] = "Bearer " + pm.apiKey
		} else {
			hdrs["x-goog-api-key"] = pm.apiKey
		}
	}

	endpoint := fmt.Sprintf("%s/models/%s:streamGenerateContent?alt=sse", pm.baseURL, pm.modelID)
	resp, err := doStreamPost(ctx, endpoint, body, hdrs, req.onPayload)
	if err != nil {
		return llmStreamResult{ErrorMessage: err.Error()}, err
	}
	defer resp.Body.Close()

	var result llmStreamResult
	usage := &llmUsage{}
	hasUsage := false
	firstEvent := false
	firstText := false
	totalBytes := 0

	scanErr := readSSEEvents(resp.Body, func(_ string, data string) bool {
		if ctx.Err() != nil {
			return false
		}
		var chunk map[string]any
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return true
		}
		if !firstEvent {
			firstEvent = true
			if req.onFirstEvent != nil {
				req.onFirstEvent()
			}
		}
		if u, ok := chunk["usageMetadata"].(map[string]any); ok {
			hasUsage = true
			if v, ok := intFromAny(u["promptTokenCount"]); ok {
				usage.Input = v
			}
			if v, ok := intFromAny(u["candidatesTokenCount"]); ok {
				usage.Output = v
			}
			if v, ok := intFromAny(u["totalTokenCount"]); ok {
				usage.Total = v
			}
			if v, ok := intFromAny(u["cachedContentTokenCount"]); ok {
				usage.CacheRead = v
			}
			if v, ok := intFromAny(u["thoughtsTokenCount"]); ok {
				rv := v
				usage.Reasoning = &rv
			}
		}
		if cands, ok := chunk["candidates"].([]any); ok && len(cands) > 0 {
			if cand, ok := cands[0].(map[string]any); ok {
				if fr, ok := cand["finishReason"].(string); ok && fr != "" {
					if fr == "MAX_TOKENS" {
						result.StopReason = "length"
					} else {
						result.StopReason = strings.ToLower(fr)
					}
				}
				if content, ok := cand["content"].(map[string]any); ok {
					if parts, ok := content["parts"].([]any); ok {
						for _, rawPart := range parts {
							p, ok := rawPart.(map[string]any)
							if !ok {
								continue
							}
							text, _ := p["text"].(string)
							if text == "" {
								continue
							}
							thought, _ := p["thought"].(bool)
							totalBytes += len(text)
							if req.maxBytes > 0 && totalBytes > req.maxBytes {
								result.OutputLimited = true
								result.StopReason = "output_limit"
								return false
							}
							if thought {
								if req.onDelta != nil {
									req.onDelta("thinking_delta", text)
								}
							} else {
								if !firstText {
									firstText = true
									if req.onFirstText != nil {
										req.onFirstText()
									}
								}
								if req.onDelta != nil {
									req.onDelta("text_delta", text)
								}
							}
						}
					}
				}
			}
		}
		return true
	})

	if hasUsage {
		result.Usage = usage
	}
	if scanErr != nil && ctx.Err() == nil {
		result.ErrorMessage = scanErr.Error()
		return result, scanErr
	}
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	if result.StopReason == "" {
		result.StopReason = "stop"
	}
	return result, nil
}
