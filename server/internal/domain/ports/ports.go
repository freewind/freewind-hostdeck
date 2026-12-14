package ports

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

type PortBinding struct {
	Key         string  `json:"key"`
	Port        int     `json:"port"`
	Protocol    string  `json:"protocol"`
	Family      string  `json:"family"`
	Address     string  `json:"address"`
	Peer        *string `json:"peer"`
	State       string  `json:"state"`
	PID         int     `json:"pid"`
	ProcessName string  `json:"processName"`
	User        string  `json:"user"`
	StartedBy   string  `json:"startedBy"`
	Command     string  `json:"command"`
	Cwd         string  `json:"cwd"`
	StartedAt   int64   `json:"startedAt"`
}

type KillPortProcessesBody struct {
	Port int   `json:"port"`
	PIDs []int `json:"pids"`
}

type KillPortProcessResult struct {
	PID       int    `json:"pid"`
	Succeeded bool   `json:"succeeded"`
	Message   string `json:"message"`
}

var (
	reDigits       = regexp.MustCompile(`^\d+$`)
	rePairLine     = regexp.MustCompile(`^\s*(\d+)\s+(.*)$`)
	reLstart       = regexp.MustCompile(`^(\d+)\s+(.+)$`)
	reSsUserMatch  = regexp.MustCompile(`\("([^"]+)",pid=(\d+),fd=(\d+)\)`)
	reZoneStrip    = regexp.MustCompile(`%[^%\]]+`)
)

// runAllowExit1 runs a command where exit code 0 or 1 is considered success (e.g. lsof/ps with no match).
func runAllowExit1(ctx context.Context, command string, args ...string) (string, error) {
	res, err := cli.Run(ctx, 10*time.Second, command, args...)
	if err != nil {
		if res.ExitCode == 1 {
			return res.Stdout, nil
		}
		detail := strings.TrimSpace(res.Stderr)
		if detail != "" {
			return "", fmt.Errorf("%s 退出码 %d：%s", command, res.ExitCode, detail)
		}
		return "", fmt.Errorf("%s 退出码 %d", command, res.ExitCode)
	}
	return res.Stdout, nil
}

type socketRow struct {
	pid         int
	processName string
	user        string
	fd          string
	family      string
	protocol    string
	name        string
	state       string
}

func parseLsof(output string) []socketRow {
	var rows []socketRow
	var proc *struct {
		pid  int
		name string
		user string
	}
	var sock *struct {
		fd       string
		family   string
		protocol string
		name     string
		state    string
	}

	flush := func() {
		if proc != nil && sock != nil && sock.name != "" {
			if proc.pid > 0 {
				rows = append(rows, socketRow{
					pid:         proc.pid,
					processName: proc.name,
					user:        proc.user,
					fd:          sock.fd,
					family:      sock.family,
					protocol:    sock.protocol,
					name:        sock.name,
					state:       sock.state,
				})
			}
		}
		sock = nil
	}

	for _, line := range strings.Split(output, "\n") {
		if len(line) == 0 {
			continue
		}
		tag := line[0]
		val := line[1:]
		switch tag {
		case 'p':
			flush()
			pid, _ := strconv.Atoi(val)
			proc = &struct {
				pid  int
				name string
				user string
			}{pid: pid}
		case 'c':
			if proc != nil {
				proc.name = val
			}
		case 'L':
			if proc != nil {
				proc.user = val
			}
		case 'f':
			flush()
			sock = &struct {
				fd       string
				family   string
				protocol string
				name     string
				state    string
			}{fd: val, protocol: "TCP"}
		default:
			if sock == nil {
				continue
			}
			switch tag {
			case 'P':
				if val == "UDP" {
					sock.protocol = "UDP"
				} else {
					sock.protocol = "TCP"
				}
			case 't':
				if val == "IPv6" {
					sock.family = "IPv6"
				} else {
					sock.family = "IPv4"
				}
			case 'n':
				sock.name = val
			case 'T':
				if strings.HasPrefix(val, "ST=") {
					sock.state = val[3:]
				}
			}
		}
	}
	flush()
	return rows
}

type endpoint struct {
	address string
	port    int
	family  string
}

func parseEndpoint(text string) *endpoint {
	idx := strings.LastIndexByte(text, ':')
	if idx <= 0 {
		return nil
	}
	portText := text[idx+1:]
	if !reDigits.MatchString(portText) {
		return nil
	}
	port, err := strconv.Atoi(portText)
	if err != nil || port <= 0 {
		return nil
	}
	addr := text[:idx]
	family := "IPv4"
	if strings.HasPrefix(addr, "[") {
		family = "IPv6"
	}
	return &endpoint{address: addr, port: port, family: family}
}

type resolvedSocket struct {
	port    int
	family  string
	address string
	peer    *string
	state   string
}

func resolveSocket(row socketRow) *resolvedSocket {
	pickFamily := func(fallback string) string {
		if row.family != "" {
			return row.family
		}
		return fallback
	}
	if row.protocol == "UDP" {
		local := parseEndpoint(row.name)
		if local == nil {
			return nil
		}
		return &resolvedSocket{
			port:    local.port,
			family:  pickFamily(local.family),
			address: local.address,
			peer:    nil,
			state:   "UDP",
		}
	}

	parts := strings.SplitN(row.name, "->", 2)
	localText := parts[0]
	if len(parts) == 2 && parts[1] != "" {
		peerText := parts[1]
		peer := parseEndpoint(peerText)
		if peer == nil {
			return nil
		}
		p := peerText
		return &resolvedSocket{
			port:    peer.port,
			family:  pickFamily(peer.family),
			address: localText,
			peer:    &p,
			state:   "ESTABLISHED",
		}
	}

	local := parseEndpoint(localText)
	if local == nil {
		return nil
	}
	st := "ESTABLISHED"
	if row.state == "LISTEN" {
		st = "LISTEN"
	}
	return &resolvedSocket{
		port:    local.port,
		family:  pickFamily(local.family),
		address: local.address,
		peer:    nil,
		state:   st,
	}
}

type processRow struct {
	ppid      int
	user      string
	command   string
	name      string
	startedAt int64
	cwd       string
}

func parsePairs(output string, fn func(pid int, rest string)) {
	for _, line := range strings.Split(output, "\n") {
		if m := rePairLine.FindStringSubmatch(line); len(m) == 3 {
			pid, err := strconv.Atoi(m[1])
			if err == nil {
				fn(pid, strings.TrimSpace(m[2]))
			}
		}
	}
}

func parseLstartTime(raw string) int64 {
	// ps lstart format: "Mon Jan  2 15:04:05 2006" (time.ANSIC)
	layouts := []string{
		time.ANSIC,
		"Mon Jan 2 15:04:05 2006",
	}
	cleaned := strings.Join(strings.Fields(raw), " ")
	for _, layout := range layouts {
		if t, err := time.ParseInLocation(layout, cleaned, time.Local); err == nil {
			return t.Unix()
		}
	}
	return 0
}

func loadProcessRowsDarwin(ctx context.Context, pids []int) (map[int]*processRow, error) {
	rows := make(map[int]*processRow)
	if len(pids) == 0 {
		return rows, nil
	}
	targets := joinInts(pids)

	var lstartOut, commOut, cmdOut, cwdOut string
	var err1, err2, err3, err4 error
	var wg sync.WaitGroup
	wg.Add(4)
	go func() {
		defer wg.Done()
		lstartOut, err1 = runAllowExit1(ctx, "/bin/ps", "-ww", "-o", "pid=,ppid=,lstart=", "-p", targets)
	}()
	go func() {
		defer wg.Done()
		commOut, err2 = runAllowExit1(ctx, "/bin/ps", "-ww", "-o", "pid=,comm=", "-p", targets)
	}()
	go func() {
		defer wg.Done()
		cmdOut, err3 = runAllowExit1(ctx, "/bin/ps", "-ww", "-o", "pid=,command=", "-p", targets)
	}()
	go func() {
		defer wg.Done()
		cwdOut, err4 = runAllowExit1(ctx, "/usr/sbin/lsof", "-a", "-p", targets, "-d", "cwd", "-Fpn")
	}()
	wg.Wait()
	for _, err := range []error{err1, err2, err3, err4} {
		if err != nil {
			return nil, err
		}
	}

	parsePairs(lstartOut, func(pid int, rest string) {
		if m := reLstart.FindStringSubmatch(rest); len(m) == 3 {
			ppid, _ := strconv.Atoi(m[1])
			rows[pid] = &processRow{
				ppid:      ppid,
				startedAt: parseLstartTime(m[2]),
			}
		}
	})
	parsePairs(commOut, func(pid int, rest string) {
		if row, ok := rows[pid]; ok {
			row.name = filepath.Base(rest)
		}
	})
	parsePairs(cmdOut, func(pid int, rest string) {
		if row, ok := rows[pid]; ok {
			row.command = rest
		}
	})

	currentPID := 0
	for _, line := range strings.Split(cwdOut, "\n") {
		if strings.HasPrefix(line, "p") {
			currentPID, _ = strconv.Atoi(line[1:])
			continue
		}
		if strings.HasPrefix(line, "n") && currentPID > 0 {
			if row, ok := rows[currentPID]; ok {
				row.cwd = line[1:]
			}
		}
	}
	return rows, nil
}

func loadParentNames(ctx context.Context, pids []int) map[int]string {
	names := make(map[int]string)
	unique := uniquePositiveInts(pids)
	if len(unique) == 0 {
		return names
	}
	out, err := runAllowExit1(ctx, "ps", "-ww", "-o", "pid=,comm=", "-p", joinInts(unique))
	if err != nil {
		return names
	}
	parsePairs(out, func(pid int, rest string) {
		names[pid] = filepath.Base(rest)
	})
	return names
}

func parseSsEndpoint(text string) *endpoint {
	idx := strings.LastIndexByte(text, ':')
	if idx <= 0 {
		return nil
	}
	portText := text[idx+1:]
	if !reDigits.MatchString(portText) {
		return nil
	}
	port, err := strconv.Atoi(portText)
	if err != nil || port <= 0 {
		return nil
	}
	rawAddr := text[:idx]
	addr := reZoneStrip.ReplaceAllString(rawAddr, "")
	if addr == "" {
		addr = "*"
	}
	family := "IPv4"
	if strings.HasPrefix(addr, "[") || strings.Contains(addr, ":") {
		family = "IPv6"
	}
	return &endpoint{address: addr, port: port, family: family}
}

func collectPortBindingsLinux(ctx context.Context) ([]PortBinding, error) {
	out, err := runAllowExit1(ctx, "ss", "-H", "-tuapn")
	if err != nil {
		return nil, err
	}

	type ssSocket struct {
		protocol    string
		state       string
		port        int
		family      string
		address     string
		peer        *string
		pid         int
		processName string
		fd          string
	}
	var parsed []ssSocket

	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		tokens := strings.Fields(trimmed)
		if len(tokens) < 6 {
			continue
		}
		netid := strings.ToLower(tokens[0])
		ssState := strings.ToUpper(tokens[1])
		localTok := tokens[4]
		peerTok := tokens[5]
		protocol := "TCP"
		if strings.HasPrefix(netid, "udp") {
			protocol = "UDP"
		}
		local := parseSsEndpoint(localTok)
		peer := parseSsEndpoint(peerTok)

		var state, family, addr string
		var port int
		var peerDisplay *string

		if protocol == "UDP" {
			if local == nil {
				continue
			}
			state = "UDP"
			port = local.port
			family = local.family
			addr = local.address
		} else if ssState == "LISTEN" {
			if local == nil {
				continue
			}
			state = "LISTEN"
			port = local.port
			family = local.family
			addr = local.address
		} else if ssState == "ESTAB" {
			if peer == nil {
				continue
			}
			state = "ESTABLISHED"
			port = peer.port
			family = peer.family
			if local != nil {
				addr = fmt.Sprintf("%s:%d", local.address, local.port)
			} else {
				addr = localTok
			}
			p := peerTok
			peerDisplay = &p
		} else {
			continue
		}

		matches := reSsUserMatch.FindAllStringSubmatch(trimmed, -1)
		if len(matches) == 0 {
			parsed = append(parsed, ssSocket{
				protocol:    protocol,
				state:       state,
				port:        port,
				family:      family,
				address:     addr,
				peer:        peerDisplay,
				pid:         0,
				processName: "系统/受限",
				fd:          strconv.Itoa(len(parsed)),
			})
		} else {
			for _, m := range matches {
				pid, _ := strconv.Atoi(m[2])
				pName := m[1]
				if pName == "" {
					pName = "—"
				}
				fd := m[3]
				if fd == "" {
					fd = strconv.Itoa(len(parsed))
				}
				parsed = append(parsed, ssSocket{
					protocol:    protocol,
					state:       state,
					port:        port,
					family:      family,
					address:     addr,
					peer:        peerDisplay,
					pid:         pid,
					processName: pName,
					fd:          fd,
				})
			}
		}
	}

	var allPIDs []int
	for _, s := range parsed {
		if s.pid > 0 {
			allPIDs = append(allPIDs, s.pid)
		}
	}
	pids := uniquePositiveInts(allPIDs)
	procInfo := make(map[int]*processRow, len(pids))
	if len(pids) > 0 {
		for _, pid := range pids {
			procInfo[pid] = &processRow{}
		}
		targets := joinInts(pids)
		var lstartOut, commOut, cmdOut, userOut string
		var wg sync.WaitGroup
		wg.Add(4)
		go func() { defer wg.Done(); lstartOut, _ = runAllowExit1(ctx, "ps", "-ww", "-o", "pid=,ppid=,lstart=", "-p", targets) }()
		go func() { defer wg.Done(); commOut, _ = runAllowExit1(ctx, "ps", "-ww", "-o", "pid=,comm=", "-p", targets) }()
		go func() { defer wg.Done(); cmdOut, _ = runAllowExit1(ctx, "ps", "-ww", "-o", "pid=,command=", "-p", targets) }()
		go func() { defer wg.Done(); userOut, _ = runAllowExit1(ctx, "ps", "-ww", "-o", "pid=,user=", "-p", targets) }()
		wg.Wait()

		parsePairs(lstartOut, func(pid int, rest string) {
			if m := reLstart.FindStringSubmatch(rest); len(m) == 3 {
				if row, ok := procInfo[pid]; ok {
					row.ppid, _ = strconv.Atoi(m[1])
					row.startedAt = parseLstartTime(m[2])
				}
			}
		})
		parsePairs(commOut, func(pid int, rest string) {
			if row, ok := procInfo[pid]; ok {
				row.name = filepath.Base(rest)
			}
		})
		parsePairs(cmdOut, func(pid int, rest string) {
			if row, ok := procInfo[pid]; ok {
				row.command = rest
			}
		})
		parsePairs(userOut, func(pid int, rest string) {
			if row, ok := procInfo[pid]; ok {
				row.user = rest
			}
		})
		for _, pid := range pids {
			if link, err := os.Readlink(fmt.Sprintf("/proc/%d/cwd", pid)); err == nil {
				procInfo[pid].cwd = link
			}
		}
	}

	var parentPIDs []int
	for _, row := range procInfo {
		if row.ppid > 0 {
			parentPIDs = append(parentPIDs, row.ppid)
		}
	}
	parentNames := loadParentNames(ctx, parentPIDs)

	bindings := make([]PortBinding, 0, len(parsed))
	for _, item := range parsed {
		proc := procInfo[item.pid]
		name := item.processName
		if proc != nil && proc.name != "" {
			name = proc.name
		}
		var startedBy string
		if item.pid == 0 {
			startedBy = "systemd"
		} else if proc == nil {
			startedBy = "未知"
		} else if proc.ppid == 1 {
			startedBy = "systemd"
		} else if pn, ok := parentNames[proc.ppid]; ok {
			startedBy = pn
		} else {
			startedBy = fmt.Sprintf("PID %d", proc.ppid)
		}
		userVal := "—"
		if proc != nil && proc.user != "" {
			userVal = proc.user
		} else if item.pid == 0 {
			userVal = "root"
		}
		cmdVal, cwdVal := "", ""
		var startedAt int64
		if proc != nil {
			cmdVal = proc.command
			cwdVal = proc.cwd
			startedAt = proc.startedAt
		}
		bindings = append(bindings, PortBinding{
			Key:         fmt.Sprintf("%s#%d#%d#%s#%s", name, item.pid, item.port, item.family, item.fd),
			Port:        item.port,
			Protocol:    item.protocol,
			Family:      item.family,
			Address:     item.address,
			Peer:        item.peer,
			State:       item.state,
			PID:         item.pid,
			ProcessName: name,
			User:        userVal,
			StartedBy:   startedBy,
			Command:     cmdVal,
			Cwd:         cwdVal,
			StartedAt:   startedAt,
		})
	}
	return bindings, nil
}

// CollectPortBindings returns all active TCP/UDP socket bindings on this host.
func CollectPortBindings(ctx context.Context) ([]PortBinding, error) {
	if runtime.GOOS == "linux" {
		return collectPortBindingsLinux(ctx)
	}
	out, err := runAllowExit1(ctx, "/usr/sbin/lsof", "-nP", "-iTCP", "-iUDP", "-FpcLnPTt")
	if err != nil {
		return nil, err
	}
	sockets := parseLsof(out)
	var rawPIDs []int
	for _, s := range sockets {
		rawPIDs = append(rawPIDs, s.pid)
	}
	pids := uniquePositiveInts(rawPIDs)
	procs, err := loadProcessRowsDarwin(ctx, pids)
	if err != nil {
		return nil, err
	}
	var parentPIDs []int
	for _, p := range procs {
		if p.ppid > 0 {
			parentPIDs = append(parentPIDs, p.ppid)
		}
	}
	parentNames := loadParentNames(ctx, parentPIDs)

	bindings := make([]PortBinding, 0, len(sockets))
	for _, row := range sockets {
		resolved := resolveSocket(row)
		if resolved == nil {
			continue
		}
		proc := procs[row.pid]
		processName := row.processName
		if proc != nil && proc.name != "" {
			processName = proc.name
		}
		var startedBy string
		if proc == nil {
			startedBy = "未知"
		} else if proc.ppid == 1 {
			startedBy = "launchd"
		} else if pn, ok := parentNames[proc.ppid]; ok {
			startedBy = pn
		} else {
			startedBy = fmt.Sprintf("PID %d", proc.ppid)
		}
		cmdVal := row.processName
		cwdVal := ""
		var startedAt int64
		if proc != nil {
			cmdVal = proc.command
			cwdVal = proc.cwd
			startedAt = proc.startedAt
		}
		bindings = append(bindings, PortBinding{
			Key:         fmt.Sprintf("%s#%d#%d#%s#%s", processName, row.pid, resolved.port, resolved.family, row.fd),
			Port:        resolved.port,
			Protocol:    row.protocol,
			Family:      resolved.family,
			Address:     resolved.address,
			Peer:        resolved.peer,
			State:       resolved.state,
			PID:         row.pid,
			ProcessName: processName,
			User:        row.user,
			StartedBy:   startedBy,
			Command:     cmdVal,
			Cwd:         cwdVal,
			StartedAt:   startedAt,
		})
	}
	return bindings, nil
}

func KillPortProcesses(ctx context.Context, port int, pids []int) ([]KillPortProcessResult, error) {
	bindings, err := CollectPortBindings(ctx)
	if err != nil {
		return nil, err
	}
	holders := make(map[int]string)
	for _, b := range bindings {
		if b.Port == port {
			holders[b.PID] = b.ProcessName
		}
	}

	selfPID := os.Getpid()
	results := make([]KillPortProcessResult, 0, len(pids))
	for _, pid := range pids {
		name, ok := holders[pid]
		if !ok {
			results = append(results, KillPortProcessResult{
				PID:       pid,
				Succeeded: false,
				Message:   fmt.Sprintf("PID %d 当前没有占用端口 %d，已跳过", pid, port),
			})
			continue
		}
		if pid == selfPID {
			results = append(results, KillPortProcessResult{
				PID:       pid,
				Succeeded: false,
				Message:   fmt.Sprintf("PID %d 是服务自身，已跳过", pid),
			})
			continue
		}
		if err := syscall.Kill(pid, syscall.SIGTERM); err != nil {
			results = append(results, KillPortProcessResult{
				PID:       pid,
				Succeeded: false,
				Message:   err.Error(),
			})
			continue
		}
		results = append(results, KillPortProcessResult{
			PID:       pid,
			Succeeded: true,
			Message:   fmt.Sprintf("已向 %s（PID %d）发送 SIGTERM", name, pid),
		})
	}
	return results, nil
}

func uniquePositiveInts(in []int) []int {
	seen := make(map[int]bool, len(in))
	out := make([]int, 0, len(in))
	for _, v := range in {
		if v > 0 && !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}

func joinInts(in []int) string {
	parts := make([]string, len(in))
	for i, v := range in {
		parts[i] = strconv.Itoa(v)
	}
	return strings.Join(parts, ",")
}

// RegisterRoutes mounts GET /api/ports/bindings and POST /api/ports/processes/kill.
func RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/ports/bindings", func(w http.ResponseWriter, r *http.Request) {
		bindings, err := CollectPortBindings(r.Context())
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"bindings": bindings})
	})

	mux.HandleFunc("POST /api/ports/processes/kill", func(w http.ResponseWriter, r *http.Request) {
		var body KillPortProcessesBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Port <= 0 {
			httpx.WriteError(w, httpx.BadRequest("port 必须是正整数"))
			return
		}
		if len(body.PIDs) < 1 || len(body.PIDs) > 64 {
			httpx.WriteError(w, httpx.BadRequest("pids 数量必须在 1 到 64 之间"))
			return
		}
		for _, pid := range body.PIDs {
			if pid < 1 || pid > 999999 {
				httpx.WriteError(w, httpx.BadRequest("pids 包含非法 PID"))
				return
			}
		}
		results, err := KillPortProcesses(r.Context(), body.Port, body.PIDs)
		if err != nil {
			httpx.WriteJSON(w, http.StatusBadRequest, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"results": results})
	})
}
