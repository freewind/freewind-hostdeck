package pi

import (
	"net/http"
	"strings"

	"github.com/google/uuid"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	// --- Models & Providers ---

	mux.HandleFunc("GET /api/pi/models", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.ListModels()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/pi/models", func(w http.ResponseWriter, r *http.Request) {
		var body ProviderMutation
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.AddProvider(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, res)
	})

	mux.HandleFunc("PUT /api/pi/providers/{providerId}", func(w http.ResponseWriter, r *http.Request) {
		providerID := r.PathValue("providerId")
		var body ProviderMutation
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.UpdateProvider(providerID, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("DELETE /api/pi/providers/{providerId}", func(w http.ResponseWriter, r *http.Request) {
		providerID := r.PathValue("providerId")
		var body ProviderDeleteBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := svc.DeleteProvider(providerID, body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/pi/providers/{providerId}/api-key", func(w http.ResponseWriter, r *http.Request) {
		providerID := r.PathValue("providerId")
		res, err := svc.ReadProviderAPIKey(providerID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	// --- Settings ---

	mux.HandleFunc("GET /api/pi/settings", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.GetSettings()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("PUT /api/pi/settings", func(w http.ResponseWriter, r *http.Request) {
		var body SettingsMutation
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.SaveSettings(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	// --- Benchmarks ---

	mux.HandleFunc("POST /api/pi/benchmarks", func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get(TaskRequestIDHeader))
		if !reRequestID.MatchString(reqID) {
			httpx.WriteError(w, httpx.BadRequest("请求标识无效"))
			return
		}
		var body BenchmarkRequest
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.ThinkingLevel == "" {
			body.ThinkingLevel = "medium"
		}
		if body.TimeoutMs == 0 {
			body.TimeoutMs = 30_000
		}
		if body.Prompt == "" {
			body.Prompt = "请简短回答：1 + 1 等于多少？"
		}
		if body.ProviderID == "" || len(body.ProviderID) > 256 ||
			body.ModelID == "" || len(body.ModelID) > 256 ||
			!validThinkingLevels[body.ThinkingLevel] ||
			len(body.Prompt) > 4096 ||
			body.TimeoutMs < 1000 {
			httpx.WriteError(w, httpx.BadRequest("测速参数无效"))
			return
		}
		if body.TimeoutMs > MaxBenchmarkTimeoutMs {
			httpx.WriteError(w, httpx.BadRequest("测速时限超过允许上限"))
			return
		}

		pm, err := svc.resolveProviderModel(body.ProviderID, body.ModelID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		if pm.maxTokens < 1 {
			httpx.WriteError(w, httpx.BadRequest("所选模型未声明 maxTokens，无法安全发起测速"))
			return
		}

		target := BenchmarkTarget(body.ProviderID, body.ModelID)
		payload := BenchmarkTaskPayload{
			ProviderID:    body.ProviderID,
			ModelID:       body.ModelID,
			ThinkingLevel: body.ThinkingLevel,
			TimeoutMs:     body.TimeoutMs,
			Prompt:        body.Prompt,
			RequestID:     reqID,
			MaxTokens:     pm.maxTokens,
		}

		if svc.runner == nil {
			res, err := svc.RunBenchmark(r.Context(), payload, nil)
			if err != nil {
				httpx.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, res)
			return
		}

		res := svc.runner.Submit(tasks.SubmitRequest{
			Kind:       TaskKindBenchmark,
			Target:     target,
			LockTarget: target,
			RequestID:  reqID,
			Payload:    payload,
		})
		if res.Kind == tasks.SubmitUnknown {
			httpx.WriteJSON(w, http.StatusConflict, map[string]any{
				"message":         BenchmarkErrorMessage(""),
				"executionStatus": "unknown",
				"requestId":       reqID,
			})
			return
		}
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("GET /api/pi/benchmarks", func(w http.ResponseWriter, r *http.Request) {
		list, err := svc.ListBenchmarks()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, BenchmarkListResponse{Benchmarks: list})
	})

	mux.HandleFunc("DELETE /api/pi/benchmarks", func(w http.ResponseWriter, r *http.Request) {
		var body BenchmarkDeleteBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if _, err := svc.DeleteBenchmarks(body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	// --- Lab ---

	mux.HandleFunc("POST /api/pi/lab/runs", func(w http.ResponseWriter, r *http.Request) {
		reqID := strings.TrimSpace(r.Header.Get(TaskRequestIDHeader))
		if !reRequestID.MatchString(reqID) {
			httpx.WriteError(w, httpx.BadRequest("请求标识无效"))
			return
		}
		var body LabRequest
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.ProviderID == "" || len(body.ProviderID) > 256 ||
			body.ModelID == "" || len(body.ModelID) > 256 ||
			(body.Mode != "chat" && body.Mode != "probe") ||
			body.Prompt == "" || len(body.Prompt) > 8000 {
			httpx.WriteError(w, httpx.BadRequest("实验室参数无效"))
			return
		}
		if body.SessionID != nil && *body.SessionID != "" {
			if _, err := uuid.Parse(*body.SessionID); err != nil {
				httpx.WriteError(w, httpx.BadRequest("无效的会话 ID"))
				return
			}
		}
		sysPrompt := "你是一个简洁的对话助手。"
		if body.SystemPrompt != nil {
			if len(*body.SystemPrompt) > 4000 {
				httpx.WriteError(w, httpx.BadRequest("系统提示词过长"))
				return
			}
			sysPrompt = *body.SystemPrompt
		}
		thinking := body.Thinking
		if thinking == "" {
			thinking = "off"
		}
		if !validThinkingLevels[thinking] {
			httpx.WriteError(w, httpx.BadRequest("无效的 thinking 级别"))
			return
		}
		maxTokens := body.MaxTokens
		if maxTokens == 0 {
			maxTokens = 512
		}
		if maxTokens < 16 || maxTokens > 4096 {
			httpx.WriteError(w, httpx.BadRequest("maxTokens 必须在 16 到 4096 之间"))
			return
		}
		tokenCandidates := body.TokenCandidates
		if len(tokenCandidates) == 0 {
			tokenCandidates = []int{128, 512}
		}
		thinkingCandidates := body.ThinkingCandidates
		if len(thinkingCandidates) == 0 {
			thinkingCandidates = []string{"off", "high"}
		}

		payload := LabPayload{
			ProviderID:         body.ProviderID,
			ModelID:            body.ModelID,
			Mode:               body.Mode,
			SessionID:          body.SessionID,
			Prompt:             body.Prompt,
			SystemPrompt:       sysPrompt,
			Thinking:           thinking,
			MaxTokens:          maxTokens,
			TokenCandidates:    tokenCandidates,
			ThinkingCandidates: thinkingCandidates,
			RequestID:          reqID,
		}
		target := LabTarget(payload.SessionID, payload.ProviderID, payload.ModelID)

		if svc.runner == nil {
			res, err := svc.RunLab(r.Context(), payload)
			if err != nil {
				httpx.WriteError(w, err)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, res)
			return
		}

		res := svc.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindLab,
			Target:    target,
			RequestID: reqID,
			Payload:   payload,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("GET /api/pi/lab/runs", func(w http.ResponseWriter, r *http.Request) {
		runs, err := svc.ListLabRuns()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, LabListResponse{Runs: runs})
	})

	mux.HandleFunc("GET /api/pi/lab/runs/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !reRequestID.MatchString(id) {
			httpx.WriteError(w, httpx.BadRequest("记录 ID 无效"))
			return
		}
		run, err := svc.ReadLabRun(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, run)
	})

	mux.HandleFunc("POST /api/pi/lab/runs/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !reRequestID.MatchString(id) {
			httpx.WriteError(w, httpx.BadRequest("记录 ID 无效"))
			return
		}
		if err := svc.CancelLabRun(id); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("DELETE /api/pi/lab/session", func(w http.ResponseWriter, r *http.Request) {
		var body LabClearBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := svc.ClearLabSession(body.SessionID); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}
