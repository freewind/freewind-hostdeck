package flclash

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

func intPtr(v int) *int       { return &v }
func boolPtr(v bool) *bool    { return &v }
func strPtr(v string) *string { return &v }

func TestBuilderImportComposeAndApplyWithRollback(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("FLCLASH_DATA_DIR", dir)

	var reloadCalls []string
	rejectNextReload := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-secret-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/version" {
			_, _ = w.Write([]byte(`{"version":"v1.19.0","meta":true}`))
			return
		}
		if r.URL.Path == "/configs" && r.Method == http.MethodPut {
			var payload map[string]string
			_ = json.NewDecoder(r.Body).Decode(&payload)
			reloadCalls = append(reloadCalls, payload["path"])
			if rejectNextReload {
				w.WriteHeader(http.StatusBadRequest)
				_, _ = w.Write([]byte(`{"message":"mock mihomo rejected config"}`))
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	t.Setenv("FLCLASH_CONTROLLER_URL", srv.URL)
	t.Setenv("FLCLASH_CONTROLLER_SECRET", "test-secret-token")

	initialConfig := strings.Join([]string{
		`mode: rule`,
		`mixed-port: 7897`,
		`allow-lan: true`,
		`external-controller: ` + strings.TrimPrefix(srv.URL, "http://"),
		`secret: test-secret-token`,
		`tun:`,
		`  enable: true`,
		`  stack: gvisor`,
		`dns:`,
		`  enable: true`,
		`  listen: 0.0.0.0:53`,
		`proxies: []`,
		`proxy-providers:`,
		`  "Kitty Network":`,
		`    type: http`,
		`    url: "https://sub.example.com/kitty"`,
		`    interval: 3600`,
		`    path: "./subscriptions/kitty.yaml"`,
		`  "Capybara":`,
		`    type: http`,
		`    url: "https://sub.example.com/capybara"`,
		`    interval: 3600`,
		`    path: "./subscriptions/capybara.yaml"`,
		`proxy-groups:`,
		`  - name: "AI美国"`,
		`    type: url-test`,
		`    use:`,
		`      - "Capybara"`,
		`    url: "https://www.gstatic.com/generate_204"`,
		`    interval: 300`,
		`    tolerance: 100`,
		`    lazy: false`,
		`  - name: "自动选择"`,
		`    type: url-test`,
		`    use:`,
		`      - "Kitty Network"`,
		`      - "Capybara"`,
		`    url: "https://www.gstatic.com/generate_204"`,
		`    interval: 600`,
		`    tolerance: 50`,
		`    lazy: false`,
		`rules:`,
		`  - "DOMAIN-SUFFIX,openai.com,AI美国"`,
		`  - "GEOIP,CN,DIRECT"`,
		`  - "MATCH,自动选择"`,
		`bind-address: "*"`,
		`external-ui: ui`,
	}, "\n") + "\n"

	configPath := filepath.Join(dir, "config.yaml")
	if err := os.WriteFile(configPath, []byte(initialConfig), 0o644); err != nil {
		t.Fatal(err)
	}

	svc := newTestFlClashService(t, dir)

	// 1. 从运行配置导入积木与基线方案
	imp, err := svc.ImportBuilderFromRuntime()
	if err != nil {
		t.Fatalf("ImportBuilderFromRuntime: %v", err)
	}
	if imp.ImportedSubscriptions != 2 || imp.ImportedGroups != 2 || imp.ImportedRuleSets != 2 {
		t.Fatalf("unexpected import counts: %+v", imp)
	}

	overview, err := svc.GetBuilderOverview()
	if err != nil {
		t.Fatalf("GetBuilderOverview: %v", err)
	}
	if !overview.Writable || overview.ClientKind != "mihomo" {
		t.Fatalf("expected writable mihomo overview, got %+v", overview)
	}
	if overview.ActiveProfileID == nil || *overview.ActiveProfileID != "runtime-default" {
		t.Fatalf("expected activeProfileId=runtime-default, got %v", overview.ActiveProfileID)
	}

	// 2. 新增一个自定义规则集并组装一个精简方案（只选 Kitty Network + 自动选择）
	if _, err := svc.UpsertRuleSet("my-ai", UpsertRuleSetBody{
		Name:          "我的 AI 规则",
		DefaultTarget: "自动选择",
		Rules: []RuleEntry{
			{Type: "DOMAIN-SUFFIX", Value: "claude.ai"},
			{Type: "DOMAIN-SUFFIX", Value: "openai.com"},
		},
	}); err != nil {
		t.Fatalf("UpsertRuleSet: %v", err)
	}

	if _, err := svc.UpsertProfile("ai-only-kitty", UpsertProfileBody{
		Name:            "轻量 Kitty 方案",
		Description:     "仅用 Kitty Network",
		SubscriptionIDs: []string{"Kitty Network"},
		ProxyGroupNames: []string{"自动选择"},
		RuleSetBindings: []ProfileRuleBinding{
			{Slug: "my-ai", Target: nil},
			{Slug: "runtime-block-2", Target: strPtr("DIRECT")},
		},
		MatchTarget: "自动选择",
	}); err != nil {
		t.Fatalf("UpsertProfile: %v", err)
	}

	preview, err := svc.PreviewProfile("ai-only-kitty")
	if err != nil {
		t.Fatalf("PreviewProfile: %v", err)
	}
	if preview.ProviderCount != 1 || preview.GroupCount != 1 || preview.RuleCount != 4 {
		t.Fatalf("unexpected preview counts: %+v", preview)
	}
	if !strings.Contains(preview.PreviewYaml, `*** (已脱敏)`) {
		t.Fatalf("expected secret sanitized in preview YAML")
	}
	if len(preview.Warnings) != 1 || !strings.Contains(preview.Warnings[0], "Capybara") {
		t.Fatalf("expected warning about stripped Capybara sub, got %v", preview.Warnings)
	}

	// 3. 当 Mihomo 拒绝热重载时，config.yaml 必须自动回滚
	rejectNextReload = true
	if _, err := svc.ApplyProfile(context.Background(), "ai-only-kitty"); err == nil {
		t.Fatalf("expected error when mihomo rejects reload")
	}
	afterRollbackBytes, _ := os.ReadFile(configPath)
	if string(afterRollbackBytes) != initialConfig {
		t.Fatalf("expected config.yaml rolled back to initial content")
	}

	// 4. 正常热重载：验证基础头（tun/dns/secret/bind-address/external-ui）完整保留且备份产生
	rejectNextReload = false
	applied, err := svc.ApplyProfile(context.Background(), "ai-only-kitty")
	if err != nil {
		t.Fatalf("ApplyProfile: %v", err)
	}
	if !applied.Reloaded {
		t.Fatalf("expected reloaded=true")
	}
	if _, err := os.Stat(applied.BackupPath); err != nil {
		t.Fatalf("expected backup file at %s: %v", applied.BackupPath, err)
	}
	if len(reloadCalls) != 2 || reloadCalls[1] != configPath {
		t.Fatalf("expected reload call to %s, got %v", configPath, reloadCalls)
	}

	writtenBytes, err := os.ReadFile(configPath)
	if err != nil {
		t.Fatal(err)
	}
	var parsed map[string]any
	if err := yaml.Unmarshal(writtenBytes, &parsed); err != nil {
		t.Fatalf("written config.yaml invalid yaml: %v", err)
	}
	if parsed["secret"] != "test-secret-token" || parsed["bind-address"] != "*" || parsed["external-ui"] != "ui" {
		t.Fatalf("expected base host fields preserved, got secret=%v bind=%v ui=%v", parsed["secret"], parsed["bind-address"], parsed["external-ui"])
	}
	tunMap, _ := parsed["tun"].(map[string]any)
	dnsMap, _ := parsed["dns"].(map[string]any)
	if tunMap["enable"] != true || dnsMap["listen"] != "0.0.0.0:53" {
		t.Fatalf("expected tun and dns preserved, got tun=%v dns=%v", tunMap, dnsMap)
	}
	groupsList, _ := parsed["proxy-groups"].([]any)
	if len(groupsList) != 1 {
		t.Fatalf("expected 1 proxy-group, got %d", len(groupsList))
	}
	g0 := groupsList[0].(map[string]any)
	use0 := g0["use"].([]any)
	if len(use0) != 1 || use0[0] != "Kitty Network" {
		t.Fatalf("expected filtered use=[Kitty Network], got %v", use0)
	}

	// 5. 测试订阅改名与代理组改名的级联更新
	if _, err := svc.UpsertSubscription(UpsertSubscriptionBody{
		OriginalID:          "Kitty Network",
		ID:                  "Kitty VIP",
		URL:                 "https://sub.example.com/kitty-v2",
		Interval:            intPtr(1800),
		HealthCheckEnabled:  boolPtr(true),
		HealthCheckInterval: intPtr(300),
	}); err != nil {
		t.Fatalf("rename subscription: %v", err)
	}
	if _, err := svc.UpsertProxyGroup(UpsertProxyGroupBody{
		OriginalName: "自动选择",
		Name:         "主出口",
		Type:         "url-test",
		Use:          []string{"Kitty VIP"},
	}); err != nil {
		t.Fatalf("rename proxy group: %v", err)
	}
	afterRename, err := svc.GetBuilderOverview()
	if err != nil {
		t.Fatal(err)
	}
	var updatedProf *ConfigProfile
	for i := range afterRename.Profiles {
		if afterRename.Profiles[i].ID == "ai-only-kitty" {
			updatedProf = &afterRename.Profiles[i]
			break
		}
	}
	if updatedProf == nil {
		t.Fatalf("missing ai-only-kitty profile")
	}
	if len(updatedProf.SubscriptionIDs) != 1 || updatedProf.SubscriptionIDs[0] != "Kitty VIP" {
		t.Fatalf("expected subscription rename cascaded to profile, got %v", updatedProf.SubscriptionIDs)
	}
	if len(updatedProf.ProxyGroupNames) != 1 || updatedProf.ProxyGroupNames[0] != "主出口" || updatedProf.MatchTarget != "主出口" {
		t.Fatalf("expected group rename cascaded to profile, got groups=%v match=%s", updatedProf.ProxyGroupNames, updatedProf.MatchTarget)
	}
}

func TestBuilderValidationErrors(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("FLCLASH_DATA_DIR", dir)
	svc := newTestFlClashService(t, dir)

	if _, err := svc.UpsertSubscription(UpsertSubscriptionBody{
		ID:  "SubA",
		URL: "https://sub.example.com/a",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpsertProxyGroup(UpsertProxyGroupBody{
		Name: "GroupA",
		Type: "url-test",
		Use:  []string{"SubA"},
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpsertProfile("broken", UpsertProfileBody{
		Name:            "缺少订阅",
		SubscriptionIDs: []string{},
		ProxyGroupNames: []string{"GroupA"},
		RuleSetBindings: []ProfileRuleBinding{},
		MatchTarget:     "GroupA",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.PreviewProfile("broken"); err == nil {
		t.Fatalf("expected validation error when GroupA has no enabled subscriptions")
	}

	// 桌面端 FlClash 模式禁止写入 config.yaml
	flclashDir := t.TempDir()
	t.Setenv("FLCLASH_DATA_DIR", flclashDir)
	if err := os.WriteFile(filepath.Join(flclashDir, "database.sqlite"), []byte{}, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ApplyProfile(context.Background(), "broken"); err == nil {
		t.Fatalf("expected ApplyProfile blocked for desktop flclash clientKind")
	}
}
