package traffic

import (
	"bytes"
	"context"
	"errors"
	"os/exec"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

type ProcessDetails struct {
	PID        int
	ParentPID  int
	Command    string
	ParentName string
}

type ProcessTraffic struct {
	PID      int
	Name     string
	BytesIn  int64
	BytesOut int64
}

var (
	rePsLine    = regexp.MustCompile(`^(\d+)\s+(\d+)\s+(.+)$`)
	reLocalPort = regexp.MustCompile(`:(\d+)(?:\s|$|->)`)
)

func parsePsOutput(output string) map[int]ProcessDetails {
	type rawRec struct {
		parentPID int
		command   string
	}
	commands := make(map[int]rawRec)
	for _, line := range strings.Split(output, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		m := rePsLine.FindStringSubmatch(trimmed)
		if len(m) != 4 {
			continue
		}
		pid, err1 := strconv.Atoi(m[1])
		ppid, err2 := strconv.Atoi(m[2])
		if err1 != nil || err2 != nil {
			continue
		}
		commands[pid] = rawRec{
			parentPID: ppid,
			command:   strings.TrimSpace(m[3]),
		}
	}
	result := make(map[int]ProcessDetails, len(commands))
	for pid, rec := range commands {
		parentName := ""
		if p, ok := commands[rec.parentPID]; ok {
			parentName = processName(p.command)
		}
		result[pid] = ProcessDetails{
			PID:        pid,
			ParentPID:  rec.parentPID,
			Command:    rec.command,
			ParentName: parentName,
		}
	}
	return result
}

func snapshotProcesses(ctx context.Context) (map[int]ProcessDetails, error) {
	cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cctx, "/bin/ps", "-axo", "pid,ppid,command")
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	return parsePsOutput(stdout.String()), nil
}

func parseNettopLine(line string) (ProcessTraffic, bool) {
	tokens := strings.Fields(line)
	if len(tokens) < 3 {
		return ProcessTraffic{}, false
	}
	bytesOut, err1 := strconv.ParseInt(tokens[len(tokens)-1], 10, 64)
	bytesIn, err2 := strconv.ParseInt(tokens[len(tokens)-2], 10, 64)
	if err1 != nil || err2 != nil {
		return ProcessTraffic{}, false
	}
	identifier := strings.Join(tokens[:len(tokens)-2], " ")
	sep := strings.LastIndex(identifier, ".")
	if sep <= 0 {
		return ProcessTraffic{}, false
	}
	pid, err := strconv.Atoi(identifier[sep+1:])
	if err != nil || pid <= 0 {
		return ProcessTraffic{}, false
	}
	return ProcessTraffic{
		PID:      pid,
		Name:     identifier[:sep],
		BytesIn:  bytesIn,
		BytesOut: bytesOut,
	}, true
}

func parseNettopOutput(output string) []ProcessTraffic {
	var out []ProcessTraffic
	for _, line := range strings.Split(output, "\n") {
		if item, ok := parseNettopLine(line); ok {
			out = append(out, item)
		}
	}
	return out
}

func snapshotTraffic(ctx context.Context) ([]ProcessTraffic, error) {
	cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cctx, "/usr/bin/nettop", "-l", "1", "-P", "-x", "-J", "bytes_in,bytes_out", "-n")
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	return parseNettopOutput(stdout.String()), nil
}

func parseLocalPort(name string) (int, bool) {
	m := reLocalPort.FindStringSubmatch(name)
	if len(m) != 2 {
		return 0, false
	}
	port, err := strconv.Atoi(m[1])
	if err != nil || port <= 0 {
		return 0, false
	}
	return port, true
}

func parseLsofOutput(output string) map[int][]int {
	lines := strings.Split(output, "\n")
	if len(lines) <= 1 {
		return map[int][]int{}
	}
	sets := make(map[int]map[int]struct{})
	for _, line := range lines[1:] {
		cols := strings.Fields(line)
		if len(cols) < 9 {
			continue
		}
		pid, err := strconv.Atoi(cols[1])
		if err != nil || pid <= 0 {
			continue
		}
		name := strings.Join(cols[8:], " ")
		port, ok := parseLocalPort(name)
		if !ok {
			continue
		}
		s := sets[pid]
		if s == nil {
			s = make(map[int]struct{})
			sets[pid] = s
		}
		s[port] = struct{}{}
	}
	result := make(map[int][]int, len(sets))
	for pid, s := range sets {
		ports := make([]int, 0, len(s))
		for p := range s {
			ports = append(ports, p)
		}
		sort.Ints(ports)
		result[pid] = ports
	}
	return result
}

func runPortCommand(ctx context.Context, pids []int) (string, error) {
	cctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	parts := make([]string, len(pids))
	for i, pid := range pids {
		parts[i] = strconv.Itoa(pid)
	}
	cmd := exec.CommandContext(cctx, "/usr/sbin/lsof", "-nP", "-iTCP", "-a", "-p", strings.Join(parts, ","))
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if err != nil {
		if errors.Is(cctx.Err(), context.DeadlineExceeded) {
			return "", errors.New("端口采集超时")
		}
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) && exitErr.ExitCode() == 1 && stderr.Len() == 0 {
			return stdout.String(), nil
		}
		return "", errors.New("端口采集失败")
	}
	return stdout.String(), nil
}

func snapshotPorts(ctx context.Context, pids []int, onProgress func(done, total int)) (map[int][]int, error) {
	seen := make(map[int]struct{}, len(pids))
	targets := make([]int, 0, len(pids))
	for _, pid := range pids {
		if pid <= 0 {
			continue
		}
		if _, ok := seen[pid]; ok {
			continue
		}
		seen[pid] = struct{}{}
		targets = append(targets, pid)
	}
	result := make(map[int][]int)
	if len(targets) == 0 {
		return result, nil
	}
	const batchSize = 128
	for offset := 0; offset < len(targets); offset += batchSize {
		end := offset + batchSize
		if end > len(targets) {
			end = len(targets)
		}
		output, err := runPortCommand(ctx, targets[offset:end])
		if err != nil {
			return nil, err
		}
		for pid, ports := range parseLsofOutput(output) {
			result[pid] = ports
		}
		if onProgress != nil {
			onProgress(end, len(targets))
		}
	}
	return result, nil
}
