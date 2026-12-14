package aiassistant

import (
	"errors"
	"fmt"
	"net/http"
	"unicode/utf8"

	"hostdeck/server/internal/httpx"
)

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

// RegisterRoutes registers all /api/ai-assistant/*, /api/ai-topic-settings, and /api/ai-topics/* routes.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	// --- AI Assistant ---

	mux.HandleFunc("GET /api/ai-assistant/settings", func(w http.ResponseWriter, r *http.Request) {
		resp, err := s.GetSettings()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("PUT /api/ai-assistant/settings", func(w http.ResponseWriter, r *http.Request) {
		var body AssistantSettingsMutation
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		resp, err := s.SaveSettings(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("GET /api/ai-assistant/sessions", func(w http.ResponseWriter, r *http.Request) {
		sessions, err := s.ListSessions()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
	})

	mux.HandleFunc("DELETE /api/ai-assistant/sessions/{sessionId}", func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("sessionId")
		if err := s.ClearSessionRecord(sessionID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		s.DisposeSession(sessionID)
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/ai-assistant/executions/{executionId}", func(w http.ResponseWriter, r *http.Request) {
		execID := r.PathValue("executionId")
		snap, err := s.GetExecution(execID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, ExecutionResponse{
			Execution: snap,
			Messages:  s.historyMessages(snap.SessionID),
		})
	})

	mux.HandleFunc("POST /api/ai-assistant/executions/{executionId}/stop", func(w http.ResponseWriter, r *http.Request) {
		execID := r.PathValue("executionId")
		snap, err := s.StopExecution(execID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, ExecutionResponse{
			Execution: snap,
			Messages:  s.historyMessages(snap.SessionID),
		})
	})

	mux.HandleFunc("GET /api/ai-assistant/executions/{executionId}/events", func(w http.ResponseWriter, r *http.Request) {
		execID := r.PathValue("executionId")
		if err := s.StreamExecutionSSE(w, r, execID); err != nil {
			httpx.WriteError(w, err)
		}
	})

	mux.HandleFunc("POST /api/ai-assistant/sessions/{sessionId}/message", func(w http.ResponseWriter, r *http.Request) {
		var body AssistantMessageRequest
		if err := httpx.DecodeJSON(r, &body); err != nil || len(body.Prompt) == 0 || utf8.RuneCountInString(body.Prompt) > AIPromptMax {
			httpx.WriteJSON(w, http.StatusBadRequest, map[string]any{
				"message": "请求参数无效：prompt 必填且不超过 10000 字符",
			})
			return
		}
		if body.SessionID != nil && (len(*body.SessionID) == 0 || len(*body.SessionID) > 256) {
			httpx.WriteJSON(w, http.StatusBadRequest, map[string]any{
				"message": "请求参数无效：prompt 必填且不超过 10000 字符",
			})
			return
		}

		requestID, err := ReadRequestID(r)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}

		var replay *ExecutionSnapshot
		if requestID != nil {
			replay = s.FindExecutionByRequestID(*requestID)
		}

		var sessionID string
		var sess *AgentSession
		if replay != nil {
			sessionID = replay.SessionID
			sess, err = s.getCachedSession(sessionID)
		} else if body.SessionID != nil && *body.SessionID != "" {
			sessionID = *body.SessionID
			sess, err = s.getCachedSession(sessionID)
		} else {
			var settings AssistantSettingsResponse
			settings, err = s.GetSettings()
			if err == nil {
				sessionID, sess, err = s.createAssistantSession(settings)
			}
		}
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}

		w.Header().Set("x-ai-assistant-session-id", sessionID)
		if err := s.StreamSessionSSE(w, r, StartExecutionInput{
			Session:   sess,
			SessionID: sessionID,
			Prompt:    body.Prompt,
			RequestID: requestID,
		}); err != nil {
			writeSSEConflictOrError(w, err)
		}
	})

	// --- AI Topic Settings ---

	mux.HandleFunc("GET /api/ai-topic-settings", func(w http.ResponseWriter, r *http.Request) {
		resp, err := s.GetTopicSettings()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("PUT /api/ai-topic-settings", func(w http.ResponseWriter, r *http.Request) {
		var body TopicSettingsMutation
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		saved, err := s.SaveTopicSettings(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		s.disposeIdleTopicSessions()
		httpx.WriteJSON(w, http.StatusOK, saved)
	})

	// --- AI Topics ---

	mux.HandleFunc("GET /api/ai-topics", func(w http.ResponseWriter, r *http.Request) {
		topics, err := s.ListTopics()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"topics": topics})
	})

	mux.HandleFunc("POST /api/ai-topics", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Title string `json:"title"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		topic, err := s.CreateTopic(body.Title)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		threads, err := s.ListThreads(topic.ID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, TopicDetailResponse{
			Topic:   topic,
			Threads: threads,
		})
	})

	mux.HandleFunc("GET /api/ai-topics/{topicId}", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		topic, err := s.GetTopic(topicID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		threads, err := s.ListThreads(topicID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TopicDetailResponse{
			Topic:   topic,
			Threads: threads,
		})
	})

	mux.HandleFunc("PATCH /api/ai-topics/{topicId}", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		var body struct {
			Title string `json:"title"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		topic, err := s.RenameTopic(topicID, body.Title)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		threads, err := s.ListThreads(topic.ID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TopicDetailResponse{
			Topic:   topic,
			Threads: threads,
		})
	})

	mux.HandleFunc("DELETE /api/ai-topics/{topicId}", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		if err := s.DeleteTopic(topicID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /api/ai-topics/{topicId}/threads", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		var body struct {
			Title     string  `json:"title"`
			CreatedBy *string `json:"createdBy,omitempty"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		createdBy := "user"
		if body.CreatedBy != nil && *body.CreatedBy == "agent" {
			createdBy = "agent"
		}
		thread, err := s.CreateThread(topicID, body.Title, createdBy)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, TopicThreadResponse{Thread: thread})
	})

	mux.HandleFunc("PATCH /api/ai-topics/{topicId}/threads/{threadId}", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		threadID := r.PathValue("threadId")
		var body ThreadPatch
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		thread, err := s.UpdateThread(topicID, threadID, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TopicThreadResponse{Thread: thread})
	})

	mux.HandleFunc("DELETE /api/ai-topics/{topicId}/threads/{threadId}", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		threadID := r.PathValue("threadId")
		if err := s.DeleteThread(topicID, threadID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/ai-topics/{topicId}/threads/{threadId}/messages", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		threadID := r.PathValue("threadId")
		limit := httpx.QueryInt(r, "limit", AITopicMessageLimit)
		if limit < 1 {
			limit = 1
		}
		if limit > AITopicMessageLimit {
			limit = AITopicMessageLimit
		}
		thread, err := s.GetThread(topicID, threadID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		messages, err := s.ListTopicMessages(topicID, threadID, limit)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TopicThreadMessagesResponse{
			Thread:   thread,
			Messages: messages,
		})
	})

	mux.HandleFunc("POST /api/ai-topics/{topicId}/execution/stop", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		if _, err := s.GetTopic(topicID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		running := s.RunningExecutionID(topicID)
		if running == nil {
			httpx.WriteError(w, httpx.Conflict("话题当前没有正在执行的任务"))
			return
		}
		snap, err := s.StopExecution(*running)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TopicExecutionResponse{Execution: &snap})
	})

	mux.HandleFunc("POST /api/ai-topics/{topicId}/messages", func(w http.ResponseWriter, r *http.Request) {
		topicID := r.PathValue("topicId")
		var body TopicMessageRequest
		if err := httpx.DecodeJSON(r, &body); err != nil ||
			len(body.ThreadID) == 0 || len(body.ThreadID) > 200 ||
			len(body.Prompt) == 0 || utf8.RuneCountInString(body.Prompt) > AIPromptMax {
			httpx.WriteJSON(w, http.StatusBadRequest, map[string]any{
				"message": "请求参数无效：threadId 必填，prompt 不超过 10000 字符",
			})
			return
		}
		requestID, err := ReadRequestID(r)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		topic, err := s.GetTopic(topicID)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		thread, err := s.GetThread(topicID, body.ThreadID)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		if thread.ArchivedAt != nil {
			writeSSEConflictOrError(w, httpx.Conflict("该线程已归档，请先恢复再提问"))
			return
		}
		if topic.Status == "running" && s.RunningExecutionID(topicID) != nil {
			writeSSEConflictOrError(w, httpx.Conflict("话题正在执行中，请等待结束或先停止"))
			return
		}

		runCtx := s.topicRunContext(topicID)
		tid := thread.ID
		userText := body.Prompt
		runCtx.CurrentThreadID = &tid
		runCtx.UserText = &userText
		runCtx.Replied = false

		entries, err := s.readTopicEntries(topicID)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		sess, err := s.getOrCreateTopicSession(topicID, entries)
		if err != nil {
			writeSSEConflictOrError(w, err)
			return
		}
		prompt := fmt.Sprintf("【线程 %s｜%s】\n%s", thread.Title, thread.ID, body.Prompt)
		pers := s.topicPersistence()
		if err := s.StreamSessionSSE(w, r, StartExecutionInput{
			Session:     sess,
			SessionID:   topicID,
			Prompt:      prompt,
			RequestID:   requestID,
			Persistence: &pers,
		}); err != nil {
			writeSSEConflictOrError(w, err)
		}
	})
}
