package gemini

import (
	"net/http"
	"strings"

	"hostdeck/server/internal/httpx"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /api/gemini/overview", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, svc.GetOverview())
	})

	mux.HandleFunc("GET /api/gemini/file", func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimSpace(r.URL.Query().Get("path"))
		if p == "" || len(p) > 512 {
			httpx.WriteError(w, httpx.BadRequest("文件路径参数无效"))
			return
		}
		res, err := svc.ReadConfigFile(p)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("PUT /api/gemini/file", func(w http.ResponseWriter, r *http.Request) {
		var body SaveFileBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		body.RelativePath = strings.TrimSpace(body.RelativePath)
		if body.RelativePath == "" || len(body.RelativePath) > 512 {
			httpx.WriteError(w, httpx.BadRequest("文件路径参数无效"))
			return
		}
		res, err := svc.SaveConfigFile(body.RelativePath, body.Content)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/gemini/sessions", func(w http.ResponseWriter, r *http.Request) {
		source := strings.TrimSpace(r.URL.Query().Get("source"))
		q := strings.TrimSpace(r.URL.Query().Get("q"))
		if len(q) > 200 {
			httpx.WriteError(w, httpx.BadRequest("搜索关键字过长"))
			return
		}
		res, err := svc.ListSessions(source, q)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/gemini/sessions/{source}/{id}/export", func(w http.ResponseWriter, r *http.Request) {
		source := strings.TrimSpace(r.PathValue("source"))
		id := strings.TrimSpace(r.PathValue("id"))
		format := strings.TrimSpace(r.URL.Query().Get("format"))
		if id == "" || len(id) > 128 {
			httpx.WriteError(w, httpx.BadRequest("会话 ID 无效"))
			return
		}
		res, err := svc.ExportSession(source, id, format)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})
}
