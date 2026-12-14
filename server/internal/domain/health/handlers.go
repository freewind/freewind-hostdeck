package health

import (
	"net/http"

	"hostdeck/server/internal/httpx"
)

type HealthResponse struct {
	OK bool `json:"ok"`
}

// RegisterRoutes mounts GET /api/health.
func RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, HealthResponse{OK: true})
	})
}
