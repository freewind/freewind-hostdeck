package aicall

import (
	"encoding/base64"
	"errors"
	"net/http"
	"unicode/utf8"

	"hostdeck/server/internal/domain/aiassistant"
	"hostdeck/server/internal/httpx"
)

func (s *Service) sessionDetail(sessionID string) (SessionDetail, error) {
	sess, err := s.GetSession(sessionID)
	if err != nil {
		return SessionDetail{}, err
	}
	msgs, err := s.ListMessages(sessionID, MessageLimit)
	if err != nil {
		return SessionDetail{}, err
	}
	return SessionDetail{
		Session:  sess,
		Messages: msgs,
	}, nil
}

func writeSSEConflictOrError(w http.ResponseWriter, err error) {
	var pub *httpx.PublicError
	if errors.As(err, &pub) && pub.Status == http.StatusConflict {
		httpx.WriteJSON(w, http.StatusConflict, map[string]any{
			"message":         pub.Message,
			"executionStatus": "not_started",
		})
		return
	}
	httpx.WriteError(w, err)
}

// RegisterRoutes registers all /api/ai-call/* HTTP and SSE routes.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/ai-call/transcribe", func(w http.ResponseWriter, r *http.Request) {
		var body TranscribeRequest
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.Audio) == 0 || len(body.Audio) > 2_600_000 || body.SampleRate != 16_000 {
			httpx.WriteError(w, httpx.BadRequest("请求参数无效：audio 必填且 sampleRate 必须为 16000"))
			return
		}
		pcm, err := base64.StdEncoding.DecodeString(body.Audio)
		if err != nil {
			httpx.WriteError(w, httpx.BadRequest("音频 base64 格式无效"))
			return
		}
		text, err := s.TranscribePCM(r.Context(), pcm)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TranscribeResponse{Text: text})
	})

	mux.HandleFunc("GET /api/ai-call/personas", func(w http.ResponseWriter, r *http.Request) {
		personas, err := s.ListPersonas()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"personas": personas})
	})

	mux.HandleFunc("POST /api/ai-call/personas", func(w http.ResponseWriter, r *http.Request) {
		var body PersonaInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		p, err := s.CreatePersona(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, p)
	})

	mux.HandleFunc("PUT /api/ai-call/personas/{personaId}", func(w http.ResponseWriter, r *http.Request) {
		personaID := r.PathValue("personaId")
		var body PersonaInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		p, err := s.UpdatePersona(personaID, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		s.disposeIdleCallSessions()
		httpx.WriteJSON(w, http.StatusOK, p)
	})

	mux.HandleFunc("DELETE /api/ai-call/personas/{personaId}", func(w http.ResponseWriter, r *http.Request) {
		personaID := r.PathValue("personaId")
		if err := s.DeletePersona(personaID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/ai-call/sessions", func(w http.ResponseWriter, r *http.Request) {
		sessions, err := s.ListSessions()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
	})

	mux.HandleFunc("POST /api/ai-call/sessions", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Title     *string `json:"title,omitempty"`
			PersonaID *string `json:"personaId,omitempty"`
		}
		if err := httpx.DecodeOptionalJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		var personaID string
		if body.PersonaID != nil && *body.PersonaID != "" {
			personaID = *body.PersonaID
		} else {
			personas, err := s.ListPersonas()
			if err != nil {
				httpx.WriteError(w, err)
				return
			}
			if len(personas) > 0 {
				personaID = personas[0].ID
			}
		}
		if personaID == "" {
			httpx.WriteError(w, httpx.BadRequest("请先在设置里创建一个通话角色"))
			return
		}
		if _, err := s.RequirePersona(personaID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		sess, err := s.CreateSession(body.Title, personaID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		detail, err := s.sessionDetail(sess.ID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, detail)
	})

	mux.HandleFunc("GET /api/ai-call/sessions/{sessionId}", func(w http.ResponseWriter, r *http.Request) {
		detail, err := s.sessionDetail(r.PathValue("sessionId"))
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, detail)
	})

	mux.HandleFunc("PATCH /api/ai-call/sessions/{sessionId}", func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("sessionId")
		var body struct {
			Title string `json:"title"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if _, err := s.RenameSession(sessionID, body.Title); err != nil {
			httpx.WriteError(w, err)
			return
		}
		detail, err := s.sessionDetail(sessionID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, detail)
	})

	mux.HandleFunc("DELETE /api/ai-call/sessions/{sessionId}", func(w http.ResponseWriter, r *http.Request) {
		if err := s.DeleteSession(r.PathValue("sessionId")); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /api/ai-call/sessions/{sessionId}/finish", func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("sessionId")
		if _, err := s.FinishSession(sessionID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		detail, err := s.sessionDetail(sessionID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, detail)
	})

	mux.HandleFunc("GET /api/ai-call/sessions/{sessionId}/execution", func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("sessionId")
		if _, err := s.GetSession(sessionID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		running := s.assistant.RunningExecutionID(sessionID)
		if running == nil {
			httpx.WriteJSON(w, http.StatusOK, ExecutionResponse{Execution: nil})
			return
		}
		snap, err := s.assistant.GetExecution(*running)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, ExecutionResponse{Execution: &snap})
	})

	mux.HandleFunc("POST /api/ai-call/sessions/{sessionId}/execution/stop", func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("sessionId")
		if _, err := s.GetSession(sessionID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		running := s.assistant.RunningExecutionID(sessionID)
		if running == nil {
			httpx.WriteError(w, httpx.Conflict("当前没有正在进行的回答"))
			return
		}
		s.markCallInterrupted(sessionID)
		snap, err := s.assistant.StopExecution(*running)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, ExecutionResponse{Execution: &snap})
	})

	mux.HandleFunc("POST /api/ai-call/sessions/{sessionId}/messages", func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("sessionId")
		var body struct {
			Prompt string `json:"prompt"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil ||
			len(body.Prompt) == 0 || utf8.RuneCountInString(body.Prompt) > PromptMax {
			httpx.WriteJSON(w, http.StatusBadRequest, map[string]any{
				"message": "请求参数无效：prompt 必填，且不超过 10000 字符",
			})
			return
		}
		requestID, err := aiassistant.ReadRequestID(r)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		sess, err := s.GetSession(sessionID)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		if sess.Status == "running" && s.assistant.RunningExecutionID(sessionID) != nil {
			writeSSEConflictOrError(w, httpx.Conflict("正在回答中，请等待结束或先打断"))
			return
		}
		agent, err := s.getOrCreateCallSession(sessionID)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		pers := s.callPersistence()
		if err := s.assistant.StreamSessionSSE(w, r, aiassistant.StartExecutionInput{
			Session:     agent,
			SessionID:   sessionID,
			Prompt:      body.Prompt,
			RequestID:   requestID,
			Persistence: &pers,
		}); err != nil {
			writeSSEConflictOrError(w, err)
		}
	})
}
