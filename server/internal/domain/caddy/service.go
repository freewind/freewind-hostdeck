package caddy

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const (
	TaskKindApply         = "caddy_config_apply"
	TaskKindServiceAction = "caddy_service_action"
	TaskRequestIDHeader   = "X-Task-Request-Id"

	versionTimeout  = 3 * time.Second
	adaptTimeout    = 5 * time.Second
	validateTimeout = 15 * time.Second
	reloadTimeout   = 30 * time.Second
	adminTimeout    = 2 * time.Second
	verifyTimeout   = 5 * time.Second

	unsupportedSampleLimit = 20
	backupKeep             = 20
)

var (
	reTaskRequestID = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
	reAdaptErrLine  = regexp.MustCompile(`^Error:\s*-:(\d+):\s*(.+)$`)
	reSchemePrefix  = regexp.MustCompile(`^https?://`)
)

type Service struct {
	cfg    *config.Config
	store  *Store
	runner *tasks.Runner
}

func New(cfg *config.Config, runner *tasks.Runner) (*Service, error) {
	store, err := NewStore(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	s := &Service{
		cfg:    cfg,
		store:  store,
		runner: runner,
	}
	if runner != nil {
		runner.Register(TaskKindApply, s.executeApply)
		runner.Register(TaskKindServiceAction, s.executeServiceAction)
	}
	return s, nil
}

func (s *Service) Close() error {
	if s == nil || s.store == nil {
		return nil
	}
	return s.store.Close()
}

type targets struct {
	configFile   string
	binaryPath   string
	adminURL     string
	launchdLabel string
}

func fileExists(p string) bool {
	if p == "" {
		return false
	}
	_, err := os.Stat(p)
	return err == nil
}

func (s *Service) resolveTargets() targets {
	var override struct {
		Caddy struct {
			ConfigFile  string `json:"configFile"`
			BinaryPath  string `json:"binaryPath"`
			AdminURL    string `json:"adminUrl"`
			ServiceName string `json:"serviceName"`
		} `json:"caddy"`
	}
	if s.cfg != nil && s.cfg.SettingsDatabaseFile != "" {
		if conn, err := db.OpenReadOnly(s.cfg.SettingsDatabaseFile); err == nil {
			var raw sql.NullString
			if err := conn.QueryRow("SELECT config_json FROM server_feature_config WHERE id = 'local'").Scan(&raw); err == nil && raw.Valid {
				_ = json.Unmarshal([]byte(raw.String), &override)
			}
			_ = conn.Close()
		}
	}

	home, _ := os.UserHomeDir()
	detectedBin := cli.FindBin("caddy", "/usr/bin/caddy", "/usr/local/bin/caddy", "/opt/homebrew/bin/caddy", filepath.Join(home, "bin", "caddy"))
	cfgFile := strings.TrimSpace(override.Caddy.ConfigFile)
	if cfgFile != "" {
		if abs, err := filepath.Abs(cfgFile); err == nil {
			cfgFile = abs
		}
	} else if fileExists(s.cfg.CaddyConfigFile) {
		cfgFile = s.cfg.CaddyConfigFile
	} else if fileExists("/etc/caddy/Caddyfile") {
		cfgFile = "/etc/caddy/Caddyfile"
	} else {
		cfgFile = s.cfg.CaddyConfigFile
	}

	binPath := strings.TrimSpace(override.Caddy.BinaryPath)
	if binPath != "" {
		if abs, err := filepath.Abs(binPath); err == nil {
			binPath = abs
		}
	} else if detectedBin != "" {
		binPath = detectedBin
	} else {
		binPath = s.cfg.CaddyBinary
	}

	adminURL := strings.TrimSpace(override.Caddy.AdminURL)
	if adminURL == "" {
		adminURL = s.cfg.CaddyAdminURL
	}

	label := strings.TrimSpace(override.Caddy.ServiceName)
	if label == "" {
		if runtime.GOOS == "darwin" {
			label = s.cfg.CaddyLaunchdLabel
		} else {
			label = "caddy"
		}
	}

	return targets{
		configFile:   cfgFile,
		binaryPath:   binPath,
		adminURL:     adminURL,
		launchdLabel: label,
	}
}

func readConfigText(file string) (string, error) {
	b, err := os.ReadFile(file)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", httpx.NotFound("找不到 Caddy 配置文件：" + file)
		}
		if errors.Is(err, os.ErrPermission) {
			return "", httpx.Forbidden("没有权限读取 Caddy 配置文件：" + file)
		}
		return "", fmt.Errorf("读取 Caddy 配置文件失败：%s: %w", file, err)
	}
	return string(b), nil
}

func probeProcessRunning(ctx context.Context, label string) bool {
	if runtime.GOOS == "linux" {
		res, err := cli.Run(ctx, versionTimeout, "systemctl", "is-active", label)
		return err == nil && strings.TrimSpace(res.Stdout) == "active"
	}
	return cli.ReadLaunchdRuntime(ctx, "user", label).Running
}

func probeVersion(ctx context.Context, binaryPath string) *string {
	res, err := cli.Run(ctx, versionTimeout, binaryPath, "version")
	if err != nil {
		return nil
	}
	fields := strings.Fields(strings.TrimSpace(res.Stdout))
	if len(fields) == 0 {
		return nil
	}
	v := fields[0]
	return &v
}

func probeAdminReachable(ctx context.Context, adminURL string) bool {
	client := &http.Client{Timeout: adminTimeout}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(adminURL, "/")+"/config/", nil)
	if err != nil {
		return false
	}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func firstOutputLine(stderr, stdout string) string {
	for _, text := range []string{stderr, stdout} {
		for _, raw := range strings.Split(text, "\n") {
			line := strings.TrimSpace(raw)
			if line != "" {
				if len(line) > 300 {
					return line[:300]
				}
				return line
			}
		}
	}
	return "caddy 未输出原因"
}

func formatAdaptErrorLines(stderr, stdout string) []string {
	lines := make([]string, 0)
	for _, text := range []string{stderr, stdout} {
		for _, raw := range strings.Split(text, "\n") {
			line := strings.TrimSpace(raw)
			if line == "" {
				continue
			}
			if m := reAdaptErrLine.FindStringSubmatch(line); len(m) == 3 {
				lines = append(lines, fmt.Sprintf("第 %s 行：%s", m[1], m[2]))
			} else {
				if len(line) > 300 {
					line = line[:300]
				}
				lines = append(lines, line)
			}
			if len(lines) >= unsupportedSampleLimit {
				return lines
			}
		}
	}
	if len(lines) == 0 {
		return []string{"caddy adapt 未输出具体错误原因"}
	}
	return lines
}

type adaptResult struct {
	ok      bool
	config  any
	samples []string
	reason  string
}

func adaptCaddyConfig(ctx context.Context, binaryPath, text string) adaptResult {
	runCtx, cancel := context.WithTimeout(ctx, adaptTimeout)
	defer cancel()
	bin := cli.ResolveBin(binaryPath)
	cmd := exec.CommandContext(runCtx, bin, "adapt", "--config", "-", "--adapter", "caddyfile")
	cmd.Stdin = strings.NewReader(text)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if err == nil {
		var parsed any
		if jerr := json.Unmarshal(stdout.Bytes(), &parsed); jerr != nil {
			return adaptResult{
				ok:      false,
				samples: []string{"caddy adapt 返回了无效的 JSON"},
				reason:  "配置文件解析结果异常，无法安全应用变更",
			}
		}
		return adaptResult{ok: true, config: parsed}
	}
	if errors.Is(err, exec.ErrNotFound) || errors.Is(err, os.ErrNotExist) {
		return adaptResult{
			ok:      false,
			samples: []string{"找不到 Caddy 可执行文件：" + binaryPath},
			reason:  fmt.Sprintf("找不到 Caddy 可执行文件（%s），无法解析配置", binaryPath),
		}
	}
	return adaptResult{
		ok:      false,
		samples: formatAdaptErrorLines(stderr.String(), stdout.String()),
		reason:  "配置文件无法通过 caddy adapt 解析，请先修正语法",
	}
}

type cmdResult struct {
	ok        bool
	timedOut  bool
	firstLine string
}

func runCaddyCmd(ctx context.Context, binaryPath string, args []string, timeout time.Duration) cmdResult {
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	bin := cli.ResolveBin(binaryPath)
	cmd := exec.CommandContext(runCtx, bin, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if err == nil {
		return cmdResult{ok: true}
	}
	timedOut := errors.Is(runCtx.Err(), context.DeadlineExceeded)
	return cmdResult{
		ok:        false,
		timedOut:  timedOut,
		firstLine: firstOutputLine(stderr.String(), stdout.String()),
	}
}

func validateCandidateConfig(ctx context.Context, binaryPath, configFile, candidate string) cmdResult {
	tmp := filepath.Join(
		filepath.Dir(configFile),
		fmt.Sprintf(".%s.%s.validate.tmp", filepath.Base(configFile), uuid.NewString()[:8]),
	)
	if err := os.WriteFile(tmp, []byte(candidate), 0o644); err != nil {
		return cmdResult{ok: false, firstLine: err.Error()}
	}
	defer func() { _ = os.Remove(tmp) }()
	return runCaddyCmd(ctx, binaryPath, []string{"validate", "--config", tmp, "--adapter", "caddyfile"}, validateTimeout)
}

func (s *Service) collectStatus(ctx context.Context, t targets, managedPresent bool) Status {
	var (
		running   bool
		version   *string
		reachable bool
		wg        sync.WaitGroup
	)
	wg.Add(3)
	go func() { defer wg.Done(); running = probeProcessRunning(ctx, t.launchdLabel) }()
	go func() { defer wg.Done(); version = probeVersion(ctx, t.binaryPath) }()
	go func() { defer wg.Done(); reachable = probeAdminReachable(ctx, t.adminURL) }()
	wg.Wait()

	return Status{
		ProcessRunning:       running,
		Version:              version,
		ConfigFile:           t.configFile,
		BinaryPath:           t.binaryPath,
		LaunchdLabel:         t.launchdLabel,
		AdminURL:             t.adminURL,
		AdminReachable:       reachable,
		ManagedRegionPresent: managedPresent,
		ReadAt:               float64(time.Now().UnixMilli()) / 1000.0,
	}
}

type inspection struct {
	managedRegionPresent bool
	managedRules         []Rule
	externalRules        []ExternalRule
	certificates         []Certificate
	unsupportedLines     int
	unsupportedSamples   []string
	adaptFailureReason   *string
}

func inspectCaddyConfig(ctx context.Context, text string, t targets) inspection {
	region := extractManagedRegionBody(text)
	externalText := text
	if region != nil {
		externalText, _ = replaceManagedRegion(text, "")
	}
	adapted := adaptCaddyConfig(ctx, t.binaryPath, externalText)

	externalRules := make([]ExternalRule, 0)
	unsupportedSamples := make([]string, 0)
	var adaptFailureReason *string
	certificates := make([]Certificate, 0)

	if adapted.ok {
		for _, pr := range extractRulesFromCaddyJSON(adapted.config, externalText, "external") {
			externalRules = append(externalRules, ExternalRule{
				ID:          pr.id,
				MatchKind:   pr.matchKind,
				Host:        pr.host,
				PathPrefix:  pr.pathPrefix,
				StripPrefix: pr.stripPrefix,
				Upstream:    pr.upstream,
				Line:        pr.line,
			})
		}
		certificates = readCertificateDetails(extractTLSBindingsFromCaddyJSON(adapted.config))
	} else {
		samples := adapted.samples
		if len(samples) > unsupportedSampleLimit {
			samples = samples[:unsupportedSampleLimit]
		}
		unsupportedSamples = samples
		reason := adapted.reason
		adaptFailureReason = &reason
	}

	if region == nil {
		return inspection{
			managedRegionPresent: false,
			managedRules:         make([]Rule, 0),
			externalRules:        externalRules,
			certificates:         certificates,
			unsupportedLines:     len(unsupportedSamples),
			unsupportedSamples:   unsupportedSamples,
			adaptFailureReason:   adaptFailureReason,
		}
	}

	managedRules, _ := parseManagedRegionRules(region.bodyText, region.startLine)
	return inspection{
		managedRegionPresent: true,
		managedRules:         managedRules,
		externalRules:        externalRules,
		certificates:         certificates,
		unsupportedLines:     len(unsupportedSamples),
		unsupportedSamples:   unsupportedSamples,
		adaptFailureReason:   adaptFailureReason,
	}
}

func (s *Service) ReadStatus(ctx context.Context) (Status, error) {
	t := s.resolveTargets()
	text, err := readConfigText(t.configFile)
	if err != nil {
		return Status{}, err
	}
	return s.collectStatus(ctx, t, extractManagedRegionBody(text) != nil), nil
}

func (s *Service) ReadRules(ctx context.Context) (RulesResponse, error) {
	t := s.resolveTargets()
	text, err := readConfigText(t.configFile)
	if err != nil {
		return RulesResponse{}, err
	}
	insp := inspectCaddyConfig(ctx, text, t)
	status := s.collectStatus(ctx, t, insp.managedRegionPresent)

	var blockedReason *string
	if !insp.managedRegionPresent {
		r := "现有配置尚未建立受管区域标记（# hostdeck:rules:start / end），无法按规则编辑；可先在「配置文件」标签页直接编辑"
		blockedReason = &r
	} else if insp.adaptFailureReason != nil {
		blockedReason = insp.adaptFailureReason
	} else if len(insp.externalRules) > 0 {
		r := "受管区域外还存在 host/path 转发规则，请先在「配置文件」里清理或移入受管区域"
		blockedReason = &r
	}

	return RulesResponse{
		Status:             status,
		Rules:              insp.managedRules,
		ExternalRules:      insp.externalRules,
		Certificates:       insp.certificates,
		UnsupportedLines:   insp.unsupportedLines,
		UnsupportedSamples: insp.unsupportedSamples,
		RawContent:         text,
		FileFingerprint:    sha256Text(text),
		PreviewText:        generateManagedRules(insp.managedRules),
		Writable:           blockedReason == nil,
		BlockedReason:      blockedReason,
	}, nil
}

func (s *Service) ValidateDraft(ctx context.Context, input ValidateInput) (ValidateResult, error) {
	t := s.resolveTargets()
	text, err := readConfigText(t.configFile)
	if err != nil {
		return ValidateResult{}, err
	}
	if input.ExpectedFingerprint != nil && *input.ExpectedFingerprint != "" && sha256Text(text) != *input.ExpectedFingerprint {
		return ValidateResult{
			Valid:   false,
			Message: "Caddyfile 在本地已被外部修改，请先重新读取后再检查",
			Errors:  []string{"文件指纹已变化，请刷新后再试"},
		}, nil
	}

	if input.Mode == "raw" {
		if strings.TrimSpace(input.RawContent) == "" {
			return ValidateResult{
				Valid:   false,
				Message: "配置文件内容不能为空",
				Errors:  []string{"请输入有效的 Caddyfile 配置内容"},
			}, nil
		}
		adapted := adaptCaddyConfig(ctx, t.binaryPath, input.RawContent)
		if !adapted.ok {
			return ValidateResult{
				Valid:   false,
				Message: adapted.reason,
				Errors:  adapted.samples,
			}, nil
		}
		val := validateCandidateConfig(ctx, t.binaryPath, t.configFile, input.RawContent)
		if !val.ok {
			return ValidateResult{
				Valid:   false,
				Message: "Caddy 官方校验未通过：" + val.firstLine,
				Errors:  []string{val.firstLine},
			}, nil
		}
		return ValidateResult{
			Valid:   true,
			Message: "校验通过：Caddyfile 语法与配置有效",
			Errors:  make([]string, 0),
		}, nil
	}

	if input.Mode != "rules" {
		return ValidateResult{}, httpx.BadRequest("不支持的校验模式")
	}

	rules, errs := normalizeAndValidateDraftRules(input.Rules)
	if len(errs) > 0 {
		return ValidateResult{
			Valid:   false,
			Message: fmt.Sprintf("发现 %d 处规则配置问题", len(errs)),
			Errors:  errs,
		}, nil
	}

	preview := generateManagedRules(rules)
	insp := inspectCaddyConfig(ctx, text, t)
	if !insp.managedRegionPresent {
		return ValidateResult{
			Valid:       false,
			Message:     "Caddyfile 中缺少受管区域标记",
			Errors:      []string{"找不到成对的 # hostdeck:rules:start / # hostdeck:rules:end"},
			PreviewText: preview,
		}, nil
	}
	if insp.adaptFailureReason != nil {
		return ValidateResult{
			Valid:       false,
			Message:     *insp.adaptFailureReason,
			Errors:      insp.unsupportedSamples,
			PreviewText: preview,
		}, nil
	}
	candidate, replaced := replaceManagedRegion(text, preview)
	if !replaced {
		return ValidateResult{
			Valid:       false,
			Message:     "配置文件里找不到成对的受管区域标记",
			Errors:      []string{"找不到成对的 # hostdeck:rules:start / # hostdeck:rules:end"},
			PreviewText: preview,
		}, nil
	}
	val := validateCandidateConfig(ctx, t.binaryPath, t.configFile, candidate)
	if !val.ok {
		return ValidateResult{
			Valid:       false,
			Message:     "Caddy 官方校验未通过：" + val.firstLine,
			Errors:      []string{val.firstLine},
			PreviewText: preview,
		}, nil
	}
	return ValidateResult{
		Valid:       true,
		Message:     fmt.Sprintf("校验通过：共 %d 条规则，Caddyfile 语法与配置有效", len(rules)),
		Errors:      make([]string, 0),
		PreviewText: preview,
	}, nil
}

type applyReadiness struct {
	text      string
	candidate string
	rules     []Rule
}

func (s *Service) assertApplyReady(ctx context.Context, input ApplyInput, t targets) (applyReadiness, error) {
	text, err := readConfigText(t.configFile)
	if err != nil {
		return applyReadiness{}, err
	}
	if input.ExpectedFingerprint != "" && sha256Text(text) != input.ExpectedFingerprint {
		return applyReadiness{}, httpx.Conflict("Caddyfile 已被其他程序修改，请重新读取后再应用：" + t.configFile)
	}

	if input.Mode == "raw" {
		if strings.TrimSpace(input.RawContent) == "" {
			return applyReadiness{}, httpx.BadRequest("配置文件内容不能为空")
		}
		adapted := adaptCaddyConfig(ctx, t.binaryPath, input.RawContent)
		if !adapted.ok {
			msg := adapted.reason
			if len(adapted.samples) > 0 {
				msg = adapted.samples[0]
			}
			return applyReadiness{}, httpx.BadRequest(msg)
		}
		extracted := extractRulesFromCaddyJSON(adapted.config, input.RawContent, "managed")
		rules := make([]Rule, 0, len(extracted))
		for idx, pr := range extracted {
			rules = append(rules, Rule{
				ID:          pr.id,
				Name:        defaultRuleLabel(pr.matchKind, pr.host, pr.pathPrefix),
				Note:        "",
				MatchKind:   pr.matchKind,
				Host:        pr.host,
				PathPrefix:  pr.pathPrefix,
				StripPrefix: pr.stripPrefix,
				Upstream:    pr.upstream,
				Enabled:     true,
				SortOrder:   idx,
			})
		}
		return applyReadiness{text: text, candidate: input.RawContent, rules: rules}, nil
	}

	if input.Mode != "rules" {
		return applyReadiness{}, httpx.BadRequest("不支持的应用模式")
	}

	rules, errs := normalizeAndValidateDraftRules(input.Rules)
	if len(errs) > 0 {
		return applyReadiness{}, httpx.BadRequest(errs[0])
	}
	insp := inspectCaddyConfig(ctx, text, t)
	if !insp.managedRegionPresent {
		return applyReadiness{}, httpx.Conflict("现有配置尚未建立受管区域标记（# hostdeck:rules:start / end）：" + t.configFile)
	}
	if insp.adaptFailureReason != nil {
		return applyReadiness{}, httpx.Conflict(fmt.Sprintf("Caddyfile 解析失败（%s）：%s", t.configFile, *insp.adaptFailureReason))
	}
	if len(insp.externalRules) > 0 {
		return applyReadiness{}, httpx.Conflict("受管区域外还存在 host/path 转发规则，请先在「配置文件」里清理或移入受管区域：" + t.configFile)
	}
	candidate, replaced := replaceManagedRegion(text, generateManagedRules(rules))
	if !replaced {
		return applyReadiness{}, httpx.Conflict("配置文件里找不到成对的受管区域标记，无法安全替换：" + t.configFile)
	}
	return applyReadiness{text: text, candidate: candidate, rules: rules}, nil
}

// --- Running config verification & backup/atomic write ---

type runningValues struct {
	dial map[string]struct{}
	host map[string]struct{}
	path map[string]struct{}
}

func collectRunningValues(node any, v *runningValues) {
	switch val := node.(type) {
	case []any:
		for _, item := range val {
			collectRunningValues(item, v)
		}
	case map[string]any:
		for k, sub := range val {
			var dst map[string]struct{}
			switch k {
			case "dial":
				dst = v.dial
			case "host":
				dst = v.host
			case "path":
				dst = v.path
			}
			if dst != nil {
				switch sv := sub.(type) {
				case string:
					dst[sv] = struct{}{}
				case []any:
					for _, elem := range sv {
						if s, ok := elem.(string); ok {
							dst[s] = struct{}{}
						}
					}
				}
			}
			collectRunningValues(sub, v)
		}
	}
}

func fetchRunningConfig(ctx context.Context, adminURL string) (any, error) {
	client := &http.Client{Timeout: verifyTimeout}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(adminURL, "/")+"/config/", nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("读取运行配置失败（HTTP %d）", resp.StatusCode)
	}
	var parsed any
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, err
	}
	return parsed, nil
}

func missingTargets(rules []Rule, vals *runningValues) []string {
	var missing []string
	for _, r := range rules {
		if !r.Enabled {
			continue
		}
		expectedDial := reSchemePrefix.ReplaceAllString(r.Upstream, "")
		if _, ok := vals.dial[expectedDial]; !ok {
			missing = append(missing, "上游 "+r.Upstream)
		}
		if r.MatchKind == "host" && r.Host != nil {
			if _, ok := vals.host[*r.Host]; !ok {
				missing = append(missing, "域名 "+*r.Host)
			}
		}
		if r.MatchKind == "path" && r.PathPrefix != nil {
			if _, ok := vals.path[*r.PathPrefix]; !ok {
				missing = append(missing, "路径 "+*r.PathPrefix)
			}
		}
	}
	return missing
}

func runningFingerprintOf(vals *runningValues) string {
	sortedKeys := func(m map[string]struct{}) []string {
		out := make([]string, 0, len(m))
		for k := range m {
			out = append(out, k)
		}
		sort.Strings(out)
		return out
	}
	b, _ := json.Marshal(struct {
		Dial []string `json:"dial"`
		Host []string `json:"host"`
		Path []string `json:"path"`
	}{
		Dial: sortedKeys(vals.dial),
		Host: sortedKeys(vals.host),
		Path: sortedKeys(vals.path),
	})
	return sha256Text(string(b))
}

func writeBackup(backupDir, text string) (string, error) {
	if err := os.MkdirAll(backupDir, 0o755); err != nil {
		return "", err
	}
	stamp := time.Now().Format("20060102150405")
	file := filepath.Join(backupDir, stamp+"-Caddyfile")
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		return "", err
	}
	if entries, err := os.ReadDir(backupDir); err == nil {
		var names []string
		for _, e := range entries {
			if strings.HasSuffix(e.Name(), "-Caddyfile") {
				names = append(names, e.Name())
			}
		}
		sort.Strings(names)
		if len(names) > backupKeep {
			for _, old := range names[:len(names)-backupKeep] {
				_ = os.Remove(filepath.Join(backupDir, old))
			}
		}
	}
	return file, nil
}

func atomicWrite(target, content string) error {
	mode := os.FileMode(0o644)
	if info, err := os.Stat(target); err == nil {
		mode = info.Mode().Perm()
	}
	tmp := filepath.Join(
		filepath.Dir(target),
		fmt.Sprintf(".%s.%s.tmp", filepath.Base(target), uuid.NewString()[:8]),
	)
	if err := os.WriteFile(tmp, []byte(content), mode); err != nil {
		return err
	}
	_ = os.Chmod(tmp, mode)
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func (s *Service) executeApply(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	var input ApplyInput
	if v, ok := rawPayload.(ApplyInput); ok {
		input = v
	} else {
		b, err := json.Marshal(rawPayload)
		if err != nil || json.Unmarshal(b, &input) != nil {
			return tasks.Outcome{}, httpx.BadRequest("Caddy 应用载荷非法")
		}
	}
	t := s.resolveTargets()
	var total int64 = 5
	step := func(done int64, stage string) {
		report(tasks.Progress{Stage: stage, Current: &done, Total: &total})
	}

	step(0, "校验配置")
	ready, err := s.assertApplyReady(ctx, input, t)
	if err != nil {
		return tasks.Outcome{}, err
	}
	val := validateCandidateConfig(ctx, t.binaryPath, t.configFile, ready.candidate)
	if !val.ok {
		return tasks.Outcome{}, httpx.BadRequest("配置校验未通过：" + val.firstLine)
	}

	record := func(status, message string, verified bool, runningFP, backupFile *string) ApplyResult {
		id := uuid.NewString()
		appliedAt := time.Now().Unix()
		_ = s.store.InsertApplyRecord(ApplyRecord{
			ID:                 id,
			AppliedAt:          appliedAt,
			Status:             status,
			Message:            message,
			Rules:              ready.rules,
			GeneratedText:      ready.candidate,
			ConfigFingerprint:  sha256Text(ready.candidate),
			RunningFingerprint: runningFP,
		})
		return ApplyResult{
			Message:    message,
			VersionID:  id,
			AppliedAt:  appliedAt,
			RuleCount:  len(ready.rules),
			Verified:   verified,
			BackupFile: backupFile,
		}
	}

	step(1, "备份")
	backupFile, err := writeBackup(s.cfg.CaddyBackupDir, ready.text)
	if err != nil {
		return tasks.Outcome{}, err
	}
	backupPtr := &backupFile

	step(2, "写入文件")
	if err := atomicWrite(t.configFile, ready.candidate); err != nil {
		return tasks.Outcome{}, err
	}

	if !probeAdminReachable(ctx, t.adminURL) {
		step(5, "完成")
		msg := fmt.Sprintf("已校验并写入 %d 条规则到 Caddyfile（Caddy 当前未运行或管理接口不可达，启动后生效）", len(ready.rules))
		res := record(ApplyStatusSuccess, msg, false, nil, backupPtr)
		return tasks.Outcome{Status: tasks.StatusDone, Result: res, Message: &msg}, nil
	}

	step(3, "加载配置")
	reloaded := runCaddyCmd(ctx, t.binaryPath, []string{"reload", "--config", t.configFile, "--adapter", "caddyfile"}, reloadTimeout)
	if !reloaded.ok {
		if reloaded.timedOut {
			msg := "加载配置超时或中断，无法确认是否已生效；文件未被还原，请核实运行配置后再决定是否恢复"
			_ = record(ApplyStatusUnknown, msg, false, nil, backupPtr)
			step(5, "完成")
			return tasks.Outcome{}, &tasks.HostError{Status: tasks.StatusUnknown, HTTPStatus: 409, Message: msg}
		}
		if b, rerr := os.ReadFile(backupFile); rerr == nil {
			_ = atomicWrite(t.configFile, string(b))
		}
		msg := "配置未生效，文件已还原；运行中的配置仍是旧版本：" + reloaded.firstLine
		_ = record(ApplyStatusFailed, msg, false, nil, backupPtr)
		step(5, "完成")
		return tasks.Outcome{}, httpx.Internal(msg)
	}

	step(4, "核实")
	cfgObj, err := fetchRunningConfig(ctx, t.adminURL)
	step(5, "完成")
	if err != nil {
		msg := "配置已写入并已加载，但无法确认运行配置是否已生效；请核实后再决定是否恢复上一版本"
		res := record(ApplyStatusUnknown, msg, false, nil, backupPtr)
		return tasks.Outcome{Status: tasks.StatusUnknown, Result: res, Message: &msg, Error: &msg}, nil
	}

	vals := &runningValues{
		dial: make(map[string]struct{}),
		host: make(map[string]struct{}),
		path: make(map[string]struct{}),
	}
	collectRunningValues(cfgObj, vals)
	if missing := missingTargets(ready.rules, vals); len(missing) > 0 {
		msg := fmt.Sprintf("文件已写入并已加载，但运行配置里未核实到全部规则（%s），请检查或恢复上一版本", strings.Join(missing, "、"))
		res := record(ApplyStatusFailed, msg, false, nil, backupPtr)
		return tasks.Outcome{Status: tasks.StatusDone, Result: res, Message: &msg}, nil
	}

	msg := fmt.Sprintf("已保存并应用 %d 条规则，且在运行配置里核实生效", len(ready.rules))
	fp := runningFingerprintOf(vals)
	res := record(ApplyStatusSuccess, msg, true, &fp, backupPtr)
	return tasks.Outcome{Status: tasks.StatusDone, Result: res, Message: &msg}, nil
}

func (s *Service) ControlService(ctx context.Context, action string) (string, error) {
	t := s.resolveTargets()
	label := t.launchdLabel
	if runtime.GOOS == "linux" {
		if _, err := cli.Run(ctx, 15*time.Second, "systemctl", "--user", action, label); err != nil {
			return "", err
		}
		switch action {
		case "start":
			return fmt.Sprintf("已启动 Caddy 服务（%s）", label), nil
		case "stop":
			return fmt.Sprintf("已停止 Caddy 服务（%s）", label), nil
		default:
			return fmt.Sprintf("已重启 Caddy 服务（%s）", label), nil
		}
	}

	home, _ := os.UserHomeDir()
	plistPath := filepath.Join(home, "Library", "LaunchAgents", label+".plist")
	if !fileExists(plistPath) {
		return "", httpx.NotFound("找不到服务 plist 文件：" + plistPath)
	}
	target := cli.LaunchdTarget("user")
	serviceTarget := target + "/" + label
	rt := cli.ReadLaunchdRuntime(ctx, "user", label)

	switch action {
	case "start":
		if !rt.Loaded {
			if _, err := cli.RunLaunchctl(ctx, "bootstrap", target, plistPath); err != nil {
				return "", err
			}
		}
		if _, err := cli.RunLaunchctl(ctx, "enable", serviceTarget); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "kickstart", serviceTarget); err != nil {
			return "", err
		}
		return fmt.Sprintf("已启动 Caddy 服务（%s）", label), nil

	case "stop":
		if !rt.Loaded {
			return fmt.Sprintf("Caddy 服务当前未运行（%s）", label), nil
		}
		if _, err := cli.RunLaunchctl(ctx, "bootout", target, plistPath); err != nil {
			return "", err
		}
		return fmt.Sprintf("已停止 Caddy 服务（%s）", label), nil

	case "restart":
		if !rt.Loaded {
			if _, err := cli.RunLaunchctl(ctx, "bootstrap", target, plistPath); err != nil {
				return "", err
			}
			if _, err := cli.RunLaunchctl(ctx, "enable", serviceTarget); err != nil {
				return "", err
			}
			if _, err := cli.RunLaunchctl(ctx, "kickstart", serviceTarget); err != nil {
				return "", err
			}
		} else {
			if _, err := cli.RunLaunchctl(ctx, "kickstart", "-k", serviceTarget); err != nil {
				return "", err
			}
		}
		return fmt.Sprintf("已重启 Caddy 服务（%s）", label), nil

	default:
		return "", httpx.BadRequest("不支持的 Caddy 服务动作")
	}
}

func (s *Service) executeServiceAction(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	var body ServiceActionBody
	if v, ok := rawPayload.(ServiceActionBody); ok {
		body = v
	} else {
		b, err := json.Marshal(rawPayload)
		if err != nil || json.Unmarshal(b, &body) != nil {
			return tasks.Outcome{}, httpx.BadRequest("Caddy 服务操作载荷非法")
		}
	}
	stage := "正在重启 Caddy 服务"
	if body.Action == "start" {
		stage = "正在启动 Caddy 服务"
	} else if body.Action == "stop" {
		stage = "正在停止 Caddy 服务"
	}
	var zero, one int64 = 0, 1
	report(tasks.Progress{Stage: stage, Current: &zero, Total: &one})
	msg, err := s.ControlService(ctx, body.Action)
	if err != nil {
		return tasks.Outcome{}, err
	}
	report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
	return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil
}

func validateTaskRequestID(r *http.Request) (string, error) {
	id := strings.TrimSpace(r.Header.Get(TaskRequestIDHeader))
	if !reTaskRequestID.MatchString(id) {
		return "", httpx.BadRequest("请求标识不合法：需要 16-64 位字母、数字、下划线或连字符")
	}
	return id, nil
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/caddy/status", func(w http.ResponseWriter, r *http.Request) {
		st, err := s.ReadStatus(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("GET /api/caddy/rules", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.ReadRules(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/caddy/validate", func(w http.ResponseWriter, r *http.Request) {
		var body ValidateInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.ValidateDraft(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/caddy/apply", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ApplyInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if strings.TrimSpace(body.ExpectedFingerprint) == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 expectedFingerprint"))
			return
		}
		if _, err := s.assertApplyReady(r.Context(), body, s.resolveTargets()); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:       TaskKindApply,
			Target:     "caddy:config",
			LockTarget: "caddy:config",
			Payload:    body,
			RequestID:  reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("POST /api/caddy/service", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ServiceActionBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Action != "start" && body.Action != "stop" && body.Action != "restart" {
			httpx.WriteError(w, httpx.BadRequest("不支持的 Caddy 服务动作"))
			return
		}
		target := "service:user/" + s.resolveTargets().launchdLabel
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:       TaskKindServiceAction,
			Target:     target,
			LockTarget: target,
			Payload:    body,
			RequestID:  reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})
}
