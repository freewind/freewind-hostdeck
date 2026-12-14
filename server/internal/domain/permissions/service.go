package permissions

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	_ "github.com/mattn/go-sqlite3"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
)

type Service struct {
	helper       *helperManager
	iconCacheDir string
}

func NewService(cfg *config.Config) *Service {
	return &Service{
		helper:       newHelperManager(cfg.ProjectRoot, cfg.DataDir),
		iconCacheDir: filepath.Join(cfg.DataDir, "permission-icons"),
	}
}

func (s *Service) Close() error { return nil }

func assertMacOS() error {
	if runtime.GOOS != "darwin" {
		return httpx.BadRequest("权限矩阵仅支持 macOS 主机")
	}
	return nil
}

func getAppScanRoots() []string {
	home, _ := os.UserHomeDir()
	return []string{
		"/Applications",
		"/Applications/Utilities",
		filepath.Join(home, "Applications"),
	}
}

func readPlistJSON(ctx context.Context, plistPath string) map[string]any {
	res, err := cli.Run(ctx, 3*time.Second, "/usr/bin/plutil", "-convert", "json", "-o", "-", plistPath)
	if err != nil {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal([]byte(res.Stdout), &m); err != nil {
		return nil
	}
	return m
}

func collectInstalledApps(ctx context.Context) []collectedAppInput {
	type cand struct {
		appPath   string
		entryName string
	}
	var candidates []cand
	seenPaths := make(map[string]struct{})

	for _, root := range getAppScanRoots() {
		entries, err := os.ReadDir(root)
		if err != nil {
			continue
		}
		for _, e := range entries {
			name := e.Name()
			if !strings.HasSuffix(name, ".app") {
				continue
			}
			appPath := filepath.Join(root, name)
			if _, ok := seenPaths[appPath]; ok {
				continue
			}
			seenPaths[appPath] = struct{}{}
			candidates = append(candidates, cand{appPath: appPath, entryName: name})
		}
	}

	parsed := make([]collectedAppInput, len(candidates))
	sem := make(chan struct{}, 8)
	var wg sync.WaitGroup
	for i, c := range candidates {
		wg.Add(1)
		go func(idx int, item cand) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			plistPath := filepath.Join(item.appPath, "Contents", "Info.plist")
			var info map[string]any
			if _, err := os.Stat(plistPath); err == nil {
				info = readPlistJSON(ctx, plistPath)
			}
			var bundleID *string
			if b, ok := info["CFBundleIdentifier"].(string); ok && b != "" {
				bundleID = &b
			}
			name := strings.TrimSuffix(item.entryName, ".app")
			if dn, ok := info["CFBundleDisplayName"].(string); ok && dn != "" {
				name = dn
			} else if bn, ok := info["CFBundleName"].(string); ok && bn != "" {
				name = bn
			}

			var declared []string
			if info != nil {
				for _, perm := range PermDefinitions {
					if len(perm.PlistKeys) == 0 {
						continue
					}
					for _, key := range perm.PlistKeys {
						if _, exists := info[key]; exists {
							declared = append(declared, perm.ID)
							break
						}
					}
				}
			}
			parsed[idx] = collectedAppInput{
				path:     item.appPath,
				name:     name,
				bundleID: bundleID,
				declared: declared,
			}
		}(i, c)
	}
	wg.Wait()

	seenBundles := make(map[string]struct{})
	var deduped []collectedAppInput
	for _, item := range parsed {
		if item.bundleID != nil {
			if _, ok := seenBundles[*item.bundleID]; ok {
				continue
			}
			seenBundles[*item.bundleID] = struct{}{}
		}
		deduped = append(deduped, item)
	}
	return deduped
}

type rawTccRow struct {
	service     string
	client      string
	authValue   int
	clientType  int
	csreqBase64 string
}

func queryTccSqlite(dbPath string) ([]rawTccRow, bool) {
	if _, err := os.Stat(dbPath); err != nil {
		if os.IsNotExist(err) {
			return []rawTccRow{}, true
		}
		return nil, false
	}
	f, err := os.Open(dbPath)
	if err != nil {
		return nil, false
	}
	_ = f.Close()

	encoded := (&url.URL{Path: dbPath}).EscapedPath()
	dsns := []string{
		fmt.Sprintf("file:%s?mode=ro&_busy_timeout=2000", encoded),
		fmt.Sprintf("file:%s?immutable=1", encoded),
	}
	for _, dsn := range dsns {
		conn, err := sql.Open("sqlite3", dsn)
		if err != nil {
			continue
		}
		rows, err := conn.Query("SELECT service, client, auth_value, client_type, csreq FROM access")
		if err != nil {
			_ = conn.Close()
			continue
		}
		var out []rawTccRow
		for rows.Next() {
			var svc, client sql.NullString
			var authVal, clientType sql.NullInt64
			var csreq []byte
			if err := rows.Scan(&svc, &client, &authVal, &clientType, &csreq); err != nil {
				continue
			}
			if !svc.Valid || !client.Valid {
				continue
			}
			b64 := ""
			if len(csreq) > 0 {
				b64 = base64.StdEncoding.EncodeToString(csreq)
			}
			out = append(out, rawTccRow{
				service:     svc.String,
				client:      client.String,
				authValue:   int(authVal.Int64),
				clientType:  int(clientType.Int64),
				csreqBase64: b64,
			})
		}
		_ = rows.Close()
		_ = conn.Close()
		return out, true
	}
	return nil, false
}

func (s *Service) loadTccData(ctx context.Context, apps []collectedAppInput) ([]tccAccessRowInput, bool) {
	home, _ := os.UserHomeDir()
	tccPaths := []string{
		filepath.Join(home, "Library", "Application Support", "com.apple.TCC", "TCC.db"),
		"/Library/Application Support/com.apple.TCC/TCC.db",
	}
	readable := false
	var rawRows []rawTccRow
	for _, dbPath := range tccPaths {
		rows, ok := queryTccSqlite(dbPath)
		if !ok {
			continue
		}
		readable = true
		rawRows = append(rawRows, rows...)
	}

	appPathByBundle := make(map[string]string, len(apps))
	for _, app := range apps {
		if app.bundleID != nil {
			appPathByBundle[*app.bundleID] = app.path
		}
	}

	var csreqChecks []csreqVerifyInput
	for _, row := range rawRows {
		if row.csreqBase64 == "" {
			continue
		}
		targetPath := appPathByBundle[row.client]
		if strings.Contains(row.client, "/") {
			targetPath = row.client
		}
		if targetPath == "" {
			continue
		}
		if _, err := os.Stat(targetPath); err != nil {
			continue
		}
		csreqChecks = append(csreqChecks, csreqVerifyInput{
			Key:         row.service + "|" + row.client,
			Path:        targetPath,
			CsreqBase64: row.csreqBase64,
		})
	}

	outdatedKeys := s.helper.verifyCsreqOutdatedKeys(ctx, csreqChecks)
	out := make([]tccAccessRowInput, len(rawRows))
	for i, row := range rawRows {
		_, isOutdated := outdatedKeys[row.service+"|"+row.client]
		out[i] = tccAccessRowInput{
			service:    row.service,
			client:     row.client,
			authValue:  row.authValue,
			clientType: row.clientType,
			outdated:   isOutdated,
		}
	}
	return out, readable
}

func probeRunningCommands(ctx context.Context) map[string][]string {
	result := make(map[string][]string)
	var (
		commRes cli.RunResult
		cmdRes  cli.RunResult
		err1    error
		err2    error
		wg      sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		commRes, err1 = cli.Run(ctx, 4*time.Second, "/bin/ps", "-Ao", "pid=,comm=")
	}()
	go func() {
		defer wg.Done()
		cmdRes, err2 = cli.Run(ctx, 4*time.Second, "/bin/ps", "-Ao", "pid=,command=")
	}()
	wg.Wait()
	if err1 != nil || err2 != nil {
		return result
	}

	commByPID := make(map[string]string)
	for _, line := range strings.Split(commRes.Stdout, "\n") {
		trimmed := strings.TrimLeft(line, " \t")
		idx := strings.IndexByte(trimmed, ' ')
		if idx < 0 {
			continue
		}
		pid := trimmed[:idx]
		comm := strings.TrimSpace(trimmed[idx+1:])
		if pid != "" && comm != "" {
			commByPID[pid] = comm
		}
	}

	for _, line := range strings.Split(cmdRes.Stdout, "\n") {
		trimmed := strings.TrimLeft(line, " \t")
		idx := strings.IndexByte(trimmed, ' ')
		if idx < 0 {
			continue
		}
		pid := trimmed[:idx]
		command := strings.TrimSpace(trimmed[idx+1:])
		if pid == "" || command == "" {
			continue
		}
		exePath := commByPID[pid]
		if exePath == "" {
			continue
		}
		result[exePath] = append(result[exePath], command)
		if marker := strings.Index(exePath, ".app/"); marker >= 0 {
			appPath := exePath[:marker+4]
			result[appPath] = append(result[appPath], command)
		}
	}
	return result
}

func (s *Service) GetMatrix(ctx context.Context) (PermissionMatrixResponse, error) {
	if err := assertMacOS(); err != nil {
		return PermissionMatrixResponse{}, err
	}
	var (
		apps     []collectedAppInput
		commands map[string][]string
		wg       sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		apps = collectInstalledApps(ctx)
	}()
	go func() {
		defer wg.Done()
		commands = probeRunningCommands(ctx)
	}()
	wg.Wait()

	tccRows, readable := s.loadTccData(ctx, apps)
	rows, recordCount, outdatedCount := buildPermissionMatrixRows(apps, tccRows, commands)
	access := "denied"
	if readable {
		access = "granted"
	}
	return PermissionMatrixResponse{
		TccAccess:       access,
		TccRecordCount:  recordCount,
		OutdatedCount:   outdatedCount,
		HelperAvailable: s.helper.isAvailable(),
		ScannedAt:       time.Now().UnixMilli(),
		Rows:            rows,
	}, nil
}

func copyToClipboard(text string) bool {
	if text == "" {
		return false
	}
	cmd := exec.Command("/usr/bin/pbcopy")
	cmd.Stdin = strings.NewReader(text)
	return cmd.Run() == nil
}

func runTccutil(ctx context.Context, args ...string) bool {
	_, err := cli.Run(ctx, 10*time.Second, "/usr/bin/tccutil", args...)
	return err == nil
}

func (s *Service) OpenPanel(ctx context.Context, perm, targetPath, displayPath, name string, launchHelper bool) (OpenPermissionPanelResponse, error) {
	if err := assertMacOS(); err != nil {
		return OpenPermissionPanelResponse{}, err
	}
	def, ok := getPermDefinition(perm)
	if !ok {
		return OpenPermissionPanelResponse{}, httpx.BadRequest("未知权限项：" + perm)
	}
	prefsURL := buildSystemPreferencesURL(def)

	clipText := strings.TrimSpace(displayPath)
	if clipText == "" {
		clipText = strings.TrimSpace(targetPath)
	}
	clipboardCopied := false
	if clipText != "" {
		clipboardCopied = copyToClipboard(clipText)
	}

	if _, err := cli.Run(ctx, 5*time.Second, "/usr/bin/open", prefsURL); err != nil {
		return OpenPermissionPanelResponse{}, httpx.Internal(fmt.Sprintf("无法打开系统设置「%s」面板：%s", def.FullTitle, err.Error()))
	}

	helperMode := "panel-only"
	tp := strings.TrimSpace(targetPath)
	if launchHelper && tp != "" {
		if _, err := os.Stat(tp); err == nil {
			displayName := strings.TrimSpace(name)
			if displayName == "" {
				base := filepath.Base(tp)
				if strings.HasSuffix(strings.ToLower(base), ".app") {
					base = base[:len(base)-4]
				}
				if base != "" {
					displayName = base
				} else {
					displayName = tp
				}
			}
			if s.helper.launchDragHelper(ctx, tp, displayName, def.FullTitle) {
				helperMode = "floating-panel"
			} else if _, err := cli.Run(ctx, 5*time.Second, "/usr/bin/open", "-R", tp); err == nil {
				helperMode = "finder-reveal"
			}
		}
	}

	msg := fmt.Sprintf("已打开系统设置「%s」面板", def.FullTitle)
	switch helperMode {
	case "floating-panel":
		msg = fmt.Sprintf("已打开系统设置「%s」，并在旁弹出可拖拽小面板", def.FullTitle)
	case "finder-reveal":
		msg = fmt.Sprintf("已打开系统设置「%s」，并在 Finder 中定位应用（可拖入列表）", def.FullTitle)
	}

	return OpenPermissionPanelResponse{
		Opened:          true,
		HelperMode:      helperMode,
		ClipboardCopied: clipboardCopied,
		Anchor:          def.Anchor,
		Message:         msg,
	}, nil
}

func (s *Service) RevealTarget(ctx context.Context, targetPath string) (string, error) {
	if err := assertMacOS(); err != nil {
		return "", err
	}
	resolved, err := filepath.Abs(targetPath)
	if err != nil {
		resolved = targetPath
	}
	if _, err := os.Stat(resolved); err != nil {
		return "", httpx.NotFound("目标路径不存在：" + resolved)
	}
	if _, err := cli.Run(ctx, 5*time.Second, "/usr/bin/open", "-R", resolved); err != nil {
		return "", err
	}
	return "已在 Finder 中显示", nil
}

func (s *Service) ResetSingle(ctx context.Context, perm, bundleID string) (string, error) {
	if err := assertMacOS(); err != nil {
		return "", err
	}
	if !isValidBundleID(bundleID) {
		return "", httpx.BadRequest("非法的 Bundle ID 格式")
	}
	def, ok := getPermDefinition(perm)
	if !ok {
		return "", httpx.BadRequest("未知权限项：" + perm)
	}
	if !def.CanSelfRequest {
		return "", httpx.BadRequest(fmt.Sprintf("「%s」清除后无法由应用自行重新申请，请到系统设置手动管理", def.FullTitle))
	}
	if !runTccutil(ctx, "reset", def.TccutilName, bundleID) {
		return "", httpx.Internal("tccutil 清除失败，可能需要管理员权限或先退出该应用")
	}
	return fmt.Sprintf("已清除 %s 记录，刷新前以黄色标出", def.FullTitle), nil
}

func (s *Service) ResetAll(ctx context.Context, bundleID string) (string, error) {
	if err := assertMacOS(); err != nil {
		return "", err
	}
	if !isValidBundleID(bundleID) {
		return "", httpx.BadRequest("非法的 Bundle ID 格式")
	}
	if !runTccutil(ctx, "reset", "All", bundleID) {
		return "", httpx.Internal("tccutil reset All 失败，可能需要管理员权限或先退出该应用")
	}
	return "已重置该应用全部 TCC 记录，刷新后核实最新状态", nil
}

func (s *Service) ClearOutdated(ctx context.Context, targets []ClearOutdatedTarget) (ClearOutdatedPermissionsResponse, error) {
	if err := assertMacOS(); err != nil {
		return ClearOutdatedPermissionsResponse{}, err
	}
	cleared := []ClearOutdatedTarget{}
	failed := []ClearOutdatedFailed{}

	for _, t := range targets {
		def, ok := getPermDefinition(t.Perm)
		if !ok {
			failed = append(failed, ClearOutdatedFailed{Perm: t.Perm, BundleID: t.BundleID, Reason: "未知权限项"})
			continue
		}
		if !def.CanSelfRequest {
			failed = append(failed, ClearOutdatedFailed{Perm: t.Perm, BundleID: t.BundleID, Reason: "需手动在系统设置添加，已跳过"})
			continue
		}
		if !isValidBundleID(t.BundleID) {
			failed = append(failed, ClearOutdatedFailed{Perm: t.Perm, BundleID: t.BundleID, Reason: "非法的 Bundle ID"})
			continue
		}
		if runTccutil(ctx, "reset", def.TccutilName, t.BundleID) {
			cleared = append(cleared, t)
		} else {
			failed = append(failed, ClearOutdatedFailed{Perm: t.Perm, BundleID: t.BundleID, Reason: "tccutil 执行失败"})
		}
	}

	msg := "没有可清除的失效记录"
	if len(cleared) > 0 {
		msg = fmt.Sprintf("已清除 %d 条失效记录，刷新前以黄色标出", len(cleared))
	}
	return ClearOutdatedPermissionsResponse{
		Cleared: cleared,
		Failed:  failed,
		Message: msg,
	}, nil
}

func findIcnsPath(ctx context.Context, appPath string) string {
	contentsDir := filepath.Join(appPath, "Contents")
	resourcesDir := filepath.Join(contentsDir, "Resources")
	if _, err := os.Stat(resourcesDir); err != nil {
		return ""
	}
	plistPath := filepath.Join(contentsDir, "Info.plist")
	if _, err := os.Stat(plistPath); err == nil {
		if info := readPlistJSON(ctx, plistPath); info != nil {
			if rawIcon, ok := info["CFBundleIconFile"].(string); ok && rawIcon != "" {
				name := rawIcon
				if !strings.HasSuffix(name, ".icns") {
					name += ".icns"
				}
				candidate := filepath.Join(resourcesDir, name)
				if _, err := os.Stat(candidate); err == nil {
					return candidate
				}
			}
		}
	}
	entries, err := os.ReadDir(resourcesDir)
	if err != nil {
		return ""
	}
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".icns") {
			return filepath.Join(resourcesDir, e.Name())
		}
	}
	return ""
}

func (s *Service) ResolveAppIconPngPath(ctx context.Context, rawAppPath string) string {
	if runtime.GOOS != "darwin" {
		return ""
	}
	resolved, err := filepath.Abs(rawAppPath)
	if err != nil || !strings.HasSuffix(resolved, ".app") {
		return ""
	}
	if _, err := os.Stat(resolved); err != nil {
		return ""
	}
	realAppPath, err := filepath.EvalSymlinks(resolved)
	if err != nil {
		return ""
	}
	allowed := false
	for _, root := range getAppScanRoots() {
		realRoot, err := filepath.EvalSymlinks(root)
		if err != nil {
			realRoot, _ = filepath.Abs(root)
		}
		if realAppPath == realRoot || strings.HasPrefix(realAppPath, realRoot+string(os.PathSeparator)) {
			allowed = true
			break
		}
	}
	if !allowed {
		return ""
	}

	icnsPath := findIcnsPath(ctx, realAppPath)
	if icnsPath == "" {
		return ""
	}
	if err := os.MkdirAll(s.iconCacheDir, 0o755); err != nil {
		return ""
	}
	key := base64.RawURLEncoding.EncodeToString([]byte(realAppPath))
	outPng := filepath.Join(s.iconCacheDir, key+".png")

	if outInfo, err1 := os.Stat(outPng); err1 == nil {
		if icnsInfo, err2 := os.Stat(icnsPath); err2 == nil && !outInfo.ModTime().Before(icnsInfo.ModTime()) {
			return outPng
		}
	}
	if _, err := cli.Run(ctx, 5*time.Second, "/usr/bin/sips", "-s", "format", "png", "-z", "64", "64", icnsPath, "--out", outPng); err != nil {
		return ""
	}
	if _, err := os.Stat(outPng); err == nil {
		return outPng
	}
	return ""
}
