package tasks

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/httpx"
)

const (
	ResponseThreshold = 5 * time.Second
	ProgressThrottle  = 300 * time.Millisecond
	HistoryKeep       = 200
	MaxConcurrency    = 4
)

// Progress matches TaskProgress schema.
type Progress struct {
	Stage   string `json:"stage,omitempty"`
	Current *int64 `json:"current,omitempty"`
	Total   *int64 `json:"total,omitempty"`
	Message string `json:"message,omitempty"`
}

// Accepted matches TaskAccepted schema (returned on HTTP 202).
type Accepted struct {
	TaskID    string  `json:"taskId"`
	Kind      string  `json:"kind"`
	Status    string  `json:"status"`
	StartedAt float64 `json:"startedAt"`
}

// Outcome is returned by a task executor function.
type Outcome struct {
	Status  Status // StatusDone or StatusPartial
	Result  any
	Message *string
	Error   *string
}

// HostError allows a task executor to specify an HTTP status and task status on failure.
type HostError struct {
	Status     Status
	HTTPStatus int
	Message    string
}

func (e *HostError) Error() string { return e.Message }

// Executor runs a single background task inside a goroutine.
type Executor func(ctx context.Context, payload any, reportProgress func(Progress)) (Outcome, error)

// SubmitRequest describes a task submission.
type SubmitRequest struct {
	Kind       string
	Target     string
	LockTarget string
	Payload    any
	RequestID  string
	Executor   Executor // If nil, looks up by Kind in Runner registry.
}

type SubmitKind string

const (
	SubmitCompleted SubmitKind = "completed"
	SubmitAccepted  SubmitKind = "accepted"
	SubmitConflict  SubmitKind = "conflict"
	SubmitFailed    SubmitKind = "failed"
	SubmitUnknown   SubmitKind = "unknown"
)

type SubmitResult struct {
	Kind       SubmitKind
	Outcome    Outcome
	Accepted   *Accepted
	Message    string
	HTTPStatus int
}

type runningTask struct {
	taskID            string
	cancel            context.CancelFunc
	lastProgressWrite time.Time
	cancelled         bool
	done              chan struct{}
}

// Runner manages in-process goroutine execution of background tasks with SQLite persistence.
type Runner struct {
	store       *Store
	threshold   time.Duration
	sem         chan struct{}
	mu          sync.Mutex
	shuttingDn  bool
	running     map[string]*runningTask
	executors   map[string]Executor
}

func NewRunner(store *Store, threshold time.Duration) *Runner {
	if threshold <= 0 {
		threshold = ResponseThreshold
	}
	return &Runner{
		store:     store,
		threshold: threshold,
		sem:       make(chan struct{}, MaxConcurrency),
		running:   make(map[string]*runningTask),
		executors: make(map[string]Executor),
	}
}

func (r *Runner) Store() *Store { return r.store }

func (r *Runner) Register(kind string, exec Executor) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.executors[kind] = exec
}

func (r *Runner) RecoverInterrupted() int {
	return r.store.MarkInterrupted(nowSeconds())
}

func nowSeconds() float64 {
	return float64(time.Now().UnixMilli()) / 1000.0
}

func (r *Runner) Submit(req SubmitRequest) SubmitResult {
	r.mu.Lock()
	if r.shuttingDn {
		r.mu.Unlock()
		return SubmitResult{Kind: SubmitConflict, Message: "服务正在关闭，未开始新的操作"}
	}
	execFn := req.Executor
	if execFn == nil {
		execFn = r.executors[req.Kind]
	}
	r.mu.Unlock()

	if execFn == nil {
		return SubmitResult{Kind: SubmitFailed, Message: "未注册的任务类型：" + req.Kind, HTTPStatus: 500}
	}

	fp := PayloadFingerprint(req.Payload)
	lockTarget := req.LockTarget
	if lockTarget == "" {
		lockTarget = req.Target
	}

	if req.RequestID != "" {
		if existing, _ := r.store.FindByRequestID(req.RequestID); existing != nil {
			return r.replay(existing, req, fp, lockTarget)
		}
	}
	if active, _ := r.store.FindActive(lockTarget); active != nil {
		return SubmitResult{
			Kind:    SubmitConflict,
			Message: "该目标已有任务在执行，请等它结束或先在任务里查看",
		}
	}

	startedAt := nowSeconds()
	taskID := uuid.NewString()
	var reqIDPtr, fpPtr *string
	if req.RequestID != "" {
		rid := req.RequestID
		reqIDPtr = &rid
		fpPtr = &fp
	}
	if err := r.store.Insert(StoredRow{
		ID:                 taskID,
		RequestID:          reqIDPtr,
		RequestFingerprint: fpPtr,
		Kind:               req.Kind,
		Target:             req.Target,
		LockTarget:         lockTarget,
		StartedAt:          startedAt,
	}); err != nil {
		if req.RequestID != "" {
			if existing, _ := r.store.FindByRequestID(req.RequestID); existing != nil {
				return r.replay(existing, req, fp, lockTarget)
			}
		}
		return SubmitResult{Kind: SubmitConflict, Message: err.Error()}
	}

	ctx, cancel := context.WithCancel(context.Background())
	rt := &runningTask{
		taskID: taskID,
		cancel: cancel,
		done:   make(chan struct{}),
	}
	r.mu.Lock()
	r.running[taskID] = rt
	r.mu.Unlock()

	go r.execute(ctx, rt, req, execFn)

	timer := time.NewTimer(r.threshold)
	defer timer.Stop()

	select {
	case <-rt.done:
		final, _ := r.store.Get(taskID)
		if final == nil {
			return SubmitResult{Kind: SubmitUnknown, Message: "任务记录丢失，请重新读取目标确认结果"}
		}
		return rowToSubmitResult(final)
	case <-timer.C:
		row, _ := r.store.Get(taskID)
		acc := &Accepted{
			TaskID:    taskID,
			Kind:      req.Kind,
			Status:    "running",
			StartedAt: startedAt,
		}
		if row != nil {
			acc.StartedAt = row.StartedAt
		}
		return SubmitResult{Kind: SubmitAccepted, Accepted: acc}
	}
}

func (r *Runner) execute(ctx context.Context, rt *runningTask, req SubmitRequest, execFn Executor) {
	defer func() {
		r.mu.Lock()
		delete(r.running, rt.taskID)
		r.mu.Unlock()
		close(rt.done)
	}()

	// Acquire bounded concurrency slot.
	select {
	case r.sem <- struct{}{}:
		defer func() { <-r.sem }()
	case <-ctx.Done():
		r.finishCancelledOrUnknown(rt)
		return
	}

	outcome, err := execFn(ctx, req.Payload, func(p Progress) {
		r.writeProgress(rt, p)
	})
	if err != nil {
		r.mu.Lock()
		cancelled := rt.cancelled
		r.mu.Unlock()
		if cancelled {
			msg := "任务已手动停止"
			r.finish(rt.taskID, FinishInput{
				Status:     StatusCancelled,
				Message:    &msg,
				Error:      &msg,
				FinishedAt: nowSeconds(),
			})
			return
		}
		status := StatusFailed
		httpStatus := 500
		var herr *HostError
		var pub *httpx.PublicError
		if errors.As(err, &herr) {
			if herr.Status != "" {
				status = herr.Status
			}
			if herr.HTTPStatus > 0 {
				httpStatus = herr.HTTPStatus
			}
		} else if errors.As(err, &pub) {
			httpStatus = pub.Status
		} else if ctx.Err() != nil {
			status = StatusUnknown
		}
		errMsg := err.Error()
		r.finish(rt.taskID, FinishInput{
			Status:      status,
			Error:       &errMsg,
			ErrorStatus: &httpStatus,
			FinishedAt:  nowSeconds(),
		})
		return
	}

	st := outcome.Status
	if st == "" {
		st = StatusDone
	}
	r.finish(rt.taskID, FinishInput{
		Status:     st,
		Result:     outcome.Result,
		Message:    outcome.Message,
		Error:      outcome.Error,
		FinishedAt: nowSeconds(),
	})
}

func (r *Runner) finishCancelledOrUnknown(rt *runningTask) {
	r.mu.Lock()
	cancelled := rt.cancelled
	r.mu.Unlock()
	if cancelled {
		msg := "任务已手动停止"
		r.finish(rt.taskID, FinishInput{
			Status:     StatusCancelled,
			Message:    &msg,
			Error:      &msg,
			FinishedAt: nowSeconds(),
		})
		return
	}
	msg := "服务关闭，结果未知，请重新读取目标确认"
	r.finish(rt.taskID, FinishInput{
		Status:     StatusUnknown,
		Error:      &msg,
		FinishedAt: nowSeconds(),
	})
}

func (r *Runner) writeProgress(rt *runningTask, p Progress) {
	now := time.Now()
	r.mu.Lock()
	if now.Sub(rt.lastProgressWrite) < ProgressThrottle {
		r.mu.Unlock()
		return
	}
	rt.lastProgressWrite = now
	r.mu.Unlock()
	if b, err := json.Marshal(p); err == nil {
		r.store.UpdateProgress(rt.taskID, string(b), nowSeconds())
	}
}

func (r *Runner) finish(taskID string, in FinishInput) {
	r.store.Finish(taskID, in)
	r.store.PruneFinished(HistoryKeep)
}

func (r *Runner) replay(row *StoredRow, req SubmitRequest, fp, lockTarget string) SubmitResult {
	sameFP := row.RequestFingerprint != nil && *row.RequestFingerprint == fp
	if row.Kind != req.Kind || row.Target != req.Target || row.LockTarget != lockTarget || !sameFP {
		return SubmitResult{
			Kind:    SubmitConflict,
			Message: "该请求标识已用于不同任务类型、目标或载荷",
		}
	}
	if row.Status == StatusRunning {
		return SubmitResult{
			Kind: SubmitAccepted,
			Accepted: &Accepted{
				TaskID:    row.ID,
				Kind:      row.Kind,
				Status:    "running",
				StartedAt: row.StartedAt,
			},
		}
	}
	return rowToSubmitResult(row)
}

func rowToSubmitResult(row *StoredRow) SubmitResult {
	switch row.Status {
	case StatusUnknown:
		msg := "结果无法确认，请重新读取目标"
		if row.Error != nil && *row.Error != "" {
			msg = *row.Error
		}
		return SubmitResult{Kind: SubmitUnknown, Message: msg}
	case StatusFailed:
		msg := "操作失败"
		if row.Error != nil && *row.Error != "" {
			msg = *row.Error
		}
		st := 500
		if row.ErrorStatus != nil {
			st = *row.ErrorStatus
		}
		return SubmitResult{Kind: SubmitFailed, Message: msg, HTTPStatus: st}
	case StatusCancelled:
		msg := "任务已停止"
		if row.Error != nil && *row.Error != "" {
			msg = *row.Error
		}
		return SubmitResult{Kind: SubmitFailed, Message: msg, HTTPStatus: 409}
	default:
		var parsed any
		if row.Result != nil {
			_ = json.Unmarshal([]byte(*row.Result), &parsed)
		}
		st := StatusDone
		if row.Status == StatusPartial {
			st = StatusPartial
		}
		return SubmitResult{
			Kind: SubmitCompleted,
			Outcome: Outcome{
				Status:  st,
				Result:  parsed,
				Message: row.Message,
			},
		}
	}
}

// Cancel stops a running task. Returns kind: "cancelled" | "not_found" | "not_running".
func (r *Runner) Cancel(taskID string) (string, string) {
	r.mu.Lock()
	rt, ok := r.running[taskID]
	if ok {
		rt.cancelled = true
		r.mu.Unlock()
		rt.cancel()
		return "cancelled", "已请求停止任务"
	}
	r.mu.Unlock()

	row, _ := r.store.Get(taskID)
	if row == nil {
		return "not_found", "没有找到该任务记录"
	}
	if row.Status != StatusRunning {
		return "not_running", "任务已结束，无需停止"
	}
	msg := "任务已手动停止"
	r.finish(taskID, FinishInput{
		Status:     StatusCancelled,
		Message:    &msg,
		Error:      &msg,
		FinishedAt: nowSeconds(),
	})
	return "cancelled", "已停止任务"
}

// Shutdown cancels all active tasks and marks them unknown.
func (r *Runner) Shutdown() {
	r.mu.Lock()
	r.shuttingDn = true
	active := make([]*runningTask, 0, len(r.running))
	for _, rt := range r.running {
		active = append(active, rt)
	}
	r.mu.Unlock()

	msg := "服务关闭，结果未知，请重新读取目标确认"
	now := nowSeconds()
	for _, rt := range active {
		rt.cancel()
		r.store.Finish(rt.taskID, FinishInput{
			Status:     StatusUnknown,
			Error:      &msg,
			FinishedAt: now,
		})
	}
}

// RespondOutcome writes the standardized HTTP response for a SubmitResult,
// matching TS respondTaskOutcome / toTaskHttpResponse.
func RespondOutcome(w http.ResponseWriter, res SubmitResult, completedStatus int, transform func(Outcome) any) {
	switch res.Kind {
	case SubmitCompleted:
		body := res.Outcome.Result
		if transform != nil {
			body = transform(res.Outcome)
		}
		if completedStatus == 0 {
			completedStatus = http.StatusOK
		}
		httpx.WriteJSON(w, completedStatus, body)
	case SubmitAccepted:
		httpx.WriteJSON(w, http.StatusAccepted, res.Accepted)
	case SubmitConflict:
		httpx.WriteJSON(w, http.StatusConflict, map[string]any{
			"message":         res.Message,
			"executionStatus": "not_started",
		})
	case SubmitUnknown:
		httpx.WriteJSON(w, http.StatusConflict, map[string]any{
			"message":         res.Message,
			"executionStatus": "unknown",
		})
	case SubmitFailed:
		st := res.HTTPStatus
		if st != 400 && st != 403 && st != 404 && st != 409 {
			st = 500
		}
		httpx.WriteJSON(w, st, map[string]any{
			"message":         res.Message,
			"executionStatus": "failed",
		})
	}
}
