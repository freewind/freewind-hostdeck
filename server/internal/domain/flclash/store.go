package flclash

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const flclashStoreSchema = `
CREATE TABLE IF NOT EXISTS flclash_rule_sets (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_target TEXT NOT NULL DEFAULT 'DIRECT',
  rules_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_flclash_rule_sets_updated
  ON flclash_rule_sets (updated_at DESC);
CREATE TABLE IF NOT EXISTS flclash_lan_subscription (
  id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  token TEXT,
  updated_at INTEGER NOT NULL DEFAULT 0
);
`

type Store struct {
	conn        *sql.DB
	ruleSetsDir string
}

func NewStore(dbFile, ruleSetsDir string) (*Store, error) {
	if err := os.MkdirAll(ruleSetsDir, 0o755); err != nil {
		return nil, err
	}
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(flclashStoreSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init flclash tables: %w", err)
	}
	if _, err := conn.Exec(flclashBuilderStoreSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init flclash builder tables: %w", err)
	}
	return &Store{conn: conn, ruleSetsDir: ruleSetsDir}, nil
}

func (s *Store) Close() error {
	if s == nil || s.conn == nil {
		return nil
	}
	return s.conn.Close()
}

func (s *Store) localFilePathOf(slug string) string {
	return filepath.Join(s.ruleSetsDir, slug+".yaml")
}

func writeFileAtomic(filePath, content string) error {
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return err
	}
	mode := os.FileMode(0o644)
	if info, err := os.Lstat(filePath); err == nil {
		mode = info.Mode().Perm()
	}
	tmp := filepath.Join(filepath.Dir(filePath), ".ruleset."+strings.ReplaceAll(uuid.NewString(), "-", "")[:16]+".tmp")
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return err
	}
	_, werr := f.WriteString(content)
	if werr == nil {
		werr = f.Sync()
	}
	cerr := f.Close()
	if werr != nil {
		_ = os.Remove(tmp)
		return werr
	}
	if cerr != nil {
		_ = os.Remove(tmp)
		return cerr
	}
	_ = os.Chmod(tmp, mode)
	if err := os.Rename(tmp, filePath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func parseRulesJSON(raw string) []RuleEntry {
	var parsed []RuleEntry
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return make([]RuleEntry, 0)
	}
	return normalizeRuleEntries(parsed)
}

func (s *Store) ListRuleSets() ([]RuleSet, error) {
	rows, err := s.conn.Query(
		`SELECT slug, name, description, default_target, rules_json, created_at, updated_at
		 FROM flclash_rule_sets ORDER BY updated_at DESC, slug ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]RuleSet, 0)
	for rows.Next() {
		var rs RuleSet
		var rulesJSON string
		if err := rows.Scan(&rs.Slug, &rs.Name, &rs.Description, &rs.DefaultTarget, &rulesJSON, &rs.CreatedAt, &rs.UpdatedAt); err != nil {
			return nil, err
		}
		rs.Rules = parseRulesJSON(rulesJSON)
		rs.LocalFilePath = s.localFilePathOf(rs.Slug)
		out = append(out, rs)
	}
	return out, rows.Err()
}

func (s *Store) GetRuleSet(slug string) (*RuleSet, error) {
	if !isValidRuleSetSlug(slug) {
		return nil, nil
	}
	var rs RuleSet
	var rulesJSON string
	err := s.conn.QueryRow(
		`SELECT slug, name, description, default_target, rules_json, created_at, updated_at
		 FROM flclash_rule_sets WHERE slug = ?`, slug,
	).Scan(&rs.Slug, &rs.Name, &rs.Description, &rs.DefaultTarget, &rulesJSON, &rs.CreatedAt, &rs.UpdatedAt)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	rs.Rules = parseRulesJSON(rulesJSON)
	rs.LocalFilePath = s.localFilePathOf(rs.Slug)
	return &rs, nil
}

func (s *Store) UpsertRuleSet(slug string, input UpsertRuleSetBody) (RuleSet, error) {
	now := time.Now().Unix()
	existing, err := s.GetRuleSet(slug)
	if err != nil {
		return RuleSet{}, err
	}
	createdAt := now
	if existing != nil {
		createdAt = existing.CreatedAt
	}
	normalized := normalizeRuleEntries(input.Rules)
	name := strings.TrimSpace(input.Name)
	desc := strings.TrimSpace(input.Description)
	defaultTarget := strings.TrimSpace(input.DefaultTarget)
	if defaultTarget == "" {
		defaultTarget = "DIRECT"
	}

	if err := writeFileAtomic(s.localFilePathOf(slug), renderRuleSetYaml(normalized)); err != nil {
		return RuleSet{}, err
	}

	rulesJSON, _ := json.Marshal(normalized)
	_, err = s.conn.Exec(
		`INSERT INTO flclash_rule_sets (slug, name, description, default_target, rules_json, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(slug) DO UPDATE SET
		   name = excluded.name,
		   description = excluded.description,
		   default_target = excluded.default_target,
		   rules_json = excluded.rules_json,
		   updated_at = excluded.updated_at`,
		slug, name, desc, defaultTarget, string(rulesJSON), createdAt, now,
	)
	if err != nil {
		return RuleSet{}, err
	}
	return RuleSet{
		Slug:          slug,
		Name:          name,
		Description:   desc,
		DefaultTarget: defaultTarget,
		Rules:         normalized,
		LocalFilePath: s.localFilePathOf(slug),
		CreatedAt:     createdAt,
		UpdatedAt:     now,
	}, nil
}

func (s *Store) RemoveRuleSet(slug string) (bool, error) {
	if !isValidRuleSetSlug(slug) {
		return false, nil
	}
	res, err := s.conn.Exec("DELETE FROM flclash_rule_sets WHERE slug = ?", slug)
	if err != nil {
		return false, err
	}
	_ = os.Remove(s.localFilePathOf(slug))
	_ = s.removeRuleSetFromProfiles(slug)
	n, _ := res.RowsAffected()
	return n > 0, nil
}

type legacyCustomRule struct {
	ruleType string
	value    string
	target   string
}

func (s *Store) ReadLegacyCustomRules() []legacyCustomRule {
	var tableName string
	if err := s.conn.QueryRow("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'clash_merge_config'").Scan(&tableName); err != nil {
		return nil
	}
	var payload string
	if err := s.conn.QueryRow("SELECT payload FROM clash_merge_config WHERE id = 1").Scan(&payload); err != nil {
		return nil
	}
	var parsed struct {
		CustomRules []struct {
			Type   string `json:"type"`
			Value  string `json:"value"`
			Target string `json:"target"`
		} `json:"customRules"`
	}
	if err := json.Unmarshal([]byte(payload), &parsed); err != nil {
		return nil
	}
	out := make([]legacyCustomRule, 0, len(parsed.CustomRules))
	for _, r := range parsed.CustomRules {
		switch r.Type {
		case "DOMAIN", "DOMAIN-SUFFIX", "DOMAIN-KEYWORD", "GEOSITE":
		default:
			continue
		}
		v := strings.TrimSpace(r.Value)
		t := strings.TrimSpace(r.Target)
		if v != "" && t != "" {
			out = append(out, legacyCustomRule{ruleType: r.Type, value: v, target: t})
		}
	}
	return out
}

// --- LAN subscription ---

type lanSubState struct {
	enabled   bool
	token     *string
	updatedAt *int64
}

func generateToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func (s *Store) GetLanSubState() lanSubState {
	var enabled int
	var token sql.NullString
	var updatedAt sql.NullInt64
	err := s.conn.QueryRow("SELECT enabled, token, updated_at FROM flclash_lan_subscription WHERE id = 'local'").Scan(&enabled, &token, &updatedAt)
	if err != nil {
		return lanSubState{}
	}
	var tokPtr *string
	if token.Valid && token.String != "" {
		t := token.String
		tokPtr = &t
	}
	var updPtr *int64
	if updatedAt.Valid && updatedAt.Int64 > 0 {
		u := updatedAt.Int64
		updPtr = &u
	}
	return lanSubState{
		enabled:   enabled == 1 && tokPtr != nil,
		token:     tokPtr,
		updatedAt: updPtr,
	}
}

func (s *Store) ApplyLanSubAction(action string) (lanSubState, error) {
	cur := s.GetLanSubState()
	now := time.Now().Unix()
	nextEnabled := 1
	if action == "disable" {
		nextEnabled = 0
	}
	var nextToken *string
	switch action {
	case "rotate":
		t := generateToken()
		nextToken = &t
	case "enable":
		if cur.token != nil && reTokenPattern.MatchString(*cur.token) {
			nextToken = cur.token
		} else {
			t := generateToken()
			nextToken = &t
		}
	default:
		nextToken = cur.token
	}
	_, err := s.conn.Exec(
		`INSERT INTO flclash_lan_subscription (id, enabled, token, updated_at)
		 VALUES ('local', ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   enabled = excluded.enabled,
		   token = excluded.token,
		   updated_at = excluded.updated_at`,
		nextEnabled, nextToken, now,
	)
	if err != nil {
		return lanSubState{}, err
	}
	return lanSubState{
		enabled:   nextEnabled == 1 && nextToken != nil,
		token:     nextToken,
		updatedAt: &now,
	}, nil
}

func (s *Store) VerifyLanSubToken(candidate string) bool {
	if !reTokenPattern.MatchString(candidate) {
		return false
	}
	st := s.GetLanSubState()
	if !st.enabled || st.token == nil {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(candidate), []byte(*st.token)) == 1
}

type lanProxyEndpoint struct {
	allowLan  *bool
	proxyPort *int
	proxyType *string
}

func extractProxyConfigFields(doc map[string]any) lanProxyEndpoint {
	var ep lanProxyEndpoint
	if al, ok := doc["allow-lan"].(bool); ok {
		ep.allowLan = &al
	}
	posInt := func(v any) *int {
		if n, ok := intFromAny(v); ok && n > 0 {
			return &n
		}
		return nil
	}
	if p := posInt(doc["mixed-port"]); p != nil {
		pt := "socks5"
		ep.proxyPort = p
		ep.proxyType = &pt
		return ep
	}
	if p := posInt(doc["socks-port"]); p != nil {
		pt := "socks5"
		ep.proxyPort = p
		ep.proxyType = &pt
		return ep
	}
	if p := posInt(doc["port"]); p != nil {
		pt := "http"
		ep.proxyPort = p
		ep.proxyType = &pt
		return ep
	}
	return ep
}

func (s *Service) readLanProxyEndpoint(ctx context.Context) lanProxyEndpoint {
	if val, _, err := s.ctrl.requestRead(ctx, "configs"); err == nil {
		if m, ok := val.(map[string]any); ok {
			return extractProxyConfigFields(m)
		}
	}
	dataDir := s.resolveSettings().dataDir
	if raw, err := os.ReadFile(filepath.Join(dataDir, "config.yaml")); err == nil {
		return extractProxyConfigFields(parseYamlRecord(string(raw)))
	}
	return lanProxyEndpoint{}
}

func defaultNodeLabel() string {
	host, _ := os.Hostname()
	clean := strings.TrimSpace(strings.TrimSuffix(host, ".local"))
	if clean == "" {
		clean = "Router"
	}
	return fmt.Sprintf("🏠 %s 统一出口", clean)
}

func renderLanSubscriptionYaml(serverHost string, port int, proxyType, nodeName string) string {
	udpLine := ""
	if proxyType == "socks5" {
		udpLine = "\n    udp: true"
	}
	qNode, _ := json.Marshal(nodeName)
	qHost, _ := json.Marshal(serverHost)
	return strings.Join([]string{
		"# 由 HostDeck 生成：局域网统一出口配置（规则与出口节点均由该主机实时调度）",
		"mixed-port: 7890",
		"allow-lan: false",
		"mode: rule",
		"dns:",
		"  enable: true",
		"  enhanced-mode: fake-ip",
		"  nameserver:",
		`    - "223.5.5.5"`,
		`    - "119.29.29.29"`,
		"proxies:",
		fmt.Sprintf("  - name: %s", string(qNode)),
		fmt.Sprintf("    type: %s", proxyType),
		fmt.Sprintf("    server: %s", string(qHost)),
		fmt.Sprintf("    port: %d%s", port, udpLine),
		"proxy-groups:",
		`  - name: "统一出口"`,
		"    type: select",
		"    proxies:",
		fmt.Sprintf("      - %s", string(qNode)),
		"      - DIRECT",
		"rules:",
		`  - "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve"`,
		`  - "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve"`,
		`  - "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve"`,
		`  - "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve"`,
		`  - "MATCH,统一出口"`,
		"",
	}, "\n")
}

func isLoopbackHost(host string) bool {
	lower := strings.ToLower(host)
	return lower == "localhost" || lower == "127.0.0.1" || lower == "::1" || strings.HasPrefix(lower, "127.")
}

func firstLocalLanIPv4() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return ""
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip4 := ipNet.IP.To4()
			if ip4 == nil || ip4.IsLoopback() || ip4.IsLinkLocalUnicast() {
				continue
			}
			return ip4.String()
		}
	}
	return ""
}

func resolveLanServerHost(hostHeader string) string {
	raw := strings.TrimSpace(hostHeader)
	fromHeader := ""
	if raw != "" {
		if u, err := url.Parse("http://" + raw); err == nil {
			h := strings.Trim(u.Hostname(), "[]")
			if h != "" {
				fromHeader = h
			}
		}
	}
	if fromHeader != "" && !isLoopbackHost(fromHeader) {
		return fromHeader
	}
	if lanIP := firstLocalLanIPv4(); lanIP != "" {
		return lanIP
	}
	if fromHeader != "" {
		return fromHeader
	}
	return "127.0.0.1"
}

var reNonSafeHost = regexp.MustCompile(`[^A-Za-z0-9_-]+`)

func (s *Service) GetLanSubscriptionStatus(ctx context.Context, hostHeader string) LanSubscriptionResponse {
	st := s.store.GetLanSubState()
	ep := s.readLanProxyEndpoint(ctx)
	serverHost := resolveLanServerHost(hostHeader)
	nodeName := defaultNodeLabel()
	port := 7897
	if ep.proxyPort != nil {
		port = *ep.proxyPort
	}
	pType := "socks5"
	if ep.proxyType != nil {
		pType = *ep.proxyType
	}
	var subPath *string
	if st.enabled && st.token != nil {
		p := "/api/flclash/sub/" + *st.token + ".yaml"
		subPath = &p
	}
	return LanSubscriptionResponse{
		Enabled:          st.enabled,
		SubscriptionPath: subPath,
		AllowLan:         ep.allowLan,
		ProxyPort:        ep.proxyPort,
		ProxyType:        ep.proxyType,
		NodeName:         nodeName,
		SampleYaml:       renderLanSubscriptionYaml(serverHost, port, pType, nodeName),
		UpdatedAt:        st.updatedAt,
	}
}

func (s *Service) UpdateLanSubscription(ctx context.Context, action, hostHeader string) (LanSubscriptionResponse, error) {
	ep := s.readLanProxyEndpoint(ctx)
	if action != "disable" && (ep.allowLan == nil || !*ep.allowLan) {
		return LanSubscriptionResponse{}, httpx.Conflict("当前主机 Mihomo 未开启 allow-lan，无法开启局域网统一出口订阅")
	}
	if action != "disable" && ep.proxyPort == nil {
		return LanSubscriptionResponse{}, httpx.Conflict("当前主机未配置 mixed-port / socks-port / port 监听端口")
	}
	if _, err := s.store.ApplyLanSubAction(action); err != nil {
		return LanSubscriptionResponse{}, err
	}
	return s.GetLanSubscriptionStatus(ctx, hostHeader), nil
}

func (s *Service) ServeLanSubscriptionYaml(ctx context.Context, fileParam, hostHeader string) (string, string, error) {
	if !strings.HasSuffix(fileParam, ".yaml") {
		return "", "", httpx.NotFound("订阅不存在或已关闭")
	}
	token := strings.TrimSuffix(fileParam, ".yaml")
	if !s.store.VerifyLanSubToken(token) {
		return "", "", httpx.NotFound("订阅不存在或已关闭")
	}
	ep := s.readLanProxyEndpoint(ctx)
	if ep.allowLan == nil || !*ep.allowLan || ep.proxyPort == nil || ep.proxyType == nil {
		return "", "", httpx.Conflict("当前主机未开启 allow-lan 或代理端口不可用")
	}
	serverHost := resolveLanServerHost(hostHeader)
	host, _ := os.Hostname()
	safeHost := strings.Trim(reNonSafeHost.ReplaceAllString(host, "-"), "-")
	if safeHost == "" {
		safeHost = "router"
	}
	yamlText := renderLanSubscriptionYaml(serverHost, *ep.proxyPort, *ep.proxyType, defaultNodeLabel())
	return yamlText, "hostdeck-" + safeHost + ".yaml", nil
}
