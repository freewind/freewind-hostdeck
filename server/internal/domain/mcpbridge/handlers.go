package mcpbridge

import (
	"net/http"

	"hostdeck/server/internal/httpx"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /api/mcp-bridge", func(w http.ResponseWriter, r *http.Request) {
		state, err := svc.GetState()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, state)
	})

	mux.HandleFunc("PUT /api/mcp-bridge/config", func(w http.ResponseWriter, r *http.Request) {
		var patch ConfigUpdate
		if err := httpx.DecodeJSON(r, &patch); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if patch.Port != nil && (*patch.Port < 1 || *patch.Port > 65535) {
			httpx.WriteError(w, httpx.BadRequest("端口号必须在 1 到 65535 之间"))
			return
		}
		state, err := svc.UpdateConfig(patch)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, state)
	})

	mux.HandleFunc("POST /api/mcp-bridge/token/rotate", func(w http.ResponseWriter, r *http.Request) {
		state, err := svc.RotateToken()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, state)
	})

	mux.HandleFunc("GET /api/mcp-bridge/perf-log", func(w http.ResponseWriter, r *http.Request) {
		perf, err := svc.GetPerfLog()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, perf)
	})

	mux.HandleFunc("DELETE /api/mcp-bridge/perf-log", func(w http.ResponseWriter, r *http.Request) {
		if err := svc.ClearPerfLog(); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}
