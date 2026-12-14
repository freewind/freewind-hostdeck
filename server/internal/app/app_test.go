package app

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"hostdeck/server/internal/config"
)

func newTestApp(t *testing.T) *App {
	t.Helper()
	tmp := t.TempDir()
	webDist := filepath.Join(tmp, "dist")
	if err := os.MkdirAll(webDist, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(webDist, "index.html"), []byte("<!doctype html><html><body>hostdeck</body></html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	fileRoot := filepath.Join(tmp, "files")
	if err := os.MkdirAll(fileRoot, 0o755); err != nil {
		t.Fatal(err)
	}
	piDir := filepath.Join(tmp, "pi")
	if err := os.MkdirAll(piDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(piDir, "models.json"), []byte(`{"providers":{}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	caddyDir := filepath.Join(tmp, "caddy")
	if err := os.MkdirAll(caddyDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(caddyDir, "Caddyfile"), []byte("# empty\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg := &config.Config{
		ProjectRoot:            tmp,
		WebDistDir:             webDist,
		DataDir:                filepath.Join(tmp, "data"),
		ModelsDir:              filepath.Join(tmp, "data", "models"),
		SettingsDatabaseFile:   filepath.Join(tmp, "data", "settings.sqlite3"),
		CacheDatabaseFile:      filepath.Join(tmp, "data", "cache.sqlite3"),
		PiAgentDir:             filepath.Join(tmp, "pi"),
		FlClashDataDir:         filepath.Join(tmp, "flclash"),
		FlClashRuleSetsDir:     filepath.Join(tmp, "data", "flclash", "rule-sets"),
		FileRoot:               fileRoot,
		CaddyConfigFile:        filepath.Join(tmp, "caddy", "Caddyfile"),
		CaddyBinary:            filepath.Join(tmp, "bin", "caddy"),
		CaddyAdminURL:          "http://127.0.0.1:2019",
		CaddyLaunchdLabel:      "com.freewind.caddy",
		CaddyBackupDir:         filepath.Join(tmp, "data", "caddy-backups"),
		DatabaseBackupDir:      filepath.Join(tmp, "data", "database-backups"),
		DatabaseBackupStateDir: filepath.Join(tmp, "data", "database-backup-state"),
	}
	application, err := New(Options{
		Config:             cfg,
		RuntimePort:        51510,
		InitializeBusiness: false,
		ServeStatic:        true,
	})
	if err != nil {
		t.Fatalf("app.New failed: %v", err)
	}
	t.Cleanup(func() {
		_ = application.Close()
	})
	return application
}

func doReq(t *testing.T, h http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestAppSmokeAndRouting(t *testing.T) {
	application := newTestApp(t)
	h := application.Handler()

	// 1. Health
	res := doReq(t, h, http.MethodGet, "/api/health", nil)
	if res.Code != http.StatusOK {
		t.Fatalf("GET /api/health: got %d, body=%s", res.Code, res.Body.String())
	}

	// 2. Unknown /api/* must return JSON 404, not SPA HTML
	res = doReq(t, h, http.MethodGet, "/api/does-not-exist", nil)
	if res.Code != http.StatusNotFound {
		t.Fatalf("GET /api/does-not-exist: got %d", res.Code)
	}
	if ct := res.Header().Get("Content-Type"); ct != "application/json; charset=utf-8" {
		t.Fatalf("GET /api/does-not-exist content-type: got %q", ct)
	}

	// 3. SPA fallback serves index.html
	res = doReq(t, h, http.MethodGet, "/files/some/client/route", nil)
	if res.Code != http.StatusOK || !bytes.Contains(res.Body.Bytes(), []byte("hostdeck")) {
		t.Fatalf("SPA fallback failed: code=%d body=%s", res.Code, res.Body.String())
	}

	// 4. Core GET endpoints across domains return 200 JSON
	getEndpoints := []string{
		"/api/server-config",
		"/api/hosts",
		"/api/hosts/self",
		"/api/tasks",
		"/api/traffic/status",
		"/api/traffic/snapshots",
		"/api/files/directory",
		"/api/media",
		"/api/media/folders",
		"/api/database/tables",
		"/api/database/backups",
		"/api/database/backups/restore",
		"/api/collaboration/topics",
		"/api/mcp-servers",
		"/api/mcp-servers/calls",
		"/api/pi/models",
		"/api/pi/settings",
		"/api/pi/benchmarks",
		"/api/ai-assistant/settings",
		"/api/ai-assistant/sessions",
		"/api/ai-topic-settings",
		"/api/ai-topics",
		"/api/ai-call/personas",
		"/api/ai-call/sessions",
		"/api/flclash/rule-sets",
		"/api/flclash/lan-subscription",
		"/api/caddy/rules",
	}
	for _, ep := range getEndpoints {
		r := doReq(t, h, http.MethodGet, ep, nil)
		if r.Code != http.StatusOK {
			t.Errorf("GET %s: expected 200, got %d, body=%s", ep, r.Code, r.Body.String())
		}
	}

	// 5. Collaboration CRUD roundtrip
	createTopic := doReq(t, h, http.MethodPost, "/api/collaboration/topics", map[string]any{
		"title": "Go Migration Verification",
	})
	if createTopic.Code != http.StatusCreated && createTopic.Code != http.StatusOK {
		t.Fatalf("POST /api/collaboration/topics: got %d body=%s", createTopic.Code, createTopic.Body.String())
	}
	var topicResp struct {
		Topic struct {
			ID string `json:"id"`
		} `json:"topic"`
		ID string `json:"id"`
	}
	_ = json.Unmarshal(createTopic.Body.Bytes(), &topicResp)
	topicID := topicResp.Topic.ID
	if topicID == "" {
		topicID = topicResp.ID
	}
	if topicID == "" {
		t.Fatalf("expected topic id in response: %s", createTopic.Body.String())
	}

	// 6. Files directory creation & listing roundtrip
	reqBody, _ := json.Marshal(map[string]any{
		"parent": application.cfg.FileRoot,
		"name":   "hello-go",
	})
	mkReq := httptest.NewRequest(http.MethodPost, "/api/files/directories", bytes.NewReader(reqBody))
	mkReq.Header.Set("Content-Type", "application/json")
	mkReq.Header.Set("x-task-request-id", "test-mkdir-req-1")
	mkRes := httptest.NewRecorder()
	h.ServeHTTP(mkRes, mkReq)
	if mkRes.Code != http.StatusCreated && mkRes.Code != http.StatusOK {
		t.Fatalf("POST /api/files/directories: got %d body=%s", mkRes.Code, mkRes.Body.String())
	}
	dirRes := doReq(t, h, http.MethodGet, "/api/files/directory?path="+application.cfg.FileRoot, nil)
	if dirRes.Code != http.StatusOK || !bytes.Contains(dirRes.Body.Bytes(), []byte("hello-go")) {
		t.Fatalf("GET /api/files/directory: code=%d body=%s", dirRes.Code, dirRes.Body.String())
	}
}
