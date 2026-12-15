package mihomotraffic

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/domain/serverconfig"
)

func TestServiceStatusUpdateAndProxy(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		switch r.URL.Path {
		case "/health":
			_ = json.NewEncoder(w).Encode(HealthPayload{
				Version:           "0.1.0",
				MihomoURL:         "http://127.0.0.1:9090",
				Collecting:        true,
				MihomoReachable:   true,
				MihomoVersion:     "v1.19.33",
				ActiveConnections: 42,
				RetentionDays:     90,
			})
		case "/api/overview":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"totalBytes": 12345,
				"query":      r.URL.RawQuery,
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()

	tmp := t.TempDir()
	cfg := &config.Config{
		SettingsDatabaseFile: filepath.Join(tmp, "settings.sqlite3"),
	}
	serverCfg, err := serverconfig.NewService(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer serverCfg.Close()

	svc := New(cfg, serverCfg)
	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)

	// Invalid serviceUrl should return 400
	badReq := httptest.NewRequest(http.MethodPut, "/api/mihomo-traffic/service-url", bytes.NewBufferString(`{"serviceUrl":"not-a-url"}`))
	badRec := httptest.NewRecorder()
	mux.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid URL, got %d", badRec.Code)
	}

	// Valid serviceUrl updates serverconfig and reaches upstream /health
	putReq := httptest.NewRequest(http.MethodPut, "/api/mihomo-traffic/service-url", bytes.NewBufferString(`{"serviceUrl":"`+upstream.URL+`"}`))
	putRec := httptest.NewRecorder()
	mux.ServeHTTP(putRec, putReq)
	if putRec.Code != http.StatusOK {
		t.Fatalf("PUT service-url status=%d body=%s", putRec.Code, putRec.Body.String())
	}
	var st StatusResponse
	if err := json.Unmarshal(putRec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if !st.Reachable || !st.Configured || st.Health == nil || st.Health.ActiveConnections != 42 {
		t.Fatalf("unexpected status response: %+v", st)
	}

	// Proxy GET /api/mihomo-traffic/overview?q=github
	ovReq := httptest.NewRequest(http.MethodGet, "/api/mihomo-traffic/overview?q=github", nil)
	ovRec := httptest.NewRecorder()
	mux.ServeHTTP(ovRec, ovReq)
	if ovRec.Code != http.StatusOK {
		t.Fatalf("GET overview status=%d body=%s", ovRec.Code, ovRec.Body.String())
	}
	var ov map[string]any
	_ = json.Unmarshal(ovRec.Body.Bytes(), &ov)
	if ov["query"] != "q=github" {
		t.Fatalf("expected forwarded query, got %v", ov)
	}
}
