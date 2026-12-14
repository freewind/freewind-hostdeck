package pi

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const benchmarkTable = "pi_benchmark_record"

const benchmarkSchema = `
CREATE TABLE IF NOT EXISTS pi_benchmark_record (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  thinking_level TEXT NOT NULL,
  configured_max_tokens INTEGER NOT NULL,
  status TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  stop_reason TEXT,
  error TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_pi_benchmark_history
  ON pi_benchmark_record (started_at DESC);
`

var reRequestID = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

func BenchmarkTarget(providerID, modelID string) string {
	sum := sha256.Sum256([]byte(providerID + "\n" + modelID))
	return "pi/benchmark/" + hex.EncodeToString(sum[:])[:32]
}

func BenchmarkErrorMessage(reason string) string {
	switch reason {
	case "timeout":
		return "Pi 模型测速超时，结果未知"
	case "cancelled":
		return "Pi 模型测速已中断，结果未知"
	case "output_limit":
		return "Pi 模型输出超过安全上限"
	case "provider_error":
		return "Pi 模型服务请求失败"
	default:
		return "Pi 模型测速结果未知，请按请求标识核实"
	}
}

func benchmarkResultMessage(status string) string {
	switch status {
	case "done":
		return "测速完成"
	case "partial":
		return "测速部分完成"
	case "failed":
		return "测速失败"
	case "unknown":
		return "测速结果未知"
	default:
		return "测速中"
	}
}

func formatToSeconds(ms *float64) string {
	if ms == nil {
		return "-"
	}
	return fmt.Sprintf("%.2fs", *ms/1000.0)
}

func (s *Service) insertRunningBenchmark(p BenchmarkTaskPayload, startedAt int64) error {
	emptyJSON, _ := json.Marshal(BenchmarkMetrics{})
	_, err := s.cacheDB.Exec(
		`INSERT INTO `+benchmarkTable+` (
			id, provider_id, model_id, thinking_level, configured_max_tokens,
			status, metrics_json, started_at
		) VALUES (?, ?, ?, ?, ?, 'running', ?, ?)`,
		p.RequestID, p.ProviderID, p.ModelID, p.ThinkingLevel, p.MaxTokens, string(emptyJSON), startedAt,
	)
	return err
}

func (s *Service) updateBenchmarkRecord(res BenchmarkResult) {
	metricsJSON, _ := json.Marshal(res.Metrics)
	_, _ = s.cacheDB.Exec(
		`UPDATE `+benchmarkTable+` SET status = ?, metrics_json = ?, stop_reason = ?,
		 error = ?, error_message = ?, finished_at = ?
		 WHERE id = ? AND status = 'running'`,
		res.Status, string(metricsJSON), res.StopReason, res.Error, res.ErrorMessage, res.FinishedAt, res.ID,
	)
	_, _ = s.cacheDB.Exec(
		`DELETE FROM `+benchmarkTable+`
		 WHERE id NOT IN (
		   SELECT id FROM `+benchmarkTable+` ORDER BY started_at DESC, id DESC LIMIT ?
		 ) AND status <> 'running'`,
		BenchmarkHistoryLimit,
	)
}

func (s *Service) ListBenchmarks() ([]BenchmarkResult, error) {
	cutoff := time.Now().UnixMilli() - MaxBenchmarkTimeoutMs - BenchmarkStaleGraceMs
	rows, err := s.cacheDB.Query(
		`SELECT benchmark.id, benchmark.provider_id, benchmark.model_id, benchmark.thinking_level,
		        benchmark.configured_max_tokens, benchmark.metrics_json, benchmark.stop_reason,
		        benchmark.error_message, benchmark.started_at, benchmark.finished_at,
		        CASE
		          WHEN benchmark.status = 'running' AND benchmark.started_at < ? THEN 'unknown'
		          WHEN task_record.status = 'unknown' THEN 'unknown'
		          WHEN task_record.status = 'failed' THEN 'failed'
		          WHEN task_record.status IN ('done', 'partial') THEN task_record.status
		          ELSE benchmark.status
		        END AS effective_status,
		        CASE
		          WHEN benchmark.status = 'running' AND benchmark.started_at < ? THEN 'cancelled'
		          WHEN task_record.status = 'unknown' THEN 'cancelled'
		          WHEN task_record.status = 'failed' THEN 'provider_error'
		          ELSE benchmark.error
		        END AS effective_error
		 FROM `+benchmarkTable+` AS benchmark
		 LEFT JOIN task_record ON task_record.request_id = benchmark.id
		 ORDER BY benchmark.started_at DESC, benchmark.id DESC LIMIT ?`,
		cutoff, cutoff, BenchmarkHistoryLimit,
	)
	if err != nil {
		// Fallback if task_record table hasn't been created in this DB yet.
		rows, err = s.cacheDB.Query(
			`SELECT id, provider_id, model_id, thinking_level, configured_max_tokens,
			        metrics_json, stop_reason, error_message, started_at, finished_at,
			        CASE
			          WHEN status = 'running' AND started_at < ? THEN 'unknown'
			          ELSE status
			        END AS effective_status,
			        CASE
			          WHEN status = 'running' AND started_at < ? THEN 'cancelled'
			          ELSE error
			        END AS effective_error
			 FROM `+benchmarkTable+`
			 ORDER BY started_at DESC, id DESC LIMIT ?`,
			cutoff, cutoff, BenchmarkHistoryLimit,
		)
		if err != nil {
			return nil, err
		}
	}
	defer rows.Close()

	out := make([]BenchmarkResult, 0)
	for rows.Next() {
		var (
			id, providerID, modelID, thinkingLevel, metricsJSON, effectiveStatus string
			configuredMaxTokens                                                  int
			startedAt                                                            int64
			stopReason, errMsg, effectiveErr                                     sql.NullString
			finishedAt                                                           sql.NullInt64
		)
		if err := rows.Scan(
			&id, &providerID, &modelID, &thinkingLevel, &configuredMaxTokens,
			&metricsJSON, &stopReason, &errMsg, &startedAt, &finishedAt,
			&effectiveStatus, &effectiveErr,
		); err != nil {
			return nil, err
		}
		switch effectiveStatus {
		case "running", "done", "partial", "failed", "unknown":
		default:
			effectiveStatus = "unknown"
		}
		var metrics BenchmarkMetrics
		_ = json.Unmarshal([]byte(metricsJSON), &metrics)

		var srPtr, emPtr, errPtr *string
		var finPtr *int64
		if stopReason.Valid {
			v := stopReason.String
			srPtr = &v
		}
		if errMsg.Valid {
			v := errMsg.String
			emPtr = &v
		}
		if effectiveErr.Valid {
			switch effectiveErr.String {
			case "timeout", "output_limit", "provider_error", "cancelled":
				v := effectiveErr.String
				errPtr = &v
			}
		}
		if finishedAt.Valid {
			v := finishedAt.Int64
			finPtr = &v
		}

		out = append(out, BenchmarkResult{
			Message:             benchmarkResultMessage(effectiveStatus),
			ID:                  id,
			RequestID:           id,
			ProviderID:          providerID,
			ModelID:             modelID,
			ThinkingLevel:       thinkingLevel,
			ConfiguredMaxTokens: configuredMaxTokens,
			Status:              effectiveStatus,
			Metrics:             metrics,
			StopReason:          srPtr,
			ErrorMessage:        emPtr,
			Error:               errPtr,
			StartedAt:           startedAt,
			FinishedAt:          finPtr,
			Source:              "pi-sdk",
		})
	}
	return out, rows.Err()
}

func (s *Service) DeleteBenchmarks(body BenchmarkDeleteBody) (int64, error) {
	if len(body.IDs) == 0 || len(body.IDs) > 50 {
		return 0, httpx.BadRequest("测速历史删除参数无效")
	}
	placeholders := make([]string, len(body.IDs))
	args := make([]any, len(body.IDs))
	for i, id := range body.IDs {
		if len(id) < 16 || len(id) > 64 {
			return 0, httpx.BadRequest("测速历史删除参数无效")
		}
		placeholders[i] = "?"
		args[i] = id
	}
	res, err := s.cacheDB.Exec("DELETE FROM "+benchmarkTable+" WHERE id IN ("+strings.Join(placeholders, ",")+")", args...)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

func (s *Service) RunBenchmark(ctx context.Context, payload BenchmarkTaskPayload, report func(tasks.Progress)) (BenchmarkResult, error) {
	if !reRequestID.MatchString(payload.RequestID) || payload.ProviderID == "" || payload.ModelID == "" {
		return BenchmarkResult{}, httpx.BadRequest("Pi 测速载荷无效")
	}
	if payload.TimeoutMs < 1000 || payload.TimeoutMs > MaxBenchmarkTimeoutMs {
		return BenchmarkResult{}, httpx.BadRequest("测速时限超过允许上限")
	}
	if len(payload.Prompt) > 4096 {
		return BenchmarkResult{}, httpx.BadRequest("测速输入超过 4096 字节")
	}

	pm, err := s.resolveProviderModel(payload.ProviderID, payload.ModelID)
	if err != nil {
		return BenchmarkResult{}, err
	}
	if pm.maxTokens < 1 {
		return BenchmarkResult{}, httpx.BadRequest("所选模型未声明 maxTokens，无法安全发起测速")
	}
	configuredMaxTokens := pm.maxTokens
	payload.MaxTokens = configuredMaxTokens

	startedAt := time.Now().UnixMilli()
	if err := s.insertRunningBenchmark(payload, startedAt); err != nil {
		return BenchmarkResult{}, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, time.Duration(payload.TimeoutMs)*time.Millisecond)
	defer cancel()

	start := time.Now()
	var metrics BenchmarkMetrics

	streamMaxTokens := configuredMaxTokens
	if streamMaxTokens > 4096 {
		streamMaxTokens = 4096
	}

	res, streamErr := streamLLM(reqCtx, pm, llmStreamRequest{
		prompt:        payload.Prompt,
		maxTokens:     streamMaxTokens,
		thinkingLevel: payload.ThinkingLevel,
		maxBytes:      BenchmarkOutputLimitBytes,
		onFirstEvent: func() {
			if metrics.FirstEventMs == nil {
				ms := float64(time.Since(start).Microseconds()) / 1000.0
				metrics.FirstEventMs = &ms
			}
		},
		onFirstText: func() {
			if metrics.FirstTextMs == nil {
				ms := float64(time.Since(start).Microseconds()) / 1000.0
				metrics.FirstTextMs = &ms
			}
		},
		onDelta: func(kind, _ string) {
			if kind == "text_delta" && report != nil {
				done := int64(0)
				if metrics.FirstTextMs != nil {
					done = 1
				}
				total := int64(1)
				report(tasks.Progress{
					Current: &done,
					Total:   &total,
					Stage:   fmt.Sprintf("已收到正文；首事件 %s，首正文 %s", formatToSeconds(metrics.FirstEventMs), formatToSeconds(metrics.FirstTextMs)),
				})
			}
		},
	})

	durMs := float64(time.Since(start).Microseconds()) / 1000.0
	metrics.DurationMs = &durMs

	if res.Usage != nil {
		in := res.Usage.Input
		out := res.Usage.Output
		cr := res.Usage.CacheRead
		cw := res.Usage.CacheWrite
		tot := res.Usage.Total
		metrics.InputTokens = &in
		metrics.OutputTokens = &out
		metrics.CacheReadTokens = &cr
		metrics.CacheWriteTokens = &cw
		metrics.TotalTokens = &tot
		if res.Usage.Reasoning != nil {
			rv := *res.Usage.Reasoning
			metrics.ThinkingTokens = &rv
			textOut := out - rv
			if textOut < 0 {
				textOut = 0
			}
			metrics.TextOutputTokens = &textOut
		}
	}

	if metrics.TextOutputTokens != nil && metrics.FirstTextMs != nil && *metrics.DurationMs > *metrics.FirstTextMs {
		tps := float64(*metrics.TextOutputTokens) / ((*metrics.DurationMs - *metrics.FirstTextMs) / 1000.0)
		metrics.OutputTokensPerSecond = &tps
	}

	finalStatus := "done"
	var failurePtr *string
	var stopReasonPtr *string
	var errMsgPtr *string

	if res.StopReason != "" {
		sr := res.StopReason
		stopReasonPtr = &sr
	}
	if res.ErrorMessage != "" {
		em := res.ErrorMessage
		if len(em) > 2000 {
			em = em[:2000]
		}
		errMsgPtr = &em
	}

	switch {
	case res.OutputLimited:
		finalStatus = "partial"
		f := "output_limit"
		failurePtr = &f
		sr := "output_limit"
		stopReasonPtr = &sr
	case streamErr != nil:
		if errors.Is(reqCtx.Err(), context.DeadlineExceeded) {
			finalStatus = "unknown"
			f := "timeout"
			failurePtr = &f
			sr := "timeout"
			stopReasonPtr = &sr
		} else if errors.Is(ctx.Err(), context.Canceled) {
			finalStatus = "unknown"
			f := "cancelled"
			failurePtr = &f
		} else {
			finalStatus = "failed"
			f := "provider_error"
			failurePtr = &f
			if errMsgPtr == nil {
				em := streamErr.Error()
				if len(em) > 2000 {
					em = em[:2000]
				}
				errMsgPtr = &em
			}
		}
	case res.StopReason == "length":
		finalStatus = "partial"
	default:
		finalStatus = "done"
	}

	fin := time.Now().UnixMilli()
	result := BenchmarkResult{
		Message:             benchmarkResultMessage(finalStatus),
		ID:                  payload.RequestID,
		RequestID:           payload.RequestID,
		ProviderID:          payload.ProviderID,
		ModelID:             payload.ModelID,
		ThinkingLevel:       payload.ThinkingLevel,
		ConfiguredMaxTokens: configuredMaxTokens,
		Status:              finalStatus,
		Metrics:             metrics,
		StopReason:          stopReasonPtr,
		ErrorMessage:        errMsgPtr,
		Error:               failurePtr,
		StartedAt:           startedAt,
		FinishedAt:          &fin,
		Source:              "pi-sdk",
	}
	s.updateBenchmarkRecord(result)
	if report != nil {
		done := int64(0)
		if metrics.FirstTextMs != nil {
			done = 1
		}
		total := int64(1)
		report(tasks.Progress{
			Current: &done,
			Total:   &total,
			Stage:   fmt.Sprintf("测速%s；输出上限 %d tokens", finalStatus, configuredMaxTokens),
		})
	}
	return result, nil
}
