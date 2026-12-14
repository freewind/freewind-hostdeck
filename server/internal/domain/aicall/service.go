package aicall

import (
	"database/sql"
	"sync"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/domain/aiassistant"
	"hostdeck/server/internal/httpx"
)

var callBuiltinTools = []string{"read", "grep", "ls", "bash"}

// Service owns the ai-call domain state, SQLite tables, and cached Agent sessions.
type Service struct {
	cfg       *config.Config
	db        *sql.DB
	assistant *aiassistant.Service

	mu       sync.Mutex
	sessions map[string]*aiassistant.AgentSession
}

// NewService opens the settings SQLite database, initializes ai-call tables, and wires into aiassistant.Service.
func NewService(cfg *config.Config, assistant *aiassistant.Service) (*Service, error) {
	conn, err := db.Open(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	if err := initCallTables(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return &Service{
		cfg:       cfg,
		db:        conn,
		assistant: assistant,
		sessions:  make(map[string]*aiassistant.AgentSession),
	}, nil
}

// Close disposes all cached call sessions and closes the SQLite handle.
func (s *Service) Close() error {
	s.mu.Lock()
	sessions := make([]*aiassistant.AgentSession, 0, len(s.sessions))
	for id, sess := range s.sessions {
		sessions = append(sessions, sess)
		delete(s.sessions, id)
	}
	s.mu.Unlock()
	for _, sess := range sessions {
		sess.Dispose()
	}
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

func (s *Service) getOrCreateCallSession(sessionID string) (*aiassistant.AgentSession, error) {
	s.mu.Lock()
	if cached, ok := s.sessions[sessionID]; ok {
		s.mu.Unlock()
		return cached, nil
	}
	s.mu.Unlock()

	session, err := s.GetSession(sessionID)
	if err != nil {
		return nil, err
	}
	if session.PersonaID == nil || *session.PersonaID == "" {
		return nil, httpx.BadRequest("这次通话没有角色，请新建通话")
	}
	persona, err := s.RequirePersona(*session.PersonaID)
	if err != nil {
		return nil, err
	}
	settings, err := s.assistant.GetSettings()
	if err != nil {
		return nil, err
	}

	providerID := ""
	if persona.ProviderID != nil && *persona.ProviderID != "" {
		providerID = *persona.ProviderID
	} else if settings.Settings.ProviderID != nil {
		providerID = *settings.Settings.ProviderID
	}
	modelID := ""
	if persona.ModelID != nil && *persona.ModelID != "" {
		modelID = *persona.ModelID
	} else if settings.Settings.ModelID != nil {
		modelID = *settings.Settings.ModelID
	}
	thinkingLevel := ""
	if settings.Settings.ThinkingLevel != nil {
		thinkingLevel = *settings.Settings.ThinkingLevel
	}

	entries, err := s.readCallEntries(sessionID)
	if err != nil {
		return nil, err
	}

	agentSess, err := s.assistant.BuildSession(aiassistant.BuildSessionOptions{
		ProviderID:    providerID,
		ModelID:       modelID,
		ThinkingLevel: thinkingLevel,
		SystemPrompt:  BuildCallSystemPrompt(persona.SystemPrompt),
		CustomTools:   []aiassistant.ToolDef{s.assistant.NewCallHostDeckAPITool()},
		EnabledTools:  callBuiltinTools,
		EntriesText:   entries,
		EntriesErrMsg: "通话历史无法读取，不能继续这次通话",
	})
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	s.sessions[sessionID] = agentSess
	s.mu.Unlock()
	return agentSess, nil
}

func (s *Service) serializeCallSession(sessionID string) string {
	s.mu.Lock()
	sess, ok := s.sessions[sessionID]
	s.mu.Unlock()
	if !ok {
		return ""
	}
	return sess.SerializeEntries()
}

func (s *Service) disposeCallSession(sessionID string) {
	s.mu.Lock()
	sess, ok := s.sessions[sessionID]
	if ok {
		delete(s.sessions, sessionID)
	}
	s.mu.Unlock()
	if ok {
		sess.Dispose()
	}
}

func (s *Service) disposeIdleCallSessions() {
	s.mu.Lock()
	var ids []string
	for id := range s.sessions {
		if s.assistant.RunningExecutionID(id) == nil {
			ids = append(ids, id)
		}
	}
	s.mu.Unlock()
	for _, id := range ids {
		s.disposeCallSession(id)
	}
}

func (s *Service) callPersistence() aiassistant.ExecutionPersistence {
	return aiassistant.ExecutionPersistence{
		HasRequest: func(requestID string) (bool, error) {
			return s.findCallSessionByRequestID(requestID)
		},
		StartRun: func(sessionID string, userMsg aiassistant.HistoryMessage, requestID *string) error {
			if err := s.startCallRun(sessionID, requestID); err != nil {
				return err
			}
			_, err := s.appendCallMessage(sessionID, "user", userMsg.Text)
			return err
		},
		SaveAnswer: func(sessionID string, answer string) error {
			return s.saveCallAnswer(sessionID, answer)
		},
		FinishRun: func(sessionID string, status string, answer *string) error {
			return s.finishCallRun(sessionID, status, answer)
		},
		SaveContext: func(sessionID string) error {
			entries := s.serializeCallSession(sessionID)
			if entries != "" {
				return s.saveCallEntries(sessionID, entries)
			}
			return nil
		},
	}
}
