package systemservices

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const logTailMaxBytes = 256 * 1024

type serviceDirectory struct {
	domain       string
	directory    string
	requiresRoot bool
}

type Service struct {
	dirs []serviceDirectory
}

func NewService(runner *tasks.Runner) *Service {
	home, _ := os.UserHomeDir()
	svc := &Service{
		dirs: []serviceDirectory{
			{domain: "user", directory: filepath.Join(home, "Library/LaunchAgents"), requiresRoot: false},
			{domain: "global", directory: "/Library/LaunchAgents", requiresRoot: true},
			{domain: "system", directory: "/Library/LaunchDaemons", requiresRoot: true},
		},
	}
	if runner != nil {
		svc.RegisterTasks(runner)
	}
	return svc
}

func (s *Service) Close() error { return nil }

func (s *Service) RegisterTasks(runner *tasks.Runner) {
	runner.Register(TaskKindServiceAction, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		m, ok := payload.(map[string]any)
		if !ok {
			return tasks.Outcome{}, httpx.BadRequest("系统服务动作载荷非法")
		}
		action, _ := m["action"].(string)
		label, _ := m["label"].(string)
		domain, _ := m["domain"].(string)
		fileName, _ := m["fileName"].(string)
		if action == "" || !reLabel.MatchString(label) || !isValidDomain(domain) {
			return tasks.Outcome{}, httpx.BadRequest("系统服务动作载荷非法")
		}
		if fileName != "" && !isValidPlistFileName(fileName) {
			return tasks.Outcome{}, httpx.BadRequest("plist 文件名非法：" + fileName)
		}

		displayTarget := label
		if fileName != "" {
			displayTarget = fileName
		}
		if report != nil {
			z, one := int64(0), int64(1)
			report(tasks.Progress{Stage: displayTarget + "：" + action, Current: &z, Total: &one, Message: displayTarget})
		}

		msg, err := s.RunAction(ctx, action, ServiceTarget{Label: label, Domain: domain, FileName: fileName})
		if err != nil {
			return tasks.Outcome{}, err
		}
		if report != nil {
			one := int64(1)
			report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		}
		return tasks.Outcome{
			Status:  tasks.StatusDone,
			Result:  httpx.ActionResponse{Message: msg},
			Message: &msg,
		}, nil
	})
}

func (s *Service) directoryOf(domain string) (serviceDirectory, error) {
	for _, d := range s.dirs {
		if d.domain == domain {
			return d, nil
		}
	}
	return serviceDirectory{}, httpx.BadRequest("未知的服务域：" + domain)
}

func listPlistFiles(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var names []string
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".plist") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	return names
}

var (
	rePsEtimeLine = regexp.MustCompile(`^\s*(\d+)\s+(\S+)\s*$`)
	reSSPID       = regexp.MustCompile(`pid=(\d+)`)
)

func parsePsEtimeSeconds(raw string) (int64, bool) {
	text := strings.TrimSpace(raw)
	if text == "" {
		return 0, false
	}
	var days int64
	clock := text
	if parts := strings.Split(text, "-"); len(parts) == 2 {
		d, err := strconv.ParseInt(parts[0], 10, 64)
		if err != nil || d < 0 {
			return 0, false
		}
		days = d
		clock = parts[1]
	} else if len(parts) > 2 {
		return 0, false
	}
	segs := strings.Split(clock, ":")
	if len(segs) != 2 && len(segs) != 3 {
		return 0, false
	}
	nums := make([]int64, len(segs))
	for i, seg := range segs {
		n, err := strconv.ParseInt(seg, 10, 64)
		if err != nil || n < 0 {
			return 0, false
		}
		nums[i] = n
	}
	var h, m, sec int64
	if len(nums) == 3 {
		h, m, sec = nums[0], nums[1], nums[2]
	} else {
		m, sec = nums[0], nums[1]
	}
	return ((days*24+h)*60+m)*60 + sec, true
}

func collectProcessStartTimes(ctx context.Context) map[int]int64 {
	result := make(map[int]int64)
	psBin := "/usr/bin/ps"
	if _, err := os.Stat("/bin/ps"); err == nil {
		psBin = "/bin/ps"
	}
	res, err := cli.Run(ctx, 10*time.Second, psBin, "-Ao", "pid=,etime=")
	if err != nil {
		return result
	}
	nowMs := time.Now().UnixMilli()
	for _, line := range strings.Split(res.Stdout, "\n") {
		m := rePsEtimeLine.FindStringSubmatch(line)
		if len(m) != 3 {
			continue
		}
		pid, err := strconv.Atoi(m[1])
		if err != nil || pid <= 0 {
			continue
		}
		if elapsed, ok := parsePsEtimeSeconds(m[2]); ok {
			result[pid] = nowMs - elapsed*1000
		}
	}
	return result
}

func parseListeningPortsByPID(output string) map[int][]int {
	sets := make(map[int]map[int]struct{})
	currentPID := 0
	for _, line := range strings.Split(output, "\n") {
		if strings.HasPrefix(line, "p") {
			if p, err := strconv.Atoi(strings.TrimSpace(line[1:])); err == nil && p > 0 {
				currentPID = p
			} else {
				currentPID = 0
			}
			continue
		}
		if strings.HasPrefix(line, "n") && currentPID > 0 {
			addr := strings.TrimSpace(line[1:])
			idx := strings.LastIndexByte(addr, ':')
			if idx < 0 {
				continue
			}
			port, err := strconv.Atoi(addr[idx+1:])
			if err != nil || port <= 0 || port > 65535 {
				continue
			}
			s := sets[currentPID]
			if s == nil {
				s = make(map[int]struct{})
				sets[currentPID] = s
			}
			s[port] = struct{}{}
		}
	}
	out := make(map[int][]int, len(sets))
	for pid, s := range sets {
		ports := make([]int, 0, len(s))
		for p := range s {
			ports = append(ports, p)
		}
		sort.Ints(ports)
		out[pid] = ports
	}
	return out
}

func collectListeningPorts(ctx context.Context) map[int][]int {
	if runtime.GOOS == "linux" {
		ssBin := "ss"
		if _, err := os.Stat("/usr/bin/ss"); err == nil {
			ssBin = "/usr/bin/ss"
		} else if _, err := os.Stat("/bin/ss"); err == nil {
			ssBin = "/bin/ss"
		}
		res, err := cli.Run(ctx, 10*time.Second, ssBin, "-H", "-tlnp")
		if err != nil {
			return map[int][]int{}
		}
		sets := make(map[int]map[int]struct{})
		for _, line := range strings.Split(res.Stdout, "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			tokens := strings.Fields(trimmed)
			if len(tokens) < 4 {
				continue
			}
			localAddr := tokens[3]
			idx := strings.LastIndexByte(localAddr, ':')
			if idx < 0 {
				continue
			}
			port, err := strconv.Atoi(localAddr[idx+1:])
			if err != nil || port <= 0 || port > 65535 {
				continue
			}
			for _, m := range reSSPID.FindAllStringSubmatch(trimmed, -1) {
				pid, err := strconv.Atoi(m[1])
				if err != nil || pid <= 0 {
					continue
				}
				s := sets[pid]
				if s == nil {
					s = make(map[int]struct{})
					sets[pid] = s
				}
				s[port] = struct{}{}
			}
		}
		out := make(map[int][]int, len(sets))
		for pid, s := range sets {
			ports := make([]int, 0, len(s))
			for p := range s {
				ports = append(ports, p)
			}
			sort.Ints(ports)
			out[pid] = ports
		}
		return out
	}

	res, err := cli.Run(ctx, 10*time.Second, "/usr/sbin/lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn")
	if err != nil {
		return map[int][]int{}
	}
	return parseListeningPortsByPID(res.Stdout)
}

func stateOf(loaded, running, disabled bool, lastExitCode *int) string {
	if disabled {
		return "disabled"
	}
	if running {
		return "running"
	}
	if loaded && lastExitCode != nil && *lastExitCode != 0 {
		return "failed"
	}
	return "stopped"
}

func normalizeRealPath(p string) string {
	abs, err := filepath.Abs(p)
	if err != nil {
		abs = p
	}
	if real, err := filepath.EvalSymlinks(abs); err == nil {
		return real
	}
	return abs
}

func isSamePlistPath(loadedPath *string, filePath string) bool {
	if loadedPath == nil {
		return true
	}
	trimmed := strings.TrimSpace(*loadedPath)
	if !filepath.IsAbs(trimmed) {
		return false
	}
	return normalizeRealPath(trimmed) == normalizeRealPath(filePath)
}

func runtimeForPlist(rt cli.ServiceRuntime, filePath string) cli.ServiceRuntime {
	if !rt.Loaded {
		return rt
	}
	if isSamePlistPath(rt.PlistPath, filePath) {
		return rt
	}
	return cli.ServiceRuntime{PlistPath: rt.PlistPath}
}

func (s *Service) List(ctx context.Context) (ServicesResponse, error) {
	var (
		startTimes map[int]int64
		portsByPID map[int][]int
		wg         sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		startTimes = collectProcessStartTimes(ctx)
	}()
	go func() {
		defer wg.Done()
		portsByPID = collectListeningPorts(ctx)
	}()
	wg.Wait()

	if runtime.GOOS == "linux" {
		return listSystemdServices(ctx, startTimes, portsByPID), nil
	}

	services := []SystemService{}
	skipped := []SkippedPlist{}
	runtimeCache := make(map[string]cli.ServiceRuntime)
	getRuntime := func(domain, label string) cli.ServiceRuntime {
		key := domain + ":" + label
		if cached, ok := runtimeCache[key]; ok {
			return cached
		}
		rt := cli.ReadLaunchdRuntime(ctx, domain, label)
		runtimeCache[key] = rt
		return rt
	}

	for _, entry := range s.dirs {
		files := listPlistFiles(entry.directory)
		if len(files) == 0 {
			continue
		}
		disabledMap := cli.ReadLaunchdDisabledMap(ctx, entry.domain)
		for _, name := range files {
			filePath := filepath.Join(entry.directory, name)
			plistText, err1 := readPlistText(filePath)
			if err1 != nil {
				_, body := httpx.MapSystemError(err1)
				skipped = append(skipped, SkippedPlist{Path: filePath, Reason: body.Message})
				continue
			}
			plistJSON, err2 := readPlistJSON(ctx, filePath)
			if err2 != nil {
				_, body := httpx.MapSystemError(err2)
				skipped = append(skipped, SkippedPlist{Path: filePath, Reason: body.Message})
				continue
			}
			fields := toPlistFields(plistJSON)
			label := strings.TrimSuffix(name, ".plist")
			if fields.Label != nil && *fields.Label != "" {
				label = *fields.Label
			}
			rt := runtimeForPlist(getRuntime(entry.domain, label), filePath)
			disabled := disabledMap[label]

			var startedAt *int64
			listeningPorts := []int{}
			if rt.PID != nil {
				if st, ok := startTimes[*rt.PID]; ok {
					v := st
					startedAt = &v
				}
				if lp, ok := portsByPID[*rt.PID]; ok {
					listeningPorts = lp
				}
			}

			services = append(services, SystemService{
				Label:            label,
				Domain:           entry.domain,
				FilePath:         filePath,
				Exists:           true,
				Loaded:           rt.Loaded,
				Disabled:         disabled,
				State:            stateOf(rt.Loaded, rt.Running, disabled, rt.LastExitCode),
				PID:              rt.PID,
				LastExitCode:     rt.LastExitCode,
				StartedAt:        startedAt,
				Program:          fields.Program,
				Args:             fields.Args,
				RunAtLoad:        fields.RunAtLoad,
				KeepAlive:        fields.KeepAlive,
				StartInterval:    fields.StartInterval,
				WorkingDirectory: fields.WorkingDirectory,
				StdoutPath:       fields.StdoutPath,
				StderrPath:       fields.StderrPath,
				Environment:      fields.Environment,
				ProcessType:      fields.ProcessType,
				ThrottleInterval: fields.ThrottleInterval,
				RequiresRoot:     entry.requiresRoot,
				ListeningPorts:   listeningPorts,
				Plist:            plistText,
			})
		}
	}

	sort.Slice(services, func(i, j int) bool {
		return services[i].Label < services[j].Label
	})
	return ServicesResponse{Services: services, Skipped: skipped}, nil
}

func (s *Service) resolveServicePlist(ctx context.Context, target ServiceTarget) (serviceDirectory, string, error) {
	entry, err := s.directoryOf(target.Domain)
	if err != nil {
		return serviceDirectory{}, "", err
	}
	if target.FileName != "" {
		if !isValidPlistFileName(target.FileName) {
			return serviceDirectory{}, "", httpx.BadRequest("plist 文件名非法：" + target.FileName)
		}
		candidate := filepath.Join(entry.directory, target.FileName)
		if filepath.Dir(candidate) != entry.directory {
			return serviceDirectory{}, "", httpx.NotFound("找不到 plist 文件：" + candidate)
		}
		if _, err := os.Stat(candidate); err != nil {
			return serviceDirectory{}, "", httpx.NotFound("找不到 plist 文件：" + candidate)
		}
		plistJSON, err := readPlistJSON(ctx, candidate)
		if err != nil {
			return serviceDirectory{}, "", err
		}
		fields := toPlistFields(plistJSON)
		actualLabel := strings.TrimSuffix(target.FileName, ".plist")
		if fields.Label != nil && *fields.Label != "" {
			actualLabel = *fields.Label
		}
		if actualLabel != target.Label {
			return serviceDirectory{}, "", httpx.Conflict(fmt.Sprintf("文件 %s 中的 Label（%s）与目标 %s 不一致", candidate, actualLabel, target.Label))
		}
		return entry, candidate, nil
	}

	direct := filepath.Join(entry.directory, target.Label+".plist")
	if _, err := os.Stat(direct); err == nil {
		return entry, direct, nil
	}
	for _, name := range listPlistFiles(entry.directory) {
		candidate := filepath.Join(entry.directory, name)
		plistJSON, err := readPlistJSON(ctx, candidate)
		if err != nil {
			continue
		}
		fields := toPlistFields(plistJSON)
		if fields.Label != nil && *fields.Label == target.Label {
			return entry, candidate, nil
		}
	}
	return serviceDirectory{}, "", httpx.NotFound(fmt.Sprintf("在 %s 中找不到服务 %s 的 plist", entry.directory, target.Label))
}

func (s *Service) assertWritableDomain(target ServiceTarget) error {
	entry, err := s.directoryOf(target.Domain)
	if err != nil {
		return err
	}
	if entry.requiresRoot {
		return httpx.Forbidden(fmt.Sprintf("%s 位于 %s，需要 root 权限；这里只提供查看与复制。", target.Label, entry.directory))
	}
	return nil
}

func (s *Service) resolveWritablePlist(ctx context.Context, target ServiceTarget) (serviceDirectory, string, error) {
	if err := s.assertWritableDomain(target); err != nil {
		return serviceDirectory{}, "", err
	}
	return s.resolveServicePlist(ctx, target)
}

func hasSiblingPlistWithSameLabel(ctx context.Context, dir, label, excludeFilePath string) bool {
	for _, name := range listPlistFiles(dir) {
		candidate := filepath.Join(dir, name)
		if candidate == excludeFilePath {
			continue
		}
		plistJSON, err := readPlistJSON(ctx, candidate)
		if err != nil {
			continue
		}
		fields := toPlistFields(plistJSON)
		candidateLabel := strings.TrimSuffix(name, ".plist")
		if fields.Label != nil && *fields.Label != "" {
			candidateLabel = *fields.Label
		}
		if candidateLabel == label {
			return true
		}
	}
	return false
}

func readFileTailLines(filePath string, maxLines int, maxBytes int64) (size int64, modified int64, truncated bool, content string, err error) {
	info, err := os.Stat(filePath)
	if err != nil {
		return 0, 0, false, "", err
	}
	if !info.Mode().IsRegular() {
		return 0, 0, false, "", httpx.BadRequest("日志路径不是普通文件：" + filePath)
	}
	size = info.Size()
	modified = info.ModTime().Unix()
	readSize := size
	if readSize > maxBytes {
		readSize = maxBytes
	}
	start := size - readSize
	buf := make([]byte, readSize)
	if readSize > 0 {
		f, err := os.Open(filePath)
		if err != nil {
			return 0, 0, false, "", err
		}
		defer f.Close()
		if _, err := f.ReadAt(buf, start); err != nil && !errors.Is(err, io.EOF) {
			return 0, 0, false, "", err
		}
	}
	text := string(buf)
	truncated = start > 0
	if start > 0 {
		if nl := strings.IndexByte(text, '\n'); nl >= 0 {
			text = text[nl+1:]
		}
	}
	allLines := strings.Split(text, "\n")
	if len(allLines) > maxLines {
		truncated = true
		text = strings.Join(allLines[len(allLines)-maxLines:], "\n")
	}
	return size, modified, truncated, text, nil
}

func (s *Service) ReadLogs(ctx context.Context, target ServiceTarget, stream string, lines int) (ServiceLogsResponse, error) {
	if runtime.GOOS == "linux" {
		return readSystemdServiceLogs(ctx, target, stream, lines)
	}
	_, filePath, err := s.resolveServicePlist(ctx, target)
	if err != nil {
		return ServiceLogsResponse{}, err
	}
	plistJSON, err := readPlistJSON(ctx, filePath)
	if err != nil {
		return ServiceLogsResponse{}, err
	}
	fields := toPlistFields(plistJSON)
	logPath := fields.StdoutPath
	if stream == "stderr" {
		logPath = fields.StderrPath
	}
	if logPath == nil || *logPath == "" {
		return ServiceLogsResponse{
			Label:  target.Label,
			Domain: target.Domain,
			Stream: stream,
			Path:   nil,
		}, nil
	}
	size, modified, truncated, content, err := readFileTailLines(*logPath, lines, logTailMaxBytes)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ServiceLogsResponse{
				Label:  target.Label,
				Domain: target.Domain,
				Stream: stream,
				Path:   logPath,
			}, nil
		}
		return ServiceLogsResponse{}, err
	}
	return ServiceLogsResponse{
		Label:     target.Label,
		Domain:    target.Domain,
		Stream:    stream,
		Path:      logPath,
		Exists:    true,
		Size:      size,
		Modified:  &modified,
		Truncated: truncated,
		Content:   content,
	}, nil
}

func (s *Service) RunAction(ctx context.Context, action string, target ServiceTarget) (string, error) {
	if runtime.GOOS == "linux" {
		return actOnSystemdService(ctx, action, target)
	}
	domTarget := cli.LaunchdTarget(target.Domain)
	svcTarget := domTarget + "/" + target.Label

	switch action {
	case "start":
		_, filePath, err := s.resolveWritablePlist(ctx, target)
		if err != nil {
			return "", err
		}
		rt := cli.ReadLaunchdRuntime(ctx, target.Domain, target.Label)
		if !rt.Loaded {
			if _, err := cli.RunLaunchctl(ctx, "bootstrap", domTarget, filePath); err != nil {
				return "", err
			}
		}
		if _, err := cli.RunLaunchctl(ctx, "kickstart", svcTarget); err != nil {
			return "", err
		}
		return "已启动 " + target.Label, nil

	case "stop":
		if err := s.assertWritableDomain(target); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "kill", "SIGTERM", svcTarget); err != nil {
			return "", err
		}
		return fmt.Sprintf("已停止 %s（若 KeepAlive 为真，launchd 会再次拉起）", target.Label), nil

	case "restart":
		if err := s.assertWritableDomain(target); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "kickstart", "-k", svcTarget); err != nil {
			return "", err
		}
		return "已重启 " + target.Label, nil

	case "load":
		_, filePath, err := s.resolveWritablePlist(ctx, target)
		if err != nil {
			return "", err
		}
		_, _ = cli.RunLaunchctl(ctx, "bootout", domTarget, filePath)
		if _, err := cli.RunLaunchctl(ctx, "bootstrap", domTarget, filePath); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "enable", svcTarget); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "kickstart", svcTarget); err != nil {
			return "", err
		}
		return "已加载并启动 " + target.Label, nil

	case "unload":
		entry, filePath, err := s.resolveWritablePlist(ctx, target)
		if err != nil {
			return "", err
		}
		baseName := filepath.Base(filePath)
		hasSibling := hasSiblingPlistWithSameLabel(ctx, entry.directory, target.Label, filePath)
		if !hasSibling {
			_, _ = cli.RunLaunchctl(ctx, "bootout", domTarget, filePath)
		}
		msg, err := cli.MoveToTrash(filePath, "")
		if err != nil {
			return "", err
		}
		if hasSibling {
			return fmt.Sprintf("已移除重复 plist（%s）：%s（同 Label 仍有其他配置，未停止运行中的服务）", baseName, msg), nil
		}
		return fmt.Sprintf("已卸载 %s（%s）：%s", target.Label, baseName, msg), nil

	case "trash":
		_, filePath, err := s.resolveWritablePlist(ctx, target)
		if err != nil {
			return "", err
		}
		baseName := filepath.Base(filePath)
		msg, err := cli.MoveToTrash(filePath, "")
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("已移入回收站（%s）：%s", baseName, msg), nil

	case "enable":
		if err := s.assertWritableDomain(target); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "enable", svcTarget); err != nil {
			return "", err
		}
		return "已启用 " + target.Label, nil

	case "disable":
		if err := s.assertWritableDomain(target); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "disable", svcTarget); err != nil {
			return "", err
		}
		return fmt.Sprintf("已禁用 %s，开机不再自动启动", target.Label), nil

	case "reveal":
		_, filePath, err := s.resolveServicePlist(ctx, target)
		if err != nil {
			return "", err
		}
		return cli.RevealInFinder(ctx, filePath)

	default:
		return "", httpx.BadRequest("未知的系统服务动作：" + action)
	}
}
