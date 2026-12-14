package systemservices

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

const systemdShowProperties = "Id,LoadState,ActiveState,SubState,UnitFileState,MainPID,ExecMainStatus,ExecStart,WorkingDirectory,FragmentPath,Environment,Restart,Type"

func runSystemctl(ctx context.Context, args ...string) (string, error) {
	bin := "systemctl"
	if _, err := os.Stat("/usr/bin/systemctl"); err == nil {
		bin = "/usr/bin/systemctl"
	}
	res, err := cli.Run(ctx, 15*time.Second, bin, args...)
	if err != nil {
		return "", err
	}
	return res.Stdout, nil
}

func runJournalctl(ctx context.Context, args ...string) (string, error) {
	bin := "journalctl"
	if _, err := os.Stat("/usr/bin/journalctl"); err == nil {
		bin = "/usr/bin/journalctl"
	}
	res, err := cli.Run(ctx, 15*time.Second, bin, args...)
	if err != nil {
		return "", err
	}
	return res.Stdout, nil
}

func isRootUser() bool {
	return os.Getuid() == 0
}

func parseEnvironmentLine(raw string) map[string]string {
	env := make(map[string]string)
	for _, tok := range strings.Fields(raw) {
		if eq := strings.IndexByte(tok, '='); eq > 0 {
			env[tok[:eq]] = tok[eq+1:]
		}
	}
	return env
}

func parseExecStart(raw string) (string, []string) {
	var program string
	if idx := strings.Index(raw, "path="); idx >= 0 {
		rest := raw[idx+5:]
		end := strings.IndexAny(rest, "; \t\n}")
		if end >= 0 {
			program = rest[:end]
		} else {
			program = rest
		}
	}
	args := []string{}
	if idx := strings.Index(raw, "argv[]="); idx >= 0 {
		rest := raw[idx+7:]
		end := strings.IndexAny(rest, ";\n}")
		if end >= 0 {
			rest = rest[:end]
		}
		args = strings.Fields(strings.TrimSpace(rest))
	}
	if program == "" && len(args) > 0 {
		program = args[0]
	}
	return program, args
}

func mapSystemdState(activeState, unitFileState string) string {
	if activeState == "active" || activeState == "activating" {
		return "running"
	}
	if activeState == "failed" {
		return "failed"
	}
	if unitFileState == "disabled" || unitFileState == "masked" {
		return "disabled"
	}
	return "stopped"
}

func collectSystemdUnitNames(ctx context.Context, domain string) []string {
	var prefix []string
	if domain == "user" {
		prefix = []string{"--user"}
	}
	names := make(map[string]struct{})
	if out, err := runSystemctl(ctx, append(append([]string{}, prefix...), "list-unit-files", "--type=service", "--no-pager", "--no-legend")...); err == nil {
		for _, line := range strings.Split(out, "\n") {
			fields := strings.Fields(line)
			if len(fields) > 0 && strings.HasSuffix(fields[0], ".service") && !strings.Contains(fields[0], "@") {
				names[fields[0]] = struct{}{}
			}
		}
	}
	if out, err := runSystemctl(ctx, append(append([]string{}, prefix...), "list-units", "--type=service", "--all", "--no-pager", "--no-legend")...); err == nil {
		for _, line := range strings.Split(out, "\n") {
			cleaned := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), "●"))
			fields := strings.Fields(cleaned)
			if len(fields) > 0 && strings.HasSuffix(fields[0], ".service") {
				names[fields[0]] = struct{}{}
			}
		}
	}
	out := make([]string, 0, len(names))
	for n := range names {
		out = append(out, n)
	}
	return out
}

func parseShowBlocks(raw string) []map[string]string {
	var blocks []map[string]string
	cur := make(map[string]string)
	for _, line := range strings.Split(raw, "\n") {
		if strings.TrimSpace(line) == "" {
			if len(cur) > 0 {
				blocks = append(blocks, cur)
				cur = make(map[string]string)
			}
			continue
		}
		if eq := strings.IndexByte(line, '='); eq > 0 {
			cur[line[:eq]] = line[eq+1:]
		}
	}
	if len(cur) > 0 {
		blocks = append(blocks, cur)
	}
	return blocks
}

func listSystemdServices(ctx context.Context, startTimes map[int]int64, portsByPID map[int][]int) ServicesResponse {
	services := []SystemService{}
	skipped := []SkippedPlist{}

	loadDomain := func(domain string, units []string) {
		const chunkSize = 80
		for i := 0; i < len(units); i += chunkSize {
			end := i + chunkSize
			if end > len(units) {
				end = len(units)
			}
			var args []string
			if domain == "user" {
				args = append(args, "--user")
			}
			args = append(args, "show")
			args = append(args, units[i:end]...)
			args = append(args, "--property="+systemdShowProperties)
			out, err := runSystemctl(ctx, args...)
			if err != nil {
				skipped = append(skipped, SkippedPlist{Path: "systemd:" + domain, Reason: err.Error()})
				continue
			}
			for _, block := range parseShowBlocks(out) {
				id := block["Id"]
				if id == "" {
					continue
				}
				label := strings.TrimSuffix(id, ".service")
				fragmentPath := block["FragmentPath"]
				loadState := block["LoadState"]
				activeState := block["ActiveState"]
				unitFileState := block["UnitFileState"]

				isCustomPath := strings.HasPrefix(fragmentPath, "/etc/systemd/") || strings.Contains(fragmentPath, "/.config/systemd/")
				if !isCustomPath && activeState != "active" && activeState != "failed" && unitFileState != "enabled" {
					continue
				}

				var pidPtr *int
				if p, err := strconv.Atoi(block["MainPID"]); err == nil && p > 0 {
					pidPtr = &p
				}
				var exitPtr *int
				if block["ExecMainStatus"] != "" {
					if code, err := strconv.Atoi(block["ExecMainStatus"]); err == nil {
						exitPtr = &code
					}
				}
				var startedAt *int64
				listeningPorts := []int{}
				if pidPtr != nil {
					if st, ok := startTimes[*pidPtr]; ok {
						v := st
						startedAt = &v
					}
					if lp, ok := portsByPID[*pidPtr]; ok {
						listeningPorts = lp
					}
				}
				program, execArgs := parseExecStart(block["ExecStart"])
				restart := strings.ToLower(block["Restart"])
				disabled := unitFileState == "disabled" || unitFileState == "masked"

				filePath := fragmentPath
				if filePath == "" {
					filePath = id
				}
				exists := false
				unitText := ""
				if fragmentPath != "" {
					if _, err := os.Stat(fragmentPath); err == nil {
						exists = true
						if b, err := os.ReadFile(fragmentPath); err == nil {
							unitText = string(b)
						}
					}
				}
				var wdPtr, typePtr *string
				if wd := block["WorkingDirectory"]; wd != "" {
					wdPtr = &wd
				}
				if tp := block["Type"]; tp != "" {
					typePtr = &tp
				}

				services = append(services, SystemService{
					Label:            label,
					Domain:           domain,
					FilePath:         filePath,
					Exists:           exists,
					Loaded:           loadState == "loaded",
					Disabled:         disabled,
					State:            mapSystemdState(activeState, unitFileState),
					PID:              pidPtr,
					LastExitCode:     exitPtr,
					StartedAt:        startedAt,
					Program:          program,
					Args:             execArgs,
					RunAtLoad:        unitFileState == "enabled",
					KeepAlive:        restart == "always" || restart == "on-failure",
					WorkingDirectory: wdPtr,
					Environment:      parseEnvironmentLine(block["Environment"]),
					ProcessType:      typePtr,
					RequiresRoot:     domain == "system" && !isRootUser(),
					ListeningPorts:   listeningPorts,
					Plist:            unitText,
				})
			}
		}
	}

	loadDomain("system", collectSystemdUnitNames(ctx, "system"))
	loadDomain("user", collectSystemdUnitNames(ctx, "user"))

	isCustom := func(fp string) int {
		if strings.HasPrefix(fp, "/etc/systemd/") || strings.Contains(fp, "/.config/systemd/") {
			return 0
		}
		return 1
	}
	sort.Slice(services, func(i, j int) bool {
		ci, cj := isCustom(services[i].FilePath), isCustom(services[j].FilePath)
		if ci != cj {
			return ci < cj
		}
		return services[i].Label < services[j].Label
	})
	return ServicesResponse{Services: services, Skipped: skipped}
}

func readSystemdServiceLogs(ctx context.Context, target ServiceTarget, stream string, lines int) (ServiceLogsResponse, error) {
	unitName := target.Label + ".service"
	var args []string
	if target.Domain == "user" {
		args = append(args, "--user")
	}
	args = append(args, "-u", unitName, "-n", strconv.Itoa(lines), "--no-pager", "-o", "short-iso")
	content, err := runJournalctl(ctx, args...)
	if err != nil {
		return ServiceLogsResponse{}, httpx.Internal("读取 journald 日志失败：" + err.Error())
	}
	now := time.Now().Unix()
	p := "journald:" + unitName
	return ServiceLogsResponse{
		Label:     target.Label,
		Domain:    target.Domain,
		Stream:    stream,
		Path:      &p,
		Exists:    true,
		Size:      int64(len(content)),
		Modified:  &now,
		Truncated: false,
		Content:   content,
	}, nil
}

func actOnSystemdService(ctx context.Context, action string, target ServiceTarget) (string, error) {
	if action == "reveal" {
		return "", httpx.BadRequest("Linux 无桌面访达，不支持定位服务文件")
	}
	if target.Domain != "user" && !isRootUser() {
		return "", httpx.Forbidden(fmt.Sprintf("%s 是系统级 systemd 服务，当前进程以普通用户运行，无权限执行修改操作。", target.Label))
	}
	unit := target.Label + ".service"
	var prefix []string
	if target.Domain == "user" {
		prefix = []string{"--user"}
	}
	run := func(extra ...string) error {
		_, err := runSystemctl(ctx, append(append([]string{}, prefix...), extra...)...)
		return err
	}
	switch action {
	case "start":
		if err := run("start", unit); err != nil {
			return "", err
		}
		return "已启动 " + target.Label, nil
	case "stop":
		if err := run("stop", unit); err != nil {
			return "", err
		}
		return "已停止 " + target.Label, nil
	case "restart":
		if err := run("restart", unit); err != nil {
			return "", err
		}
		return "已重启 " + target.Label, nil
	case "load":
		if err := run("daemon-reload"); err != nil {
			return "", err
		}
		if err := run("start", unit); err != nil {
			return "", err
		}
		return "已重载并启动 " + target.Label, nil
	case "enable":
		if err := run("enable", unit); err != nil {
			return "", err
		}
		return "已启用 " + target.Label, nil
	case "disable":
		if err := run("disable", unit); err != nil {
			return "", err
		}
		return "已禁用 " + target.Label, nil
	case "unload", "trash":
		home, _ := os.UserHomeDir()
		userUnitFile := filepath.Join(home, ".config/systemd/user", unit)
		if _, err := os.Stat(userUnitFile); err != nil {
			return "", httpx.NotFound("找不到用户单元文件：" + userUnitFile)
		}
		if action == "unload" {
			_ = run("stop", unit)
			_ = run("disable", unit)
		}
		msg, err := cli.MoveToTrash(userUnitFile, "")
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("已处理 %s：%s", target.Label, msg), nil
	default:
		return "", httpx.BadRequest("未知的系统服务动作：" + action)
	}
}
