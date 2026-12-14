package pi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/httpx"
)

const labSchema = `
CREATE TABLE IF NOT EXISTS pi_lab_run (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  result TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`

var (
	reLabRedactKey   = regexp.MustCompile(`(?i)key|token|secret|authorization|signature|password`)
	reLabKeepTokKey  = regexp.MustCompile(`(?i)max.*tokens|output.*tokens|input.*tokens`)
)

func LabTarget(sessionID *string, providerID, modelID string) string {
	if sessionID != nil && *sessionID != "" {
		return "pi/session/" + *sessionID
	}
	return fmt.Sprintf("pi/lab/%s/%s", providerID, modelID)
}

func redactLabValue(v any) any {
	switch val := v.(type) {
	case []any:
		out := make([]any, len(val))
		for i, item := range val {
			out[i] = redactLabValue(item)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, item := range val {
			if reLabRedactKey.MatchString(k) && !reLabKeepTokKey.MatchString(k) {
				out[k] = "[已隐藏]"
			} else {
				out[k] = redactLabValue(item)
			}
		}
		return out
	default:
		return v
	}
}

func stringifyLab(v any) string {
	b, _ := json.MarshalIndent(redactLabValue(v), "", "  ")
	if len(b) > 16000 {
		b = b[:16000]
	}
	return string(b)
}

func (s *Service) saveLabRun(run LabResult) {
	b, _ := json.Marshal(run)
	_, _ = s.cacheDB.Exec(
		`INSERT INTO pi_lab_run(id, session_id, result, updated_at) VALUES(?,?,?,?)
		 ON CONFLICT(id) DO UPDATE SET result=excluded.result, updated_at=excluded.updated_at`,
		run.ID, run.SessionID, string(b), run.UpdatedAt,
	)
}

func (s *Service) ReadLabRun(id string) (LabResult, error) {
	var raw string
	err := s.cacheDB.QueryRow("SELECT result FROM pi_lab_run WHERE id = ?", id).Scan(&raw)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return LabResult{}, httpx.NotFound("没有找到测试台记录")
		}
		return LabResult{}, err
	}
	var run LabResult
	if err := json.Unmarshal([]byte(raw), &run); err != nil {
		return LabResult{}, err
	}
	if run.Samples == nil {
		run.Samples = []LabSample{}
	}
	if run.Status == "running" && time.Now().UnixMilli()-run.UpdatedAt > 70_000 {
		run.Status = "unknown"
		run.Message = "服务中断或请求超过时限，结果未知"
	}
	return run, nil
}

func (s *Service) ListLabRuns() ([]LabResult, error) {
	rows, err := s.cacheDB.Query("SELECT id FROM pi_lab_run ORDER BY updated_at DESC LIMIT 50")
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			_ = rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	runs := make([]LabResult, 0, len(ids))
	for _, id := range ids {
		if run, err := s.ReadLabRun(id); err == nil {
			runs = append(runs, run)
		}
	}
	return runs, nil
}

func (s *Service) CancelLabRun(id string) error {
	run, err := s.ReadLabRun(id)
	if err != nil {
		return err
	}
	if run.Status != "running" {
		return nil
	}
	run.Status = "unknown"
	run.Message = "已请求中止；上游是否计费无法确认"
	run.UpdatedAt = time.Now().UnixMilli()
	s.saveLabRun(run)
	return nil
}

func (s *Service) ClearLabSession(sessionID string) error {
	if _, err := uuid.Parse(sessionID); err != nil {
		return httpx.BadRequest("无效的会话 ID")
	}
	runs, err := s.ListLabRuns()
	if err != nil {
		return err
	}
	for _, run := range runs {
		if run.SessionID != nil && *run.SessionID == sessionID && run.Status == "running" {
			return httpx.Conflict("请先中止活动响应，再清空会话")
		}
	}
	var taskID string
	if err := s.cacheDB.QueryRow(
		"SELECT id FROM task_record WHERE target = ? AND status = 'running' LIMIT 1",
		"pi/session/"+sessionID,
	).Scan(&taskID); err == nil && taskID != "" {
		return httpx.Conflict("后台任务仍在结束，请稍后清空会话")
	}
	_, err = s.cacheDB.Exec("DELETE FROM pi_lab_run WHERE session_id = ?", sessionID)
	return err
}

func (s *Service) RunLab(ctx context.Context, payload LabPayload) (LabResult, error) {
	pm, err := s.resolveProviderModel(payload.ProviderID, payload.ModelID)
	if err != nil {
		var pub *httpx.PublicError
		if errors.As(err, &pub) && pub.Status == 404 {
			return LabResult{}, httpx.NotFound("所选模型不属于配置中的 Provider")
		}
		return LabResult{}, err
	}

	var sessionID *string
	if payload.Mode == "chat" {
		if payload.SessionID != nil && *payload.SessionID != "" {
			sid := *payload.SessionID
			sessionID = &sid
		} else {
			sid := uuid.NewString()
			sessionID = &sid
		}
	}

	now := time.Now().UnixMilli()
	run := LabResult{
		ID:         payload.RequestID,
		SessionID:  sessionID,
		ProviderID: payload.ProviderID,
		ModelID:    payload.ModelID,
		Mode:       payload.Mode,
		Status:     "running",
		Message:    "执行中",
		Text:       "",
		Thinking:   "",
		Input:      stringifyLab(map[string]any{"system": payload.SystemPrompt, "prompt": payload.Prompt}),
		Payload:    nil,
		Samples:    []LabSample{},
		UpdatedAt:  now,
	}

	_, _ = s.cacheDB.Exec("DELETE FROM pi_lab_run WHERE updated_at < ?", now-LabRetentionMs)
	_, _ = s.cacheDB.Exec(`DELETE FROM pi_lab_run WHERE id NOT IN (
		SELECT id FROM pi_lab_run ORDER BY updated_at DESC LIMIT 49
	) AND json_extract(result, '$.status') <> 'running'`)
	s.saveLabRun(run)

	runCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()

	// Poll DB every 500ms to honor external CancelLabRun requests.
	go func() {
		ticker := time.NewTicker(500 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				persisted, rErr := s.ReadLabRun(run.ID)
				if rErr != nil || persisted.Status != "running" {
					cancel()
					return
				}
			}
		}
	}()

	var lastWrite time.Time
	publish := func() {
		if time.Since(lastWrite) < 300*time.Millisecond {
			return
		}
		lastWrite = time.Now()
		run.UpdatedAt = time.Now().UnixMilli()
		if persisted, rErr := s.ReadLabRun(run.ID); rErr == nil && persisted.Status == "running" {
			s.saveLabRun(run)
		}
	}

	var pubErr *httpx.PublicError

	execErr := func() error {
		previous := ""
		if sessionID != nil {
			allRuns, _ := s.ListLabRuns()
			var history []LabResult
			for _, item := range allRuns {
				if item.SessionID != nil && *item.SessionID == *sessionID &&
					item.ID != run.ID &&
					item.Status == "done" &&
					item.ProviderID == payload.ProviderID &&
					item.ModelID == payload.ModelID {
					history = append(history, item)
				}
			}
			// Reverse to chronological order and take last 8.
			for i, j := 0, len(history)-1; i < j; i, j = i+1, j-1 {
				history[i], history[j] = history[j], history[i]
			}
			if len(history) > 8 {
				history = history[len(history)-8:]
			}
			parts := make([]string, 0, len(history))
			for _, item := range history {
				parts = append(parts, fmt.Sprintf("%s\n助手：%s", item.Input, item.Text))
			}
			previous = strings.Join(parts, "\n")
			if len(previous) > 24_000 {
				return httpx.BadRequest("会话过长，请清空会话后继续")
			}
		}

		if payload.Thinking == "off" && !pm.supportsOffThinking() && payload.Mode == "chat" {
			return httpx.BadRequest("该模型声明不支持关闭 thinking")
		}

		type subReq struct {
			maxTokens int
			thinking  string
		}
		var requests []subReq
		if payload.Mode == "probe" {
			seenTok := make(map[int]bool)
			var uniqTok []int
			for _, t := range payload.TokenCandidates {
				if !seenTok[t] {
					seenTok[t] = true
					uniqTok = append(uniqTok, t)
					if len(uniqTok) == 2 {
						break
					}
				}
			}
			seenTh := make(map[string]bool)
			var uniqTh []string
			for _, th := range payload.ThinkingCandidates {
				if !seenTh[th] {
					seenTh[th] = true
					uniqTh = append(uniqTh, th)
					if len(uniqTh) == 2 {
						break
					}
				}
			}
			for _, mt := range uniqTok {
				for _, th := range uniqTh {
					requests = append(requests, subReq{maxTokens: mt, thinking: th})
				}
			}
		} else {
			requests = []subReq{{maxTokens: payload.MaxTokens, thinking: payload.Thinking}}
		}

		remainingTokens := 4096
		for _, req := range requests {
			if runCtx.Err() != nil || remainingTokens < 16 {
				break
			}
			mt := req.maxTokens
			if pm.maxTokens > 0 && pm.maxTokens < mt {
				mt = pm.maxTokens
			}
			if remainingTokens < mt {
				mt = remainingTokens
			}
			if req.thinking == "off" && !pm.supportsOffThinking() {
				sr := "configured_unsupported"
				run.Samples = append(run.Samples, LabSample{
					RequestedThinking:  req.thinking,
					RequestedMaxTokens: req.maxTokens,
					SentParameters:     nil,
					Status:             "rejected",
					StopReason:         &sr,
					OutputTokens:       nil,
				})
				continue
			}
			remainingTokens -= mt

			sampleIdx := len(run.Samples)
			run.Samples = append(run.Samples, LabSample{
				RequestedThinking:  req.thinking,
				RequestedMaxTokens: req.maxTokens,
				Status:             "unknown",
			})

			promptText := payload.Prompt
			if previous != "" {
				promptText = previous + "\n" + payload.Prompt
			}

			subCtx, subCancel := context.WithTimeout(runCtx, 30*time.Second)
			res, sErr := streamLLM(subCtx, pm, llmStreamRequest{
				systemPrompt:  payload.SystemPrompt,
				prompt:        promptText,
				maxTokens:     mt,
				thinkingLevel: req.thinking,
				maxBytes:      LabMaxBytes,
				onPayload: func(body map[string]any) {
					if runCtx.Err() != nil {
						return
					}
					pStr := stringifyLab(body)
					run.Payload = &pStr
					params := make(map[string]any, len(body))
					for k, v := range body {
						if k == "messages" || k == "input" || k == "system" || k == "tools" {
							continue
						}
						params[k] = v
					}
					sp := stringifyLab(params)
					run.Samples[sampleIdx].SentParameters = &sp
					publish()
				},
				onDelta: func(kind, delta string) {
					if payload.Mode == "chat" {
						if kind == "text_delta" {
							run.Text += delta
						} else {
							run.Thinking += delta
						}
					}
					publish()
				},
			})
			subCancel()

			if res.OutputLimited {
				cancel()
			}
			if sErr != nil {
				if runCtx.Err() != nil || subCtx.Err() != nil {
					run.Samples[sampleIdx].Status = "unknown"
					sr := "aborted"
					run.Samples[sampleIdx].StopReason = &sr
				} else {
					run.Samples[sampleIdx].Status = "rejected"
					sr := "error"
					run.Samples[sampleIdx].StopReason = &sr
				}
			} else {
				run.Samples[sampleIdx].Status = "accepted"
				if res.StopReason != "" {
					sr := res.StopReason
					run.Samples[sampleIdx].StopReason = &sr
				}
				if res.Usage != nil {
					outTok := res.Usage.Output
					run.Samples[sampleIdx].OutputTokens = &outTok
				}
			}
			publish()
			if run.Samples[sampleIdx].Status != "accepted" {
				break
			}
		}

		truncated := false
		allAccepted := len(run.Samples) == len(requests)
		anyAccepted := false
		anyUnknown := false
		for _, sample := range run.Samples {
			if sample.StopReason != nil && *sample.StopReason == "length" {
				truncated = true
			}
			if sample.Status == "accepted" {
				anyAccepted = true
			} else {
				allAccepted = false
			}
			if sample.Status == "unknown" {
				anyUnknown = true
			}
		}

		switch {
		case runCtx.Err() != nil || anyUnknown:
			run.Status = "unknown"
		case allAccepted:
			if truncated {
				run.Status = "partial"
			} else {
				run.Status = "done"
			}
		case anyAccepted:
			run.Status = "partial"
		default:
			run.Status = "failed"
		}

		if payload.Mode == "probe" {
			run.Message = "仅核验参数是否发送和请求是否接受；不证明最大生成长度或 thinking 效果"
		} else if run.Status == "done" {
			run.Message = "回答完成"
		} else {
			run.Message = "响应未完成或结果未知"
		}
		return nil
	}()

	if execErr != nil {
		if errors.As(execErr, &pubErr) {
			run.Status = "failed"
			run.Message = pubErr.Message
		} else if runCtx.Err() != nil {
			run.Status = "unknown"
			run.Message = "请求已中止，结果未知"
		} else {
			run.Status = "failed"
			run.Message = "模型请求未完成，请核对参数与凭据"
		}
	}

	run.UpdatedAt = time.Now().UnixMilli()
	if persisted, rErr := s.ReadLabRun(run.ID); rErr == nil && persisted.Status == "unknown" {
		run.Status = "unknown"
		run.Message = persisted.Message
	}
	s.saveLabRun(run)
	if pubErr != nil {
		return run, pubErr
	}
	return run, nil
}
