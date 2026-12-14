package aiassistant

import (
	"database/sql"
	"sync"
	"time"

	"github.com/google/uuid"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const sessionIdleMs = 30 * 60 * 1000

var topicBuiltinTools = []string{"read", "grep", "ls"}

type cachedSession struct {
	session    *AgentSession
	lastUsedAt int64
	isTopic    bool
}

// Service owns both ai-assistant and ai-topic state, SQLite tables, sessions, and execution runner.
type Service struct {
	cfg    *config.Config
	db     *sql.DB
	runner *runner

	mu            sync.Mutex
	port          int
	sessions      map[string]*cachedSession
	topicContexts map[string]*TopicRunContext
}

// NewService opens the settings SQLite database, initializes ai-assistant and ai-topic tables,
// marks orphan running runs as unknown, and returns a ready Service.
func NewService(cfg *config.Config) (*Service, error) {
	conn, err := db.Open(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	if err := initSettingsTables(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := initSessionTable(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := initTopicTables(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}
	port, _ := config.ResolveServerPort(cfg.ProjectRoot, "prod")
	if port <= 0 {
		port = 51510
	}
	return &Service{
		cfg:           cfg,
		db:            conn,
		runner:        newRunner(),
		port:          port,
		sessions:      make(map[string]*cachedSession),
		topicContexts: make(map[string]*TopicRunContext),
	}, nil
}

// SetPort updates the loopback HTTP port used by call_hostdeck_api.
func (s *Service) SetPort(port int) {
	if port <= 0 {
		return
	}
	s.mu.Lock()
	s.port = port
	s.mu.Unlock()
}

// ResolvePort returns the active loopback port for call_hostdeck_api.
func (s *Service) ResolvePort() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.port
}

// Close disposes all active sessions and closes the SQLite database.
func (s *Service) Close() error {
	s.mu.Lock()
	ids := make([]string, 0, len(s.sessions))
	for id := range s.sessions {
		ids = append(ids, id)
	}
	s.mu.Unlock()
	for _, id := range ids {
		s.DisposeSession(id)
	}
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

// --- Runner public delegations (also used by aicall) ---

func (s *Service) GetExecution(executionID string) (ExecutionSnapshot, error) {
	return s.runner.getExecution(executionID)
}

func (s *Service) StopExecution(executionID string) (ExecutionSnapshot, error) {
	return s.runner.stopExecution(executionID)
}

func (s *Service) RunningExecutionID(sessionID string) *string {
	return s.runner.runningExecutionID(sessionID)
}

func (s *Service) FindExecutionByRequestID(requestID string) *ExecutionSnapshot {
	return s.runner.findExecutionByRequestID(requestID)
}

// --- Session management ---

func (s *Service) cleanupIdleSessionsLocked(nowMs int64) {
	for id, entry := range s.sessions {
		if nowMs-entry.lastUsedAt <= sessionIdleMs {
			continue
		}
		if s.runner.isSessionRunning(id) {
			continue
		}
		delete(s.sessions, id)
		entry.session.Dispose()
	}
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func (s *Service) createAssistantSession(settings AssistantSettingsResponse) (string, *AgentSession, error) {
	now := time.Now().UnixMilli()
	s.mu.Lock()
	s.cleanupIdleSessionsLocked(now)
	s.mu.Unlock()

	sysPrompt := DefaultAssistantSystemPrompt
	if settings.Settings.SystemPrompt != nil {
		sysPrompt = *settings.Settings.SystemPrompt
	}
	sess, err := s.BuildSession(BuildSessionOptions{
		ProviderID:    derefStr(settings.Settings.ProviderID),
		ModelID:       derefStr(settings.Settings.ModelID),
		ThinkingLevel: derefStr(settings.Settings.ThinkingLevel),
		SystemPrompt:  sysPrompt,
		CustomTools:   []ToolDef{s.NewCallHostDeckAPITool()},
		EnabledTools:  settings.Settings.EnabledTools,
	})
	if err != nil {
		return "", nil, err
	}
	sessionID := uuid.NewString()
	if err := s.saveSessionRecord(sessionID, settings, "idle", now, now); err != nil {
		sess.Dispose()
		return "", nil, err
	}
	s.mu.Lock()
	s.sessions[sessionID] = &cachedSession{
		session:    sess,
		lastUsedAt: now,
		isTopic:    false,
	}
	s.mu.Unlock()
	return sessionID, sess, nil
}

func (s *Service) getCachedSession(sessionID string) (*AgentSession, error) {
	now := time.Now().UnixMilli()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cleanupIdleSessionsLocked(now)
	entry, ok := s.sessions[sessionID]
	if !ok {
		return nil, httpx.NotFound("会话不存在或已过期，请新建会话")
	}
	entry.lastUsedAt = now
	return entry.session, nil
}

func (s *Service) topicRunContext(topicID string) *TopicRunContext {
	s.mu.Lock()
	defer s.mu.Unlock()
	if existing, ok := s.topicContexts[topicID]; ok {
		return existing
	}
	created := &TopicRunContext{}
	s.topicContexts[topicID] = created
	return created
}

func (s *Service) getOrCreateTopicSession(topicID, entriesText string) (*AgentSession, error) {
	now := time.Now().UnixMilli()
	s.mu.Lock()
	s.cleanupIdleSessionsLocked(now)
	if cached, ok := s.sessions[topicID]; ok {
		cached.lastUsedAt = now
		s.mu.Unlock()
		return cached.session, nil
	}
	s.mu.Unlock()

	settings, err := s.GetTopicSettings()
	if err != nil {
		return nil, err
	}
	runCtx := s.topicRunContext(topicID)
	customTools := append([]ToolDef{s.NewCallHostDeckAPITool()}, s.createTopicToolset(topicID, runCtx)...)
	sess, err := s.BuildSession(BuildSessionOptions{
		ProviderID:    derefStr(settings.Settings.ProviderID),
		ModelID:       derefStr(settings.Settings.ModelID),
		ThinkingLevel: derefStr(settings.Settings.ThinkingLevel),
		SystemPrompt:  BuildTopicSystemPrompt(settings),
		CustomTools:   customTools,
		EnabledTools:  topicBuiltinTools,
		EntriesText:   entriesText,
		EntriesErrMsg: "话题历史无法读取，不能继续对话",
	})
	if err != nil {
		return nil, err
	}
	s.saveTopicSettingsSnapshot(topicID, settings)
	s.mu.Lock()
	s.sessions[topicID] = &cachedSession{
		session:    sess,
		lastUsedAt: now,
		isTopic:    true,
	}
	s.mu.Unlock()
	return sess, nil
}

func (s *Service) disposeIdleTopicSessions() {
	s.mu.Lock()
	var toDispose []string
	for id, entry := range s.sessions {
		if entry.isTopic && !s.runner.isSessionRunning(id) {
			toDispose = append(toDispose, id)
		}
	}
	s.mu.Unlock()
	for _, id := range toDispose {
		s.DisposeSession(id)
	}
}

func (s *Service) serializeTopicSession(topicID string) string {
	s.mu.Lock()
	entry, ok := s.sessions[topicID]
	s.mu.Unlock()
	if !ok {
		return ""
	}
	return entry.session.SerializeEntries()
}

func (s *Service) DisposeSession(sessionID string) {
	s.mu.Lock()
	delete(s.topicContexts, sessionID)
	entry, ok := s.sessions[sessionID]
	if ok {
		delete(s.sessions, sessionID)
	}
	s.mu.Unlock()
	if ok {
		entry.session.Dispose()
	}
	s.runner.onSessionDisposed(sessionID)
}

// --- Persistence adapters ---

func (s *Service) assistantPersistence() ExecutionPersistence {
	return ExecutionPersistence{
		HasRequest: func(requestID string) (bool, error) {
			snap, err := s.findSessionByRequestID(requestID)
			return snap != nil, err
		},
		StartRun: func(sessionID string, userMsg HistoryMessage, requestID *string) error {
			return s.startSessionRunRecord(sessionID, userMsg, requestID)
		},
		SaveAnswer: func(sessionID string, answer string) error {
			return s.saveSessionAnswerRecord(sessionID, answer)
		},
		FinishRun: func(sessionID string, status string, answer *string) error {
			return s.finishSessionRunRecord(sessionID, status, answer)
		},
	}
}

func (s *Service) topicPersistence() ExecutionPersistence {
	return ExecutionPersistence{
		HasRequest: func(requestID string) (bool, error) {
			return s.findTopicByRequestID(requestID)
		},
		StartRun: func(topicID string, userMsg HistoryMessage, requestID *string) error {
			ctx := s.topicRunContext(topicID)
			if ctx.CurrentThreadID == nil || *ctx.CurrentThreadID == "" {
				return httpx.Conflict("没有记录本次提问的线程，无法开始执行")
			}
			body := userMsg.Text
			if ctx.UserText != nil {
				body = *ctx.UserText
			}
			if _, err := s.AppendTopicMessage(topicID, *ctx.CurrentThreadID, "user", body, requestID); err != nil {
				return err
			}
			return s.startTopicRunRecord(topicID, "running", requestID)
		},
		SaveAnswer: func(string, string) error { return nil },
		FinishRun: func(topicID string, status string, answer *string) error {
			ctx := s.topicRunContext(topicID)
			if !ctx.Replied && answer != nil && *answer != "" && ctx.CurrentThreadID != nil && *ctx.CurrentThreadID != "" {
				if _, err := s.AppendTopicMessage(topicID, *ctx.CurrentThreadID, "agent", *answer, nil); err != nil {
					return err
				}
				ctx.Replied = true
			}
			return s.finishTopicRunRecord(topicID, status)
		},
		SaveContext: func(topicID string) error {
			entries := s.serializeTopicSession(topicID)
			if entries != "" {
				return s.saveTopicEntries(topicID, entries)
			}
			return nil
		},
	}
}
