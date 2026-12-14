package pi

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sync"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

type Service struct {
	piAgentDir string
	cacheDB    *sql.DB
	runner     *tasks.Runner
	fileMu     sync.Mutex
}

func NewService(cfg *config.Config, runner *tasks.Runner) (*Service, error) {
	conn, err := db.Open(cfg.CacheDatabaseFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(benchmarkSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init pi_benchmark_record schema: %w", err)
	}
	hasErrMsg, err := db.HasColumn(conn, benchmarkTable, "error_message")
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	if !hasErrMsg {
		if _, err := conn.Exec("ALTER TABLE " + benchmarkTable + " ADD COLUMN error_message TEXT"); err != nil {
			_ = conn.Close()
			return nil, err
		}
	}
	if _, err := conn.Exec(labSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init pi_lab_run schema: %w", err)
	}

	svc := &Service{
		piAgentDir: cfg.PiAgentDir,
		cacheDB:    conn,
		runner:     runner,
	}

	if runner != nil {
		runner.Register(TaskKindBenchmark, svc.executeBenchmarkTask)
		runner.Register(TaskKindLab, svc.executeLabTask)
	}

	return svc, nil
}

func (s *Service) Close() error {
	if s == nil || s.cacheDB == nil {
		return nil
	}
	return s.cacheDB.Close()
}

func (s *Service) executeBenchmarkTask(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	var payload BenchmarkTaskPayload
	switch v := rawPayload.(type) {
	case BenchmarkTaskPayload:
		payload = v
	default:
		b, err := json.Marshal(rawPayload)
		if err != nil {
			return tasks.Outcome{}, httpx.BadRequest("Pi 测速任务载荷无效")
		}
		if err := json.Unmarshal(b, &payload); err != nil {
			return tasks.Outcome{}, httpx.BadRequest("Pi 测速任务载荷无效")
		}
	}

	outcome, err := s.RunBenchmark(ctx, payload, report)
	if err != nil {
		return tasks.Outcome{}, err
	}
	if outcome.Status == "failed" || outcome.Status == "running" {
		return tasks.Outcome{}, &tasks.HostError{
			Status:     tasks.StatusFailed,
			HTTPStatus: 500,
			Message:    BenchmarkErrorMessage("provider_error"),
		}
	}
	msg := outcome.Message
	var errPtr *string
	st := tasks.StatusDone
	switch outcome.Status {
	case "unknown":
		st = tasks.StatusUnknown
		errPtr = &msg
	case "partial":
		st = tasks.StatusPartial
	}
	return tasks.Outcome{
		Status:  st,
		Result:  outcome,
		Message: &msg,
		Error:   errPtr,
	}, nil
}

func (s *Service) executeLabTask(ctx context.Context, rawPayload any, _ func(tasks.Progress)) (tasks.Outcome, error) {
	var payload LabPayload
	switch v := rawPayload.(type) {
	case LabPayload:
		payload = v
	default:
		b, err := json.Marshal(rawPayload)
		if err != nil {
			return tasks.Outcome{}, httpx.BadRequest("Pi 实验室任务载荷无效")
		}
		if err := json.Unmarshal(b, &payload); err != nil {
			return tasks.Outcome{}, httpx.BadRequest("Pi 实验室任务载荷无效")
		}
	}

	outcome, err := s.RunLab(ctx, payload)
	if err != nil {
		return tasks.Outcome{}, err
	}
	if outcome.Status == "failed" {
		return tasks.Outcome{}, httpx.BadRequest(outcome.Message)
	}
	msg := outcome.Message
	var errPtr *string
	st := tasks.StatusDone
	switch outcome.Status {
	case "unknown":
		st = tasks.StatusUnknown
		errPtr = &msg
	case "partial":
		st = tasks.StatusPartial
	}
	return tasks.Outcome{
		Status:  st,
		Result:  outcome,
		Message: &msg,
		Error:   errPtr,
	}, nil
}
