package docker

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/cli"
)

const (
	timeoutQuick       = 15 * time.Second
	timeoutList        = 30 * time.Second
	timeoutLogs        = 30 * time.Second
	timeoutWrite       = 120 * time.Second
	timeoutPull        = 600 * time.Second
	timeoutColimaStart = 300 * time.Second
	timeoutColimaStop  = 120 * time.Second

	ttlContainers = 3 * time.Second
	ttlImages     = 10 * time.Second
	ttlVolumes    = 10 * time.Second
	ttlNetworks   = 10 * time.Second
	ttlInfo       = 10 * time.Second
	ttlVersion    = 60 * time.Second
	ttlColima     = 5 * time.Second

	writeGraceDuration = 15 * time.Second
	volumeInspectChunk = 200
)

type ErrorKind string

const (
	ErrNotInstalled      ErrorKind = "not_installed"
	ErrConflict          ErrorKind = "conflict"
	ErrDaemonUnavailable ErrorKind = "daemon_unavailable"
	ErrTimeout           ErrorKind = "timeout"
	ErrInvalidInput      ErrorKind = "invalid_input"
	ErrFailed            ErrorKind = "failed"
)

type CommandError struct {
	Kind    ErrorKind
	Message string
	Detail  string
}

func (e *CommandError) Error() string { return e.Message }

type cacheEntry struct {
	value     any
	expiresAt time.Time
}

type CLI struct {
	mu             sync.Mutex
	cache          map[string]cacheEntry
	skipCacheUntil time.Time
}

func NewCLI() *CLI {
	return &CLI{
		cache: make(map[string]cacheEntry),
	}
}

func (c *CLI) MarkWritePending() {
	c.mu.Lock()
	c.skipCacheUntil = time.Now().Add(writeGraceDuration)
	for k := range c.cache {
		delete(c.cache, k)
	}
	c.mu.Unlock()
}

func (c *CLI) isWriteGraceActive() bool {
	c.mu.Lock()
	active := time.Now().Before(c.skipCacheUntil)
	c.mu.Unlock()
	return active
}

func (c *CLI) invalidateCache() {
	c.mu.Lock()
	for k := range c.cache {
		delete(c.cache, k)
	}
	c.mu.Unlock()
}

func (c *CLI) cachedLoad(key string, ttl time.Duration, load func() (any, error)) (any, error) {
	if !c.isWriteGraceActive() {
		c.mu.Lock()
		if entry, ok := c.cache[key]; ok && time.Now().Before(entry.expiresAt) {
			c.mu.Unlock()
			return entry.value, nil
		}
		c.mu.Unlock()
	}
	val, err := load()
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	c.cache[key] = cacheEntry{value: val, expiresAt: time.Now().Add(ttl)}
	c.mu.Unlock()
	return val, nil
}

func (c *CLI) commandCandidates(command string) []string {
	home, _ := os.UserHomeDir()
	return []string{
		cli.ResolveBin(command),
		filepath.Join("/opt/homebrew/bin", command),
		filepath.Join("/usr/local/bin", command),
		filepath.Join(home, ".docker", "bin", command),
	}
}

var (
	reDaemonDown      = regexp.MustCompile(`(?i)cannot connect to the docker daemon|is the docker daemon running|error during connect`)
	reColimaRunning   = regexp.MustCompile(`(?i)colima is already running`)
	reColimaNotRun    = regexp.MustCompile(`(?i)colima is not running|no instance found`)
	reColimaStopped   = regexp.MustCompile(`(?i)colima is not running|no instance found|not running`)
	reConflictDetail  = regexp.MustCompile(`(?i)image is being used by|must be forced|conflict: unable to delete|volume is in use|has active endpoints|is a pre-defined network`)
	reMissingObj      = regexp.MustCompile(`(?i)no such (container|object)`)
	reMissingImage    = regexp.MustCompile(`(?i)no such image`)
	reMissingVolume   = regexp.MustCompile(`(?i)no such volume`)
	reMissingNetwork  = regexp.MustCompile(`(?i)no such network|network .* not found`)
	reDockerSize      = regexp.MustCompile(`^([\d.]+)\s*([A-Za-z]+)$`)
	reTzNameSuffix    = regexp.MustCompile(`\s+[A-Za-z]{2,6}$`)
	reZeroTime        = regexp.MustCompile(`(?i)^0001-01-01T00:00:00(\.\d+)?Z$`)
	reHexContainerID  = regexp.MustCompile(`(?i)^[0-9a-f]{12,64}$`)
	reMultiSpaces     = regexp.MustCompile(`\s{2,}`)
	reColimaIsRunning = regexp.MustCompile(`(?i)colima is running`)
	rePullLayerLine   = regexp.MustCompile(`(?i)^([0-9a-f]{7,64})[:：]\s*(.+)$`)
	rePullCompleted   = regexp.MustCompile(`(?i)^(pull complete|download complete|already exists)`)
	rePullBytes       = regexp.MustCompile(`([\d.]+\s*[A-Za-z]+)\s*/\s*([\d.]+\s*[A-Za-z]+)`)
)

func firstMeaningfulLine(text string) string {
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		if strings.HasPrefix(strings.ToLower(line), "command failed:") {
			continue
		}
		return line
	}
	return ""
}

func toCommandError(command string, err error, stderr string, timeout time.Duration, ctxErr error) *CommandError {
	var ce *CommandError
	if errors.As(err, &ce) {
		return ce
	}
	label := filepath.Base(command)
	detail := strings.TrimSpace(stderr)
	if detail == "" && err != nil {
		detail = strings.TrimSpace(err.Error())
	}

	if errors.Is(err, exec.ErrNotFound) || errors.Is(err, os.ErrNotExist) {
		msg := fmt.Sprintf("未找到 %s 命令，请确认已安装。", label)
		if label == "docker" {
			msg = "未找到 docker 命令，请确认 Docker 或 Colima 已安装。"
		} else if label == "colima" {
			msg = "未找到 colima 命令，请先安装 Colima。"
		}
		return &CommandError{Kind: ErrNotInstalled, Message: msg, Detail: detail}
	}
	if errors.Is(ctxErr, context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		return &CommandError{
			Kind:    ErrTimeout,
			Message: fmt.Sprintf("%s 命令执行超时（超过 %d 秒），已终止。", label, int(math.Round(timeout.Seconds()))),
			Detail:  detail,
		}
	}
	if label == "docker" && reDaemonDown.MatchString(detail) {
		return &CommandError{
			Kind:    ErrDaemonUnavailable,
			Message: "Docker 服务未运行，请先启动 Docker 或执行 colima start。",
			Detail:  detail,
		}
	}
	if reColimaRunning.MatchString(detail) {
		return &CommandError{Kind: ErrConflict, Message: "Colima 已在运行", Detail: detail}
	}
	if reColimaNotRun.MatchString(detail) {
		return &CommandError{Kind: ErrConflict, Message: "Colima 未在运行", Detail: detail}
	}
	if reConflictDetail.MatchString(detail) {
		return &CommandError{
			Kind:    ErrConflict,
			Message: "该镜像被容器使用中，请先删除相关容器，或显式选择强制删除",
			Detail:  detail,
		}
	}
	summary := firstMeaningfulLine(detail)
	if summary == "" {
		summary = "未知原因"
	}
	return &CommandError{
		Kind:    ErrFailed,
		Message: fmt.Sprintf("%s 命令执行失败：%s", label, summary),
		Detail:  detail,
	}
}

func isMissingContainerError(err error) bool {
	var ce *CommandError
	return errors.As(err, &ce) && ce.Kind == ErrFailed && reMissingObj.MatchString(ce.Detail)
}

func missingResource(err error, re *regexp.Regexp) bool {
	var ce *CommandError
	return errors.As(err, &ce) && ce.Kind == ErrFailed && re.MatchString(ce.Detail)
}

func IsBuiltinNetwork(name string) bool {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "bridge", "host", "none":
		return true
	default:
		return false
	}
}

type streamWriter struct {
	buf      *bytes.Buffer
	onOutput func(string)
}

func (w *streamWriter) Write(p []byte) (int, error) {
	n, err := w.buf.Write(p)
	if w.onOutput != nil && n > 0 {
		w.onOutput(string(p[:n]))
	}
	return n, err
}

func (c *CLI) runCommand(ctx context.Context, command string, args []string, timeout time.Duration, onOutput func(string)) (string, string, error) {
	candidates := c.commandCandidates(command)
	seen := make(map[string]struct{}, len(candidates))
	var lastErr *CommandError

	for _, cand := range candidates {
		if cand == "" {
			continue
		}
		if _, dup := seen[cand]; dup {
			continue
		}
		seen[cand] = struct{}{}

		runCtx, cancel := context.WithTimeout(ctx, timeout)
		cmd := exec.CommandContext(runCtx, cand, args...)
		var stdout, stderr bytes.Buffer
		if onOutput != nil {
			cmd.Stdout = &streamWriter{buf: &stdout, onOutput: onOutput}
			cmd.Stderr = &streamWriter{buf: &stderr, onOutput: onOutput}
		} else {
			cmd.Stdout = &stdout
			cmd.Stderr = &stderr
		}
		err := cmd.Run()
		ctxErr := runCtx.Err()
		cancel()

		if err == nil {
			return stdout.String(), stderr.String(), nil
		}
		ce := toCommandError(cand, err, stderr.String(), timeout, ctxErr)
		lastErr = ce
		if ce.Kind != ErrNotInstalled {
			return stdout.String(), stderr.String(), ce
		}
	}
	if lastErr != nil {
		return "", "", lastErr
	}
	return "", "", toCommandError(command, exec.ErrNotFound, "", timeout, nil)
}

func (c *CLI) docker(ctx context.Context, args []string, timeout time.Duration, onOutput func(string)) (string, string, error) {
	return c.runCommand(ctx, "docker", args, timeout, onOutput)
}

func (c *CLI) colima(ctx context.Context, args []string, timeout time.Duration) (string, string, error) {
	return c.runCommand(ctx, "colima", args, timeout, nil)
}

// --- Parsers ---

var sizeUnits = map[string]float64{
	"B":   1,
	"KB":  1e3,
	"MB":  1e6,
	"GB":  1e9,
	"TB":  1e12,
	"KIB": 1024,
	"MIB": 1024 * 1024,
	"GIB": 1024 * 1024 * 1024,
	"TIB": 1024 * 1024 * 1024 * 1024,
}

func parseDockerSize(text string) *int64 {
	m := reDockerSize.FindStringSubmatch(strings.TrimSpace(text))
	if len(m) != 3 {
		return nil
	}
	unit, ok := sizeUnits[strings.ToUpper(m[2])]
	if !ok {
		return nil
	}
	val, err := strconv.ParseFloat(m[1], 64)
	if err != nil || math.IsNaN(val) || math.IsInf(val, 0) {
		return nil
	}
	v := int64(math.Round(val * unit))
	return &v
}

func parseDockerTime(text string) *int64 {
	trimmed := strings.TrimSpace(reTzNameSuffix.ReplaceAllString(strings.TrimSpace(text), ""))
	if trimmed == "" {
		return nil
	}
	layouts := []string{
		"2006-01-02 15:04:05 -0700",
		"2006-01-02T15:04:05-0700",
		time.RFC3339Nano,
		time.RFC3339,
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, trimmed); err == nil {
			ms := t.UnixMilli()
			return &ms
		}
	}
	return nil
}

func parseRfc3339Time(text string) *int64 {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" || reZeroTime.MatchString(trimmed) {
		return nil
	}
	if t, err := time.Parse(time.RFC3339Nano, trimmed); err == nil {
		ms := t.UnixMilli()
		return &ms
	}
	if t, err := time.Parse(time.RFC3339, trimmed); err == nil {
		ms := t.UnixMilli()
		return &ms
	}
	return nil
}

func parseJSONLines(text string) []map[string]any {
	out := make([]map[string]any, 0)
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if !strings.HasPrefix(line, "{") {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err == nil && m != nil {
			out = append(out, m)
		}
	}
	return out
}

func asText(v any) string {
	switch val := v.(type) {
	case nil:
		return ""
	case string:
		return val
	case float64:
		if val == math.Trunc(val) {
			return strconv.FormatInt(int64(val), 10)
		}
		return strconv.FormatFloat(val, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(val)
	default:
		return fmt.Sprint(val)
	}
}

func asInt(v any) int {
	switch val := v.(type) {
	case float64:
		return int(val)
	case int:
		return val
	case string:
		n, err := strconv.Atoi(strings.TrimSpace(val))
		if err == nil {
			return n
		}
	}
	return 0
}

func parseContainerState(v string) string {
	s := strings.ToLower(strings.TrimSpace(v))
	switch s {
	case "created", "running", "paused", "restarting", "removing", "exited", "dead":
		return s
	default:
		return "exited"
	}
}

type psSummary struct {
	id     string
	name   string
	status string
}

func parsePsSummaries(text string) []psSummary {
	lines := parseJSONLines(text)
	out := make([]psSummary, 0, len(lines))
	for _, m := range lines {
		out = append(out, psSummary{
			id:     asText(m["ID"]),
			name:   asText(m["Names"]),
			status: asText(m["Status"]),
		})
	}
	return out
}

func parseContainerIDs(text string) []string {
	out := make([]string, 0)
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if reHexContainerID.MatchString(line) {
			out = append(out, line)
		}
	}
	return out
}

type inspectedContainer struct {
	id        string
	name      string
	image     string
	command   string
	state     string
	createdAt *int64
	startedAt *int64
	ports     []PortMapping
	mounts    []Mount
}

func parseInspectPorts(raw any) []PortMapping {
	mappings := make([]PortMapping, 0)
	portMap, ok := raw.(map[string]any)
	if !ok {
		return mappings
	}
	for key, val := range portMap {
		bindings, ok := val.([]any)
		if !ok {
			continue
		}
		slash := strings.LastIndex(key, "/")
		portStr := key
		proto := "tcp"
		if slash >= 0 {
			portStr = key[:slash]
			if strings.EqualFold(strings.TrimSpace(key[slash+1:]), "udp") {
				proto = "udp"
			}
		}
		cPort, err := strconv.Atoi(portStr)
		if err != nil || cPort <= 0 {
			continue
		}
		for _, b := range bindings {
			item, ok := b.(map[string]any)
			if !ok {
				continue
			}
			rawHostPort := asText(item["HostPort"])
			var hostPort *int
			if rawHostPort != "" {
				if hp, err := strconv.Atoi(rawHostPort); err == nil {
					hostPort = &hp
				}
			}
			mappings = append(mappings, PortMapping{
				HostIP:        asText(item["HostIp"]),
				HostPort:      hostPort,
				ContainerPort: cPort,
				Protocol:      proto,
			})
		}
	}
	return mappings
}

func parseInspectMounts(raw any) []Mount {
	mounts := make([]Mount, 0)
	arr, ok := raw.([]any)
	if !ok {
		return mounts
	}
	for _, itemRaw := range arr {
		item, ok := itemRaw.(map[string]any)
		if !ok {
			continue
		}
		t := asText(item["Type"])
		if t != "bind" && t != "volume" && t != "tmpfs" {
			continue
		}
		dest := asText(item["Destination"])
		if dest == "" {
			continue
		}
		rw, hasRW := item["RW"].(bool)
		mounts = append(mounts, Mount{
			Type:        t,
			Source:      asText(item["Source"]),
			Destination: dest,
			ReadOnly:    hasRW && !rw,
		})
	}
	return mounts
}

func parseInspectedContainers(text string) []inspectedContainer {
	var arr []map[string]any
	if err := json.Unmarshal([]byte(text), &arr); err != nil {
		return nil
	}
	out := make([]inspectedContainer, 0, len(arr))
	for _, item := range arr {
		stateMap, _ := item["State"].(map[string]any)
		cfgMap, _ := item["Config"].(map[string]any)
		netMap, _ := item["NetworkSettings"].(map[string]any)

		var parts []string
		if cmdArr, ok := cfgMap["Cmd"].([]any); ok && len(cmdArr) > 0 {
			for _, p := range cmdArr {
				if s := asText(p); s != "" {
					parts = append(parts, s)
				}
			}
		} else {
			if p := asText(item["Path"]); p != "" {
				parts = append(parts, p)
			}
			if argsArr, ok := item["Args"].([]any); ok {
				for _, a := range argsArr {
					if s := asText(a); s != "" {
						parts = append(parts, s)
					}
				}
			}
		}

		out = append(out, inspectedContainer{
			id:        asText(item["Id"]),
			name:      strings.TrimPrefix(asText(item["Name"]), "/"),
			image:     asText(cfgMap["Image"]),
			command:   strings.Join(parts, " "),
			state:     parseContainerState(asText(stateMap["Status"])),
			createdAt: parseRfc3339Time(asText(item["Created"])),
			startedAt: parseRfc3339Time(asText(stateMap["StartedAt"])),
			ports:     parseInspectPorts(netMap["Ports"]),
			mounts:    parseInspectMounts(item["Mounts"]),
		})
	}
	return out
}

func mergeContainers(inspected []inspectedContainer, summaries []psSummary) []Container {
	out := make([]Container, 0, len(inspected))
	for _, item := range inspected {
		var matched *psSummary
		for i := range summaries {
			cand := &summaries[i]
			if cand.id == item.id || strings.HasPrefix(item.id, cand.id) || strings.HasPrefix(cand.id, item.id) {
				matched = cand
				break
			}
		}
		name := item.name
		status := ""
		if matched != nil {
			if matched.name != "" {
				name = matched.name
			}
			status = matched.status
		}
		var createdAt int64
		if item.createdAt != nil {
			createdAt = *item.createdAt
		}
		ports := item.ports
		if ports == nil {
			ports = make([]PortMapping, 0)
		}
		mounts := item.mounts
		if mounts == nil {
			mounts = make([]Mount, 0)
		}
		out = append(out, Container{
			ID:        item.id,
			Name:      name,
			Image:     item.image,
			Command:   item.command,
			State:     item.state,
			Status:    status,
			CreatedAt: createdAt,
			StartedAt: item.startedAt,
			Ports:     ports,
			Mounts:    mounts,
		})
	}
	return out
}

func parseImages(text string) []Image {
	lines := parseJSONLines(text)
	out := make([]Image, 0, len(lines))
	for _, m := range lines {
		repo := asText(m["Repository"])
		if repo == "" {
			repo = "<none>"
		}
		tag := asText(m["Tag"])
		if tag == "" {
			tag = "<none>"
		}
		var sizeBytes int64
		if sz := parseDockerSize(asText(m["Size"])); sz != nil {
			sizeBytes = *sz
		}
		var createdAt int64
		if ct := parseDockerTime(asText(m["CreatedAt"])); ct != nil {
			createdAt = *ct
		}
		out = append(out, Image{
			ID:         asText(m["ID"]),
			Repository: repo,
			Tag:        tag,
			SizeBytes:  sizeBytes,
			CreatedAt:  createdAt,
			Containers: asInt(m["Containers"]),
		})
	}
	return out
}

func parseNetworks(text string) []Network {
	lines := parseJSONLines(text)
	out := make([]Network, 0, len(lines))
	for _, m := range lines {
		name := asText(m["Name"])
		out = append(out, Network{
			ID:         asText(m["ID"]),
			Name:       name,
			Driver:     asText(m["Driver"]),
			Scope:      asText(m["Scope"]),
			Internal:   strings.EqualFold(asText(m["Internal"]), "true"),
			Containers: 0,
			Builtin:    IsBuiltinNetwork(name),
		})
	}
	return out
}

type volumeInspectDetail struct {
	mountpoint string
	createdAt  *int64
	driver     string
}

func parseVolumeInspections(text string) map[string]volumeInspectDetail {
	res := make(map[string]volumeInspectDetail)
	var arr []map[string]any
	if err := json.Unmarshal([]byte(text), &arr); err != nil {
		return res
	}
	for _, m := range arr {
		name := asText(m["Name"])
		if name == "" {
			continue
		}
		res[name] = volumeInspectDetail{
			mountpoint: asText(m["Mountpoint"]),
			createdAt:  parseDockerTime(asText(m["CreatedAt"])),
			driver:     asText(m["Driver"]),
		}
	}
	return res
}

func parseVolumeSizes(text string) map[string]int64 {
	sizes := make(map[string]int64)
	inVolumes := false
	for _, raw := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "VOLUME NAME") {
			inVolumes = true
			continue
		}
		if !inVolumes {
			continue
		}
		if trimmed == "" || strings.Contains(trimmed, "space usage:") || strings.HasPrefix(trimmed, "Build cache") {
			inVolumes = false
			continue
		}
		cols := reMultiSpaces.Split(trimmed, -1)
		if len(cols) < 3 {
			continue
		}
		name := cols[0]
		sz := parseDockerSize(cols[len(cols)-1])
		if name != "" && sz != nil {
			sizes[name] = *sz
		}
	}
	return sizes
}

func parseDiskUsage(text string) map[string]int64 {
	usage := make(map[string]int64)
	for _, raw := range strings.Split(text, "\n") {
		cols := reMultiSpaces.Split(strings.TrimSpace(raw), -1)
		if len(cols) < 4 {
			continue
		}
		typ := strings.TrimSpace(cols[0])
		sz := parseDockerSize(cols[3])
		if typ != "" && sz != nil {
			usage[typ] = *sz
		}
	}
	return usage
}

type DockerInfo struct {
	ServerVersion     string
	ContainersTotal   int
	ContainersRunning int
	ContainersPaused  int
	ContainersStopped int
	ImagesTotal       int
}

func parseInfo(text string) DockerInfo {
	var m map[string]any
	if err := json.Unmarshal([]byte(text), &m); err != nil {
		return DockerInfo{}
	}
	return DockerInfo{
		ServerVersion:     asText(m["ServerVersion"]),
		ContainersTotal:   asInt(m["Containers"]),
		ContainersRunning: asInt(m["ContainersRunning"]),
		ContainersPaused:  asInt(m["ContainersPaused"]),
		ContainersStopped: asInt(m["ContainersStopped"]),
		ImagesTotal:       asInt(m["Images"]),
	}
}

func parseColimaStatus(text string) (running bool, runtimeVal, archVal *string) {
	running = reColimaIsRunning.MatchString(text)
	extract := func(name string) *string {
		re := regexp.MustCompile(name + `:\s*([^"\s\\]+)`)
		if m := re.FindStringSubmatch(text); len(m) == 2 && m[1] != "" {
			v := m[1]
			return &v
		}
		return nil
	}
	return running, extract("runtime"), extract("arch")
}

// --- Validation helpers ---

func assertContainerID(id string) error {
	if !reSafeIdentifier.MatchString(id) {
		return &CommandError{Kind: ErrInvalidInput, Message: "容器标识包含非法字符，请重新读取容器列表。"}
	}
	return nil
}

func assertImageRef(ref string) error {
	if !reImageReference.MatchString(ref) {
		return &CommandError{Kind: ErrInvalidInput, Message: "镜像引用包含非法字符，请重新读取镜像列表。"}
	}
	return nil
}

func assertVolumeName(name string) error {
	if !reSafeIdentifier.MatchString(name) {
		return &CommandError{Kind: ErrInvalidInput, Message: "卷名包含非法字符，请重新读取卷列表。"}
	}
	return nil
}

func assertNetworkID(id string) error {
	if !reSafeIdentifier.MatchString(id) {
		return &CommandError{Kind: ErrInvalidInput, Message: "网络标识包含非法字符，请重新读取网络列表。"}
	}
	return nil
}

func containerCreateArgs(cfg ContainerCreateBody) ([]string, error) {
	args := []string{"run", "--detach"}
	if cfg.Name != nil {
		if !reSafeIdentifier.MatchString(*cfg.Name) {
			return nil, &CommandError{Kind: ErrInvalidInput, Message: "容器名包含非法字符，请重新填写。"}
		}
		args = append(args, "--name", *cfg.Name)
	}
	for _, item := range cfg.Env {
		if !reEnvName.MatchString(item.Name) {
			return nil, &CommandError{Kind: ErrInvalidInput, Message: "环境变量名包含非法字符，请重新填写。"}
		}
		args = append(args, "--env", item.Name+"="+item.Value)
	}
	for _, p := range cfg.Ports {
		args = append(args, "--publish", fmt.Sprintf("%d:%d/%s", p.HostPort, p.ContainerPort, p.Protocol))
	}
	for _, m := range cfg.Volumes {
		if !strings.HasPrefix(m.Destination, "/") {
			return nil, &CommandError{Kind: ErrInvalidInput, Message: "容器内挂载点必须是绝对路径，请重新填写。"}
		}
		args = append(args, "--volume", m.Source+":"+m.Destination)
	}
	if cfg.RestartPolicy != nil {
		args = append(args, "--restart", *cfg.RestartPolicy)
	}
	if err := assertImageRef(cfg.Image); err != nil {
		return nil, err
	}
	args = append(args, cfg.Image)
	args = append(args, cfg.Command...)
	return args, nil
}

// --- Pull progress tracker ---

type pullProgress struct {
	layers     int
	completed  int
	bytesDone  *int64
	bytesTotal *int64
}

type layerProgress struct {
	completed  bool
	bytesDone  *int64
	bytesTotal *int64
}

type pullTracker struct {
	layers map[string]*layerProgress
}

func newPullTracker() *pullTracker {
	return &pullTracker{layers: make(map[string]*layerProgress)}
}

func (t *pullTracker) snapshot() pullProgress {
	var bytesDone, bytesTotal *int64
	completed := 0
	for _, l := range t.layers {
		if l.completed {
			completed++
		}
		if l.bytesDone != nil {
			if bytesDone == nil {
				v := *l.bytesDone
				bytesDone = &v
			} else {
				*bytesDone += *l.bytesDone
			}
		}
		if l.bytesTotal != nil {
			if bytesTotal == nil {
				v := *l.bytesTotal
				bytesTotal = &v
			} else {
				*bytesTotal += *l.bytesTotal
			}
		}
	}
	return pullProgress{
		layers:     len(t.layers),
		completed:  completed,
		bytesDone:  bytesDone,
		bytesTotal: bytesTotal,
	}
}

func (t *pullTracker) push(line string) (pullProgress, bool) {
	m := rePullLayerLine.FindStringSubmatch(line)
	if len(m) != 3 {
		return pullProgress{}, false
	}
	id := strings.ToLower(m[1])
	rest := strings.TrimSpace(m[2])
	layer, existed := t.layers[id]
	if !existed {
		layer = &layerProgress{}
		t.layers[id] = layer
	}
	changed := !existed
	if rePullCompleted.MatchString(rest) {
		if !layer.completed {
			layer.completed = true
			changed = true
		}
	} else if bm := rePullBytes.FindStringSubmatch(rest); len(bm) == 3 {
		done := parseDockerSize(bm[1])
		total := parseDockerSize(bm[2])
		if done != nil && (layer.bytesDone == nil || *layer.bytesDone != *done) {
			layer.bytesDone = done
			changed = true
		}
		if total != nil && (layer.bytesTotal == nil || *layer.bytesTotal != *total) {
			layer.bytesTotal = total
			changed = true
		}
	}
	if !changed {
		return pullProgress{}, false
	}
	return t.snapshot(), true
}

// --- High-level CLI methods ---

func (c *CLI) inspectContainers(ctx context.Context, ids []string) ([]inspectedContainer, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	inspect := func(batch []string) ([]inspectedContainer, error) {
		args := append([]string{"inspect"}, batch...)
		stdout, _, err := c.docker(ctx, args, timeoutList, nil)
		if err != nil {
			return nil, err
		}
		return parseInspectedContainers(stdout), nil
	}
	res, err := inspect(ids)
	if err == nil {
		return res, nil
	}
	if !isMissingContainerError(err) {
		return nil, err
	}
	if len(ids) == 1 {
		return nil, nil
	}
	found := make([]inspectedContainer, 0, len(ids))
	for _, id := range ids {
		one, innerErr := inspect([]string{id})
		if innerErr != nil {
			if isMissingContainerError(innerErr) {
				continue
			}
			return nil, innerErr
		}
		found = append(found, one...)
	}
	return found, nil
}

func (c *CLI) ListContainers(ctx context.Context) ([]Container, error) {
	v, err := c.cachedLoad("docker:containers", ttlContainers, func() (any, error) {
		var (
			idsOut, psOut string
			idsErr, psErr error
			wg            sync.WaitGroup
		)
		wg.Add(2)
		go func() {
			defer wg.Done()
			idsOut, _, idsErr = c.docker(ctx, []string{"ps", "-aq"}, timeoutList, nil)
		}()
		go func() {
			defer wg.Done()
			psOut, _, psErr = c.docker(ctx, []string{"ps", "-a", "--format", "json"}, timeoutList, nil)
		}()
		wg.Wait()
		if idsErr != nil {
			return nil, idsErr
		}
		if psErr != nil {
			return nil, psErr
		}
		inspected, err := c.inspectContainers(ctx, parseContainerIDs(idsOut))
		if err != nil {
			return nil, err
		}
		return mergeContainers(inspected, parsePsSummaries(psOut)), nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Container), nil
}

func (c *CLI) ListImages(ctx context.Context) ([]Image, error) {
	v, err := c.cachedLoad("docker:images", ttlImages, func() (any, error) {
		stdout, _, err := c.docker(ctx, []string{"images", "--format", "json"}, timeoutList, nil)
		if err != nil {
			return nil, err
		}
		return parseImages(stdout), nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Image), nil
}

func (c *CLI) ListNetworks(ctx context.Context) ([]Network, error) {
	v, err := c.cachedLoad("docker:networks", ttlNetworks, func() (any, error) {
		var (
			netOut, psOut string
			netErr, psErr error
			wg            sync.WaitGroup
		)
		wg.Add(2)
		go func() {
			defer wg.Done()
			netOut, _, netErr = c.docker(ctx, []string{"network", "ls", "--format", "json"}, timeoutList, nil)
		}()
		go func() {
			defer wg.Done()
			psOut, _, psErr = c.docker(ctx, []string{"ps", "-a", "--format", "json"}, timeoutList, nil)
		}()
		wg.Wait()
		if netErr != nil {
			return nil, netErr
		}
		if psErr != nil {
			return nil, psErr
		}
		counts := make(map[string]int)
		for _, m := range parseJSONLines(psOut) {
			for _, part := range strings.Split(asText(m["Networks"]), ",") {
				if name := strings.TrimSpace(part); name != "" {
					counts[name]++
				}
			}
		}
		nets := parseNetworks(netOut)
		for i := range nets {
			if cnt, ok := counts[nets[i].Name]; ok {
				nets[i].Containers = cnt
			} else if cnt, ok := counts[nets[i].ID]; ok {
				nets[i].Containers = cnt
			}
		}
		return nets, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Network), nil
}

func (c *CLI) ListVolumes(ctx context.Context) ([]Volume, error) {
	v, err := c.cachedLoad("docker:volumes", ttlVolumes, func() (any, error) {
		stdout, _, err := c.docker(ctx, []string{"volume", "ls", "--format", "json"}, timeoutList, nil)
		if err != nil {
			return nil, err
		}
		entries := parseJSONLines(stdout)
		entryByName := make(map[string]map[string]any, len(entries))
		names := make([]string, 0, len(entries))
		for _, m := range entries {
			name := asText(m["Name"])
			if reSafeIdentifier.MatchString(name) {
				names = append(names, name)
				entryByName[name] = m
			}
		}
		inspected := make(map[string]volumeInspectDetail, len(names))
		for i := 0; i < len(names); i += volumeInspectChunk {
			end := i + volumeInspectChunk
			if end > len(names) {
				end = len(names)
			}
			args := append([]string{"volume", "inspect"}, names[i:end]...)
			out, _, err := c.docker(ctx, args, timeoutList, nil)
			if err != nil {
				return nil, err
			}
			for k, detail := range parseVolumeInspections(out) {
				inspected[k] = detail
			}
		}
		used := make(map[string]bool)
		if containers, err := c.ListContainers(ctx); err == nil {
			for _, ct := range containers {
				for _, m := range ct.Mounts {
					if m.Type != "volume" {
						continue
					}
					used[m.Source] = true
					trimmed := strings.TrimSuffix(m.Source, "/_data")
					if idx := strings.LastIndex(trimmed, "/"); idx >= 0 {
						used[trimmed[idx+1:]] = true
					}
				}
			}
		}
		sizes := make(map[string]int64)
		if dfOut, _, err := c.docker(ctx, []string{"system", "df", "-v"}, timeoutList, nil); err == nil {
			sizes = parseVolumeSizes(dfOut)
		}
		vols := make([]Volume, 0, len(names))
		for _, name := range names {
			ls := entryByName[name]
			detail := inspected[name]
			driver := detail.driver
			if driver == "" {
				driver = asText(ls["Driver"])
			}
			if driver == "" {
				driver = "local"
			}
			sizeBytes := parseDockerSize(asText(ls["Size"]))
			if sizeBytes == nil {
				if sz, ok := sizes[name]; ok {
					v := sz
					sizeBytes = &v
				}
			}
			vols = append(vols, Volume{
				Name:       name,
				Driver:     driver,
				Mountpoint: detail.mountpoint,
				CreatedAt:  detail.createdAt,
				SizeBytes:  sizeBytes,
				InUse:      used[name],
			})
		}
		return vols, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Volume), nil
}

func (c *CLI) GetContainerLogs(ctx context.Context, containerID string, tail int, since *int64) (ContainerLogsResponse, error) {
	if err := assertContainerID(containerID); err != nil {
		return ContainerLogsResponse{}, err
	}
	if tail <= 0 {
		tail = 200
	}
	args := []string{"logs", "--tail", strconv.Itoa(tail + 1)}
	if since != nil {
		args = append(args, "--since", strconv.FormatInt(*since, 10))
	}
	args = append(args, containerID)
	stdout, stderr, err := c.docker(ctx, args, timeoutLogs, nil)
	if err != nil {
		return ContainerLogsResponse{}, err
	}
	raw := strings.Split(stdout+stderr, "\n")
	if len(raw) > 0 && raw[len(raw)-1] == "" {
		raw = raw[:len(raw)-1]
	}
	truncated := len(raw) > tail
	lines := raw
	if truncated {
		lines = raw[len(raw)-tail:]
	}
	if lines == nil {
		lines = make([]string, 0)
	}
	return ContainerLogsResponse{
		ContainerID: containerID,
		Lines:       lines,
		Truncated:   truncated,
		FetchedAt:   time.Now().UnixMilli(),
	}, nil
}

func (c *CLI) GetInfo(ctx context.Context) (DockerInfo, error) {
	v, err := c.cachedLoad("docker:info", ttlInfo, func() (any, error) {
		stdout, _, err := c.docker(ctx, []string{"info", "--format", "{{json .}}"}, timeoutQuick, nil)
		if err != nil {
			return nil, err
		}
		return parseInfo(stdout), nil
	})
	if err != nil {
		return DockerInfo{}, err
	}
	return v.(DockerInfo), nil
}

func (c *CLI) GetDiskUsage(ctx context.Context) (map[string]int64, error) {
	v, err := c.cachedLoad("docker:disk-usage", ttlInfo, func() (any, error) {
		stdout, _, err := c.docker(ctx, []string{"system", "df"}, timeoutList, nil)
		if err != nil {
			return nil, err
		}
		return parseDiskUsage(stdout), nil
	})
	if err != nil {
		return nil, err
	}
	return v.(map[string]int64), nil
}

func (c *CLI) InspectContainer(ctx context.Context, containerID string) (*Container, error) {
	if err := assertContainerID(containerID); err != nil {
		return nil, err
	}
	stdout, _, err := c.docker(ctx, []string{"inspect", containerID}, timeoutQuick, nil)
	if err != nil {
		if isMissingContainerError(err) {
			return nil, nil
		}
		return nil, err
	}
	list := parseInspectedContainers(stdout)
	if len(list) == 0 {
		return nil, nil
	}
	item := list[0]
	var createdAt int64
	if item.createdAt != nil {
		createdAt = *item.createdAt
	}
	return &Container{
		ID:        item.id,
		Name:      item.name,
		Image:     item.image,
		Command:   item.command,
		State:     item.state,
		Status:    item.state,
		CreatedAt: createdAt,
		StartedAt: item.startedAt,
		Ports:     item.ports,
		Mounts:    item.mounts,
	}, nil
}

func (c *CLI) StartContainer(ctx context.Context, containerID string) error {
	if err := assertContainerID(containerID); err != nil {
		return err
	}
	_, _, err := c.docker(ctx, []string{"start", containerID}, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) StopContainer(ctx context.Context, containerID string, force bool) error {
	if err := assertContainerID(containerID); err != nil {
		return err
	}
	args := []string{"stop", containerID}
	if force {
		args = []string{"stop", "-t", "0", containerID}
	}
	_, _, err := c.docker(ctx, args, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) KillContainer(ctx context.Context, containerID string) error {
	if err := assertContainerID(containerID); err != nil {
		return err
	}
	_, _, err := c.docker(ctx, []string{"kill", containerID}, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) RestartContainer(ctx context.Context, containerID string, force bool) error {
	if err := assertContainerID(containerID); err != nil {
		return err
	}
	args := []string{"restart", containerID}
	if force {
		args = []string{"restart", "-t", "0", containerID}
	}
	_, _, err := c.docker(ctx, args, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) RemoveContainer(ctx context.Context, containerID string, force bool) error {
	if err := assertContainerID(containerID); err != nil {
		return err
	}
	args := []string{"rm"}
	if force {
		args = append(args, "-f")
	}
	args = append(args, containerID)
	_, _, err := c.docker(ctx, args, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) CreateContainer(ctx context.Context, cfg ContainerCreateBody) (string, error) {
	args, err := containerCreateArgs(cfg)
	if err != nil {
		return "", err
	}
	stdout, _, err := c.docker(ctx, args, timeoutWrite, nil)
	if err != nil {
		return "", err
	}
	c.invalidateCache()
	lines := strings.Split(strings.TrimSpace(stdout), "\n")
	if len(lines) == 0 {
		return "", nil
	}
	return strings.TrimSpace(lines[len(lines)-1]), nil
}

func (c *CLI) PullImage(ctx context.Context, image string, onLine func(string)) error {
	if err := assertImageRef(image); err != nil {
		return err
	}
	var (
		buf string
		mu  sync.Mutex
	)
	emit := func(text string) {
		line := strings.TrimSpace(text)
		if line != "" && onLine != nil {
			onLine(line)
		}
	}
	var onOutput func(string)
	if onLine != nil {
		onOutput = func(chunk string) {
			mu.Lock()
			defer mu.Unlock()
			buf += chunk
			buf = strings.ReplaceAll(buf, "\r\n", "\n")
			buf = strings.ReplaceAll(buf, "\r", "\n")
			parts := strings.Split(buf, "\n")
			buf = parts[len(parts)-1]
			for _, p := range parts[:len(parts)-1] {
				emit(p)
			}
		}
	}
	_, _, err := c.docker(ctx, []string{"pull", image}, timeoutPull, onOutput)
	if onLine != nil {
		mu.Lock()
		rest := buf
		buf = ""
		mu.Unlock()
		emit(rest)
	}
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) ImageExists(ctx context.Context, image string) (bool, error) {
	if err := assertImageRef(image); err != nil {
		return false, err
	}
	_, _, err := c.docker(ctx, []string{"image", "inspect", "--format", "{{.Id}}", image}, timeoutQuick, nil)
	if err != nil {
		if missingResource(err, reMissingImage) {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

func (c *CLI) RemoveImage(ctx context.Context, imageID string, force bool) error {
	if err := assertImageRef(imageID); err != nil {
		return err
	}
	args := []string{"image", "rm"}
	if force {
		args = append(args, "-f")
	}
	args = append(args, imageID)
	_, _, err := c.docker(ctx, args, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) RemoveVolume(ctx context.Context, name string) error {
	if err := assertVolumeName(name); err != nil {
		return err
	}
	_, _, err := c.docker(ctx, []string{"volume", "rm", name}, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) VolumeExists(ctx context.Context, name string) (bool, error) {
	if err := assertVolumeName(name); err != nil {
		return false, err
	}
	_, _, err := c.docker(ctx, []string{"volume", "inspect", "--format", "{{.Name}}", name}, timeoutQuick, nil)
	if err != nil {
		if missingResource(err, reMissingVolume) {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

func (c *CLI) networkNameOf(ctx context.Context, networkID string) (string, error) {
	stdout, _, err := c.docker(ctx, []string{"network", "inspect", "--format", "{{.Name}}", networkID}, timeoutQuick, nil)
	if err != nil {
		if missingResource(err, reMissingNetwork) {
			return "", nil
		}
		return "", err
	}
	return strings.TrimSpace(stdout), nil
}

func (c *CLI) RemoveNetwork(ctx context.Context, networkID string) error {
	if err := assertNetworkID(networkID); err != nil {
		return err
	}
	name := networkID
	if !IsBuiltinNetwork(networkID) {
		var err error
		name, err = c.networkNameOf(ctx, networkID)
		if err != nil {
			return err
		}
	}
	if IsBuiltinNetwork(name) {
		return &CommandError{Kind: ErrConflict, Message: "这是 Docker 内置网络，不能删除"}
	}
	_, _, err := c.docker(ctx, []string{"network", "rm", networkID}, timeoutWrite, nil)
	if err == nil {
		c.invalidateCache()
	}
	return err
}

func (c *CLI) NetworkExists(ctx context.Context, networkID string) (bool, error) {
	if err := assertNetworkID(networkID); err != nil {
		return false, err
	}
	_, _, err := c.docker(ctx, []string{"network", "inspect", "--format", "{{.Id}}", networkID}, timeoutQuick, nil)
	if err != nil {
		if missingResource(err, reMissingNetwork) {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

func (c *CLI) GetColimaStatus(ctx context.Context) (ColimaStatus, error) {
	checkedAt := time.Now().UnixMilli()
	stdout, stderr, err := c.colima(ctx, []string{"status"}, timeoutQuick)
	if err != nil {
		var ce *CommandError
		if !errors.As(err, &ce) || ce.Kind == ErrNotInstalled {
			return ColimaStatus{}, err
		}
		stopped := (ce.Kind == ErrFailed || ce.Kind == ErrConflict) && reColimaStopped.MatchString(ce.Detail)
		if !stopped {
			return ColimaStatus{}, err
		}
		return ColimaStatus{
			Installed: true,
			Running:   false,
			Status:    "colima 未运行",
			CheckedAt: checkedAt,
		}, nil
	}
	running, rt, arch := parseColimaStatus(stdout + "\n" + stderr)
	if !running {
		return ColimaStatus{
			Installed: true,
			Running:   false,
			Status:    "colima 未运行",
			CheckedAt: checkedAt,
		}, nil
	}
	return ColimaStatus{
		Installed: true,
		Running:   true,
		Status:    "colima 运行中",
		Runtime:   rt,
		Arch:      arch,
		CheckedAt: checkedAt,
	}, nil
}

func (c *CLI) StartColima(ctx context.Context) (string, error) {
	stdout, stderr, err := c.colima(ctx, []string{"start"}, timeoutColimaStart)
	if err != nil {
		return "", err
	}
	c.invalidateCache()
	if line := firstMeaningfulLine(stdout + "\n" + stderr); line != "" {
		return line, nil
	}
	return "colima 已启动", nil
}

func (c *CLI) StopColima(ctx context.Context) (string, error) {
	stdout, stderr, err := c.colima(ctx, []string{"stop"}, timeoutColimaStop)
	if err != nil {
		return "", err
	}
	c.invalidateCache()
	if line := firstMeaningfulLine(stdout + "\n" + stderr); line != "" {
		return line, nil
	}
	return "colima 已停止", nil
}

// unused import guard
var _ = io.EOF
