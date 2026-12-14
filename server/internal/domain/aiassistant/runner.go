package aiassistant

import (
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"

	"hostdeck/server/internal/httpx"
)

const (
	executionEventLimit = 2000
	executionRetention  = 10 * time.Minute

	historyFailedDone    = "回答已完成，但会话历史保存失败"
	historyFailedUnknown = "结果未知，且会话历史保存失败"
)

// ExecutionPersistence abstracts SQLite persistence for ai-assistant, ai-topic, and ai-call.
type ExecutionPersistence struct {
	HasRequest  func(requestID string) (bool, error)
	StartRun    func(sessionID string, userMsg HistoryMessage, requestID *string) error
	SaveAnswer  func(sessionID string, answer string) error
	FinishRun   func(sessionID string, status string, answer *string) error
	SaveContext func(sessionID string) error
}

type ExecutionObserver struct {
	OnEvent func(ev ExecutionEvent)
	OnEnd   func()
}

type executionState struct {
	id            string
	sessionID     string
	requestID     *string
	prompt        string
	session       StreamableSession
	persistence   ExecutionPersistence
	status        string // "running" | "done" | "unknown"
	cancelled     bool
	cancelMessage *string
	answer        *string
	message       *string
	startedAt     int64
	finishedAt    *int64
	events        []ExecutionEvent
	observers     map[int]*ExecutionObserver
	nextObsID     int
	finished      bool
}

type StartExecutionInput struct {
	Session     StreamableSession
	SessionID   string
	Prompt      string
	RequestID   *string
	Persistence *ExecutionPersistence
}

type StartExecutionResult struct {
	Execution ExecutionSnapshot
	Reused    bool
}

type runner struct {
	mu               sync.Mutex
	executions       map[string]*executionState
	byRequestID      map[string]string
	runningBySession map[string]string
	inFlight         map[string]bool
}

func newRunner() *runner {
	return &runner{
		executions:       make(map[string]*executionState),
		byRequestID:      make(map[string]string),
		runningBySession: make(map[string]string),
		inFlight:         make(map[string]bool),
	}
}

func (r *runner) isSessionRunning(sessionID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.inFlight[sessionID]
}

func (r *runner) runningExecutionID(sessionID string) *string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if id, ok := r.runningBySession[sessionID]; ok {
		return &id
	}
	return nil
}

func (r *runner) toSnapshotLocked(e *executionState) ExecutionSnapshot {
	return ExecutionSnapshot{
		ID:         e.id,
		SessionID:  e.sessionID,
		Status:     e.status,
		Cancelled:  e.cancelled,
		Prompt:     e.prompt,
		Answer:     e.answer,
		Message:    e.message,
		StartedAt:  e.startedAt,
		FinishedAt: e.finishedAt,
		EventCount: len(e.events),
	}
}

func (r *runner) evictExpiredLocked(nowMs int64) {
	retMs := executionRetention.Milliseconds()
	for id, e := range r.executions {
		if !e.finished {
			continue
		}
		fin := nowMs
		if e.finishedAt != nil {
			fin = *e.finishedAt
		}
		if nowMs-fin <= retMs {
			continue
		}
		delete(r.executions, id)
		if e.requestID != nil {
			delete(r.byRequestID, *e.requestID)
		}
	}
}

func (r *runner) emit(e *executionState, ev ExecutionEvent) {
	r.mu.Lock()
	e.events = append(e.events, ev)
	if len(e.events) > executionEventLimit {
		e.events = e.events[len(e.events)-executionEventLimit:]
	}
	obs := make([]*ExecutionObserver, 0, len(e.observers))
	for _, o := range e.observers {
		obs = append(obs, o)
	}
	r.mu.Unlock()
	for _, o := range obs {
		o.OnEvent(ev)
	}
}

func (r *runner) complete(e *executionState, status string, message *string) {
	now := time.Now().UnixMilli()
	r.mu.Lock()
	e.status = status
	e.message = message
	e.finishedAt = &now
	e.finished = true
	delete(r.runningBySession, e.sessionID)
	delete(r.inFlight, e.sessionID)
	obs := make([]*ExecutionObserver, 0, len(e.observers))
	for _, o := range e.observers {
		obs = append(obs, o)
	}
	e.observers = make(map[int]*ExecutionObserver)
	r.mu.Unlock()
	for _, o := range obs {
		o.OnEnd()
	}
}

func (r *runner) persistFinish(e *executionState, status string) *string {
	var err error
	if e.persistence.FinishRun != nil {
		err = e.persistence.FinishRun(e.sessionID, status, e.answer)
	}
	if err == nil && e.persistence.SaveContext != nil {
		err = e.persistence.SaveContext(e.sessionID)
	}
	if err != nil {
		log.Printf("[hostdeck] AI 助手历史保存失败（会话 %s，终态 %s）：%v", e.sessionID, status, err)
		msg := historyFailedUnknown
		if status == "done" {
			msg = historyFailedDone
		}
		return &msg
	}
	return nil
}

func (r *runner) persistAnswer(e *executionState) {
	ans := e.session.GetLastAssistantText()
	if ans == nil || *ans == "" {
		return
	}
	r.mu.Lock()
	e.answer = ans
	r.mu.Unlock()
	if e.persistence.SaveAnswer != nil {
		if err := e.persistence.SaveAnswer(e.sessionID, *ans); err != nil {
			log.Printf("[hostdeck] AI 助手中间结果落盘失败（会话 %s）：%v", e.sessionID, err)
		}
	}
}

func (r *runner) runExecution(e *executionState) {
	unsub := e.session.Subscribe(func(ev ExecutionEvent) {
		r.emit(e, ev)
		if ev.Type == "message_end" {
			if m, ok := ev.Data.(map[string]any); ok && m["role"] == "assistant" {
				r.persistAnswer(e)
			}
		}
	})

	status := "unknown"
	var msg *string

	err := e.session.Prompt(e.prompt)
	ans := e.session.GetLastAssistantText()
	r.mu.Lock()
	e.answer = ans
	cancelled := e.cancelled
	cancelMsg := e.cancelMessage
	r.mu.Unlock()

	if err != nil {
		errText := err.Error()
		if errText == "" {
			errText = "助手执行失败，请重新读取确认"
		}
		r.emit(e, ExecutionEvent{
			Type: "error",
			Data: map[string]any{"message": errText},
		})
		msg = r.persistFinish(e, "unknown")
		if msg == nil {
			if cancelled {
				if cancelMsg != nil {
					msg = cancelMsg
				} else {
					fallback := "已停止，结果未知"
					msg = &fallback
				}
			} else {
				fallback := "执行未完成，结果未知"
				msg = &fallback
			}
		}
	} else if cancelled {
		msg = r.persistFinish(e, "unknown")
		if msg == nil {
			if cancelMsg != nil {
				msg = cancelMsg
			} else {
				fallback := "已停止，结果未知"
				msg = &fallback
			}
		}
	} else {
		status = "done"
		msg = r.persistFinish(e, "done")
	}

	unsub()

	doneStatus := "unknown"
	if status == "done" {
		doneStatus = "done"
	}
	donePayload := map[string]any{
		"status":    doneStatus,
		"sessionId": e.sessionID,
	}
	if msg != nil && *msg != "" {
		donePayload["message"] = *msg
	}
	r.emit(e, ExecutionEvent{
		Type: "done",
		Data: donePayload,
	})
	r.complete(e, status, msg)
}

func (r *runner) startExecution(input StartExecutionInput, defaultPersistence ExecutionPersistence) (StartExecutionResult, error) {
	now := time.Now().UnixMilli()
	persistence := defaultPersistence
	if input.Persistence != nil {
		persistence = *input.Persistence
	}

	r.mu.Lock()
	r.evictExpiredLocked(now)
	if input.RequestID != nil && *input.RequestID != "" {
		if existingID, ok := r.byRequestID[*input.RequestID]; ok {
			if existing, ok := r.executions[existingID]; ok {
				snap := r.toSnapshotLocked(existing)
				r.mu.Unlock()
				return StartExecutionResult{Execution: snap, Reused: true}, nil
			}
		}
		r.mu.Unlock()
		if persistence.HasRequest != nil {
			has, err := persistence.HasRequest(*input.RequestID)
			if err != nil {
				return StartExecutionResult{}, err
			}
			if has {
				return StartExecutionResult{}, httpx.Conflict("该请求标识已经提交过，结果未知，不能重复执行")
			}
		}
		r.mu.Lock()
	}

	if r.inFlight[input.SessionID] {
		r.mu.Unlock()
		return StartExecutionResult{}, httpx.Conflict("该会话正在执行中，请等待结束或新建对话")
	}
	r.inFlight[input.SessionID] = true
	r.mu.Unlock()

	if persistence.StartRun != nil {
		if err := persistence.StartRun(input.SessionID, HistoryMessage{Role: "user", Text: input.Prompt}, input.RequestID); err != nil {
			r.mu.Lock()
			delete(r.inFlight, input.SessionID)
			r.mu.Unlock()
			return StartExecutionResult{}, err
		}
	}

	execState := &executionState{
		id:          fmt.Sprintf("exec-%s", uuid.NewString()),
		sessionID:   input.SessionID,
		requestID:   input.RequestID,
		prompt:      input.Prompt,
		session:     input.Session,
		persistence: persistence,
		status:      "running",
		startedAt:   now,
		events:      make([]ExecutionEvent, 0),
		observers:   make(map[int]*ExecutionObserver),
	}

	r.mu.Lock()
	r.executions[execState.id] = execState
	if input.RequestID != nil && *input.RequestID != "" {
		r.byRequestID[*input.RequestID] = execState.id
	}
	r.runningBySession[input.SessionID] = execState.id
	snap := r.toSnapshotLocked(execState)
	r.mu.Unlock()

	go r.runExecution(execState)
	return StartExecutionResult{Execution: snap, Reused: false}, nil
}

func (r *runner) getExecution(executionID string) (ExecutionSnapshot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.evictExpiredLocked(time.Now().UnixMilli())
	e, ok := r.executions[executionID]
	if !ok {
		return ExecutionSnapshot{}, httpx.NotFound("执行不存在或已过期")
	}
	return r.toSnapshotLocked(e), nil
}

func (r *runner) findExecutionByRequestID(requestID string) *ExecutionSnapshot {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.evictExpiredLocked(time.Now().UnixMilli())
	execID, ok := r.byRequestID[requestID]
	if !ok {
		return nil
	}
	e, ok := r.executions[execID]
	if !ok {
		return nil
	}
	snap := r.toSnapshotLocked(e)
	return &snap
}

func (r *runner) stopExecution(executionID string) (ExecutionSnapshot, error) {
	r.mu.Lock()
	e, ok := r.executions[executionID]
	if !ok {
		r.mu.Unlock()
		return ExecutionSnapshot{}, httpx.NotFound("执行不存在或已过期")
	}
	if e.finished {
		r.mu.Unlock()
		return ExecutionSnapshot{}, httpx.Conflict("执行已结束，无法停止")
	}
	e.cancelled = true
	msg := "已停止，结果未知"
	e.cancelMessage = &msg
	sess := e.session
	snap := r.toSnapshotLocked(e)
	r.mu.Unlock()

	sess.Abort()
	return snap, nil
}

func (r *runner) onSessionDisposed(sessionID string) {
	r.mu.Lock()
	execID, ok := r.runningBySession[sessionID]
	if !ok {
		r.mu.Unlock()
		return
	}
	e, ok := r.executions[execID]
	if !ok || e.finished {
		r.mu.Unlock()
		return
	}
	e.cancelled = true
	msg := "会话已丢弃，结果未知"
	e.cancelMessage = &msg
	sess := e.session
	r.mu.Unlock()

	sess.Abort()
}

func (r *runner) subscribeExecution(executionID string, obs *ExecutionObserver) (replay []ExecutionEvent, alreadyEnded bool, unsub func(), err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.evictExpiredLocked(time.Now().UnixMilli())
	e, ok := r.executions[executionID]
	if !ok {
		return nil, false, nil, httpx.NotFound("执行不存在或已过期")
	}
	replay = make([]ExecutionEvent, len(e.events))
	copy(replay, e.events)
	if e.finished {
		return replay, true, func() {}, nil
	}
	id := e.nextObsID
	e.nextObsID++
	e.observers[id] = obs
	unsub = func() {
		r.mu.Lock()
		delete(e.observers, id)
		r.mu.Unlock()
	}
	return replay, false, unsub, nil
}

// StreamExecutionSSE subscribes to an execution and writes SSE frames until completion or client disconnect.
// Client disconnect only unsubscribes; it never aborts the execution.
func (s *Service) StreamExecutionSSE(w http.ResponseWriter, r *http.Request, executionID string) error {
	ch := make(chan ExecutionEvent, 256)
	doneCh := make(chan struct{})
	var closeOnce sync.Once
	closeDone := func() {
		closeOnce.Do(func() { close(doneCh) })
	}

	obs := &ExecutionObserver{
		OnEvent: func(ev ExecutionEvent) {
			select {
			case ch <- ev:
			default:
			}
		},
		OnEnd: closeDone,
	}

	replay, ended, unsub, err := s.runner.subscribeExecution(executionID, obs)
	if err != nil {
		return err
	}
	defer unsub()

	sse, err := httpx.StartSSE(w)
	if err != nil {
		return err
	}
	for _, ev := range replay {
		if err := sse.SendEvent(ev.Type, ev.Data); err != nil {
			return nil
		}
	}
	if ended {
		return nil
	}

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return nil
		case ev := <-ch:
			if err := sse.SendEvent(ev.Type, ev.Data); err != nil {
				return nil
			}
		case <-doneCh:
			for {
				select {
				case ev := <-ch:
					_ = sse.SendEvent(ev.Type, ev.Data)
				default:
					return nil
				}
			}
		}
	}
}

// StreamSessionSSE starts an execution, sets x-ai-assistant-execution-id header, and streams SSE events.
func (s *Service) StreamSessionSSE(w http.ResponseWriter, r *http.Request, input StartExecutionInput) error {
	started, err := s.runner.startExecution(input, s.assistantPersistence())
	if err != nil {
		return err
	}
	w.Header().Set("x-ai-assistant-execution-id", started.Execution.ID)
	return s.StreamExecutionSSE(w, r, started.Execution.ID)
}
