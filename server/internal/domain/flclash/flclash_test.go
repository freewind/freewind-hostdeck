package flclash

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"

	"hostdeck/server/internal/config"
)

func newTestFlClashService(t *testing.T, dataDir string) *Service {
	t.Helper()
	tmp := t.TempDir()
	cfg := &config.Config{
		SettingsDatabaseFile: filepath.Join(tmp, "settings.sqlite3"),
		FlClashDataDir:       dataDir,
		FlClashRuleSetsDir:   filepath.Join(tmp, "rule-sets"),
	}
	svc, err := New(cfg)
	if err != nil {
		t.Fatalf("flclash.New: %v", err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	return svc
}

func TestReadAndUpdateProviders(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("FLCLASH_DATA_DIR", dir)
	cacheDir := filepath.Join(dir, "proxy_providers")
	if err := os.MkdirAll(cacheDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cacheDir, "Kitty.yaml"), []byte("proxies:\n  - { name: 'HK 01', type: ss, server: hk1.example.com, port: 443 }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cacheDir, "LocalOnly.yaml"), []byte("proxies:\n  - { name: 'US Local', type: vless, server: us.example.com, port: 443 }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	configYaml := strings.Join([]string{
		"proxies:",
		"  - { name: 'JP Inline', type: trojan, server: jp.example.com, port: 443 }",
		"proxy-providers:",
		`  "Kitty Network":`,
		`    type: "http"`,
		`    url: "https://sub.example.com/kitty"`,
		`    path: "./proxy_providers/Kitty.yaml"`,
		"  Backup:",
		`    type: "http"`,
		`    url: "https://sub.example.com/backup"`,
		`    path: "./proxy_providers/Backup.yaml"`,
		"  LocalOnly:",
		`    type: "file"`,
		`    path: "./proxy_providers/LocalOnly.yaml"`,
	}, "\n")
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(configYaml), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := newTestFlClashService(t, dir)
	list, err := svc.ReadProviders()
	if err != nil {
		t.Fatalf("ReadProviders: %v", err)
	}
	if list.ClientKind != "mihomo" {
		t.Fatalf("expected mihomo clientKind, got %q", list.ClientKind)
	}
	byID := make(map[string]ProviderItem, len(list.Providers))
	for _, p := range list.Providers {
		byID[p.ID] = p
	}
	if !byID["Kitty"].Updatable || byID["Kitty"].ProviderType == nil || *byID["Kitty"].ProviderType != "http" {
		t.Fatalf("expected Kitty updatable http provider, got %+v", byID["Kitty"])
	}
	if byID["LocalOnly"].Updatable {
		t.Fatalf("expected LocalOnly file provider not updatable")
	}
	if byID[inlineProviderID].Updatable {
		t.Fatalf("expected inline provider not updatable")
	}

	// Validation checks
	badID := "../bad"
	if _, err := svc.UpdateProviders(context.Background(), UpdateProvidersBody{ID: &badID}); err == nil {
		t.Fatal("expected error for bad id")
	}
	inlineID := inlineProviderID
	if _, err := svc.UpdateProviders(context.Background(), UpdateProvidersBody{ID: &inlineID}); err == nil {
		t.Fatal("expected error for inline id")
	}
	localID := "LocalOnly"
	if _, err := svc.UpdateProviders(context.Background(), UpdateProvidersBody{ID: &localID}); err == nil {
		t.Fatal("expected error for file provider")
	}
	missingID := "Missing"
	if _, err := svc.UpdateProviders(context.Background(), UpdateProvidersBody{ID: &missingID}); err == nil {
		t.Fatal("expected error for missing provider")
	}

	// Single update
	kittyID := "Kitty"
	var singleCalled []string
	res, err := svc.UpdateProviders(context.Background(), UpdateProvidersBody{ID: &kittyID}, providerUpdateDeps{
		updateProvider: func(_ context.Context, name string) error {
			singleCalled = append(singleCalled, name)
			return os.WriteFile(filepath.Join(cacheDir, "Kitty.yaml"), []byte("proxies:\n  - { name: 'HK 01', type: ss, server: hk1.example.com, port: 443 }\n  - { name: 'JP 02', type: ss, server: jp2.example.com, port: 443 }\n"), 0o644)
		},
	})
	if err != nil {
		t.Fatalf("single UpdateProviders: %v", err)
	}
	if len(singleCalled) != 1 || singleCalled[0] != "Kitty Network" {
		t.Fatalf("unexpected singleCalled: %v", singleCalled)
	}
	if res.UpdatedCount != 1 || res.FailedCount != 0 || res.Results[0].NodeCount == nil || *res.Results[0].NodeCount != 2 {
		t.Fatalf("unexpected single result: %+v", res)
	}

	// Batch update with partial failure
	var mu sync.Mutex
	var batchCalled []string
	batchRes, err := svc.UpdateProviders(context.Background(), UpdateProvidersBody{}, providerUpdateDeps{
		updateProvider: func(_ context.Context, name string) error {
			mu.Lock()
			batchCalled = append(batchCalled, name)
			mu.Unlock()
			if name == "Backup" {
				return &controllerError{kind: errRequestFailed, message: "代理控制接口返回错误（HTTP 502）：upstream timeout"}
			}
			return nil
		},
	})
	if err != nil {
		t.Fatalf("batch UpdateProviders: %v", err)
	}
	sort.Strings(batchCalled)
	if strings.Join(batchCalled, ",") != "Backup,Kitty Network" {
		t.Fatalf("unexpected batchCalled: %v", batchCalled)
	}
	if batchRes.UpdatedCount != 1 || batchRes.FailedCount != 1 {
		t.Fatalf("unexpected batch counts: %+v", batchRes)
	}

	// All fail with controller unavailable -> error
	_, err = svc.UpdateProviders(context.Background(), UpdateProvidersBody{}, providerUpdateDeps{
		updateProvider: func(_ context.Context, _ string) error {
			return &controllerError{kind: errUnavailable, message: "代理控制接口暂不可达"}
		},
	})
	if err == nil {
		t.Fatal("expected error when controller unavailable for all providers")
	}
}

func TestControllerUpdateProviderHTTPAndMux(t *testing.T) {
	var seenMethod, seenURI string
	mockCtrl := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenMethod = r.Method
		seenURI = r.RequestURI
		if r.URL.Path == "/version" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"version":"v1.19.0","meta":true}`))
			return
		}
		if r.URL.Path == "/providers/proxies/FailSub" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(`{"message":"download failed: 403"}`))
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer mockCtrl.Close()

	dir := t.TempDir()
	t.Setenv("FLCLASH_DATA_DIR", dir)
	cfgYaml := strings.Join([]string{
		"external-controller: " + strings.TrimPrefix(mockCtrl.URL, "http://"),
		"proxy-providers:",
		`  "Kitty Network":`,
		`    type: "http"`,
		`    url: "https://sub.example.com/kitty"`,
		`    path: "./proxy_providers/Kitty.yaml"`,
	}, "\n")
	if err := os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(cfgYaml), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := newTestFlClashService(t, dir)
	err := svc.ctrl.updateProvider(context.Background(), "FailSub")
	if err == nil || !strings.Contains(err.Error(), "download failed: 403") {
		t.Fatalf("expected error detail from JSON body, got: %v", err)
	}
	var ce *controllerError
	if !errors.As(err, &ce) || ce.kind != errRequestFailed {
		t.Fatalf("expected errRequestFailed, got %v", err)
	}

	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)
	body, _ := json.Marshal(map[string]string{"id": "Kitty"})
	req := httptest.NewRequest(http.MethodPost, "/api/flclash/providers/update", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/flclash/providers/update status=%d body=%s", rec.Code, rec.Body.String())
	}
	if seenMethod != http.MethodPut || seenURI != "/providers/proxies/Kitty%20Network" {
		t.Fatalf("unexpected controller call: %s %s", seenMethod, seenURI)
	}
}
