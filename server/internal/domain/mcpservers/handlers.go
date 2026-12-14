package mcpservers

import (
	"net/http"
	"strings"

	"hostdeck/server/internal/httpx"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /api/mcp-servers", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.ListServers()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/mcp-servers/calls", func(w http.ResponseWriter, r *http.Request) {
		serverID := strings.TrimSpace(r.URL.Query().Get("serverId"))
		limit := httpx.QueryInt(r, "limit", CallsDefaultLimit)
		res, err := svc.ListCalls(serverID, limit)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/mcp-servers", func(w http.ResponseWriter, r *http.Request) {
		var body ServerInputRaw
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.CreateServer(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, res)
	})

	mux.HandleFunc("PATCH /api/mcp-servers/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		var body ServerInputRaw
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.UpdateServer(id, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("DELETE /api/mcp-servers/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if err := svc.DeleteServer(id); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /api/mcp-servers/{id}/connect", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		res, err := svc.ConnectServer(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/mcp-servers/{id}/disconnect", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		res, err := svc.DisconnectServer(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/mcp-servers/{id}/capabilities", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		res, err := svc.GetCapabilities(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/mcp-servers/{id}/logs", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		res, err := svc.GetLogs(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/mcp-servers/{id}/tool-call", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		var body ToolCallInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.CallTool(id, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/mcp-servers/{id}/resource-read", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		var body ResourceReadInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.ReadResource(id, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/mcp-servers/{id}/prompt-get", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		var body PromptGetInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.GetPrompt(id, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})
}
