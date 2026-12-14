package processes

import (
	"context"
	"net/http"
	"os/user"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/domain/dashboard"
	"hostdeck/server/internal/httpx"
)

const (
	processTTL = 1500 * time.Millisecond
	threadTTL  = 5 * time.Second
	portTTL    = 5 * time.Second
)

type ProcessEntry struct {
	PID         int     `json:"pid"`
	PPID        int     `json:"ppid"`
	Name        string  `json:"name"`
	Command     string  `json:"command"`
	Path        string  `json:"path"`
	User        string  `json:"user"`
	State       string  `json:"state"`
	Kind        string  `json:"kind"`
	CPU         float64 `json:"cpu"`
	MemoryBytes float64 `json:"memoryBytes"`
	Threads     *int    `json:"threads"`
	Ports       []int   `json:"ports"`
	StartedAt   int64   `json:"startedAt"`
}

type ProcessListResponse struct {
	Processes   []ProcessEntry            `json:"processes"`
	Overview    dashboard.MachineOverview `json:"overview"`
	CurrentUser string                    `json:"currentUser"`
}

type KillProcessesBody struct {
	PIDs  []int `json:"pids"`
	Force bool  `json:"force"`
}

var (
	rePsLine      = regexp.MustCompile(`^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$`)
	reLinuxPsLine = regexp.MustCompile(`^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)(?:\s+(.*))?$`)
	reCommLine    = regexp.MustCompile(`^\s*(\d+)\s+(.+)$`)
	reHelper      = regexp.MustCompile(`Helper`)

	stateByLetter = map[byte]string{
		'R': "running",
		'I': "idle",
		'T': "stopped",
		'Z': "zombie",
	}

	cacheMu sync.Mutex
	cache   = make(map[string]cacheItem)
)

type cacheItem struct {
	at    time.Time
	value any
}

func cached[T any](key string, ttl time.Duration, load func() (T, error)) (T, error) {
	cacheMu.Lock()
	if hit, ok := cache[key]; ok && time.Since(hit.at) < ttl {
		cacheMu.Unlock()
		return hit.value.(T), nil
	}
	cacheMu.Unlock()

	val, err := load()
	if err != nil {
		return val, err
	}
	cacheMu.Lock()
	cache[key] = cacheItem{at: time.Now(), value: val}
	cacheMu.Unlock()
	return val, nil
}

func stateOf(stat string) string {
	if len(stat) == 0 {
		return "sleeping"
	}
	c := strings.ToUpper(stat[:1])[0]
	if s, ok := stateByLetter[c]; ok {
		return s
	}
	return "sleeping"
}

func kindOf(executable, name string, ppid, pid int) string {
	if runtime.GOOS == "linux" {
		if pid == 2 || ppid == 2 {
			return "kernel"
		}
		if ppid == 1 {
			return "daemon"
		}
		return "service"
	}
	if name == "kernel_task" || strings.HasPrefix(executable, "/System/Library/Kernels/") {
		return "kernel"
	}
	if reHelper.MatchString(name) {
		return "helper"
	}
	if strings.HasPrefix(executable, "/Applications/") || strings.HasPrefix(executable, "/System/Applications/") {
		return "app"
	}
	if strings.HasPrefix(executable, "/opt/homebrew/") || strings.HasPrefix(executable, "/usr/local/") {
		return "service"
	}
	if ppid == 1 {
		return "daemon"
	}
	return "service"
}

// ParseElapsed parses ps etime formats like "07-23:42:14", "03:42:14", or "42:14".
func ParseElapsed(text string) int64 {
	var days int64
	timeText := text
	if idx := strings.IndexByte(text, '-'); idx >= 0 {
		d, err := strconv.ParseInt(text[:idx], 10, 64)
		if err == nil {
			days = d
		}
		timeText = text[idx+1:]
	}
	parts := strings.Split(timeText, ":")
	if len(parts) < 2 {
		return 0
	}
	var secs int64
	for _, p := range parts {
		v, err := strconv.ParseInt(p, 10, 64)
		if err != nil {
			return 0
		}
		secs = secs*60 + v
	}
	return days*86400 + secs
}

func collectThreadCounts(ctx context.Context) (map[int]int, error) {
	return cached("process-threads", threadTTL, func() (map[int]int, error) {
		res, err := cli.Run(ctx, 10*time.Second, "/bin/ps", "-axM", "-o", "pid=")
		if err != nil {
			return nil, err
		}
		counts := make(map[int]int)
		for _, line := range strings.Split(res.Stdout, "\n") {
			tokens := strings.Fields(line)
			if len(tokens) == 0 {
				continue
			}
			pid, err := strconv.Atoi(tokens[len(tokens)-1])
			if err != nil || pid <= 0 {
				continue
			}
			counts[pid]++
		}
		return counts, nil
	})
}

func collectPortsByPID(ctx context.Context) (map[int][]int, error) {
	return cached("process-ports", portTTL, func() (map[int][]int, error) {
		listening, err := dashboard.CollectListeningPorts(ctx)
		if err != nil {
			return nil, err
		}
		res := make(map[int][]int)
		for _, item := range listening {
			if item.PID <= 0 {
				continue
			}
			res[item.PID] = append(res[item.PID], item.Port)
		}
		return res, nil
	})
}

func CollectProcesses(ctx context.Context) ([]ProcessEntry, error) {
	return cached("processes", processTTL, func() ([]ProcessEntry, error) {
		nowSec := time.Now().Unix()

		if runtime.GOOS == "linux" {
			var psOut, commOut string
			var ports map[int][]int
			var psErr, commErr, portErr error
			var wg sync.WaitGroup
			wg.Add(3)
			go func() {
				defer wg.Done()
				r, err := cli.Run(ctx, 10*time.Second, "ps", "-eo", "pid=,ppid=,user=,pcpu=,rss=,stat=,etime=,nlwp=,args=")
				psOut, psErr = r.Stdout, err
			}()
			go func() {
				defer wg.Done()
				r, err := cli.Run(ctx, 10*time.Second, "ps", "-eo", "pid=,comm=")
				commOut, commErr = r.Stdout, err
			}()
			go func() {
				defer wg.Done()
				ports, portErr = collectPortsByPID(ctx)
			}()
			wg.Wait()
			if psErr != nil {
				return nil, psErr
			}
			if commErr != nil {
				return nil, commErr
			}
			if portErr != nil {
				return nil, portErr
			}

			executables := make(map[int]string)
			for _, line := range strings.Split(commOut, "\n") {
				if m := reCommLine.FindStringSubmatch(line); len(m) == 3 {
					pid, _ := strconv.Atoi(m[1])
					executables[pid] = strings.TrimSpace(m[2])
				}
			}
			entries := make([]ProcessEntry, 0)
			for _, line := range strings.Split(psOut, "\n") {
				m := reLinuxPsLine.FindStringSubmatch(line)
				if len(m) < 9 {
					continue
				}
				pid, _ := strconv.Atoi(m[1])
				ppid, _ := strconv.Atoi(m[2])
				userName := m[3]
				cpuPct, _ := strconv.ParseFloat(m[4], 64)
				rssKB, _ := strconv.ParseFloat(m[5], 64)
				statStr := m[6]
				elapsedStr := m[7]
				nlwp, _ := strconv.Atoi(m[8])
				command := ""
				if len(m) >= 10 {
					command = strings.TrimSpace(m[9])
				}
				executable := executables[pid]
				if executable == "" {
					if f := strings.Fields(command); len(f) > 0 {
						executable = f[0]
					}
				}
				name := filepath.Base(executable)
				if name == "" || name == "." {
					if executable != "" {
						name = executable
					} else {
						name = command
					}
				}
				cmdVal := command
				if cmdVal == "" {
					cmdVal = executable
				}
				var threadsPtr *int
				if nlwp > 0 {
					t := nlwp
					threadsPtr = &t
				}
				pList := []int{}
				if lp := ports[pid]; len(lp) > 0 {
					pList = append([]int(nil), lp...)
					sort.Ints(pList)
				}
				entries = append(entries, ProcessEntry{
					PID:         pid,
					PPID:        ppid,
					Name:        name,
					Command:     cmdVal,
					Path:        executable,
					User:        userName,
					State:       stateOf(statStr),
					Kind:        kindOf(executable, name, ppid, pid),
					CPU:         cpuPct,
					MemoryBytes: rssKB * 1024,
					Threads:     threadsPtr,
					Ports:       pList,
					StartedAt:   nowSec - ParseElapsed(elapsedStr),
				})
			}
			sort.Slice(entries, func(i, j int) bool { return entries[i].CPU > entries[j].CPU })
			return entries, nil
		}

		var psOut, commOut string
		var threads map[int]int
		var ports map[int][]int
		var psErr, commErr, threadErr, portErr error
		var wg sync.WaitGroup
		wg.Add(4)
		go func() {
			defer wg.Done()
			r, err := cli.Run(ctx, 10*time.Second, "/bin/ps", "-axo", "pid=,ppid=,user=,pcpu=,rss=,stat=,etime=,args=")
			psOut, psErr = r.Stdout, err
		}()
		go func() {
			defer wg.Done()
			r, err := cli.Run(ctx, 10*time.Second, "/bin/ps", "-axo", "pid=,comm=")
			commOut, commErr = r.Stdout, err
		}()
		go func() {
			defer wg.Done()
			threads, threadErr = collectThreadCounts(ctx)
		}()
		go func() {
			defer wg.Done()
			ports, portErr = collectPortsByPID(ctx)
		}()
		wg.Wait()
		if psErr != nil {
			return nil, psErr
		}
		if commErr != nil {
			return nil, commErr
		}
		if threadErr != nil {
			return nil, threadErr
		}
		if portErr != nil {
			return nil, portErr
		}

		executables := make(map[int]string)
		for _, line := range strings.Split(commOut, "\n") {
			if m := reCommLine.FindStringSubmatch(line); len(m) == 3 {
				pid, _ := strconv.Atoi(m[1])
				executables[pid] = strings.TrimSpace(m[2])
			}
		}

		entries := make([]ProcessEntry, 0)
		for _, line := range strings.Split(psOut, "\n") {
			m := rePsLine.FindStringSubmatch(line)
			if len(m) < 8 {
				continue
			}
			pid, _ := strconv.Atoi(m[1])
			ppid, _ := strconv.Atoi(m[2])
			userName := m[3]
			cpuPct, _ := strconv.ParseFloat(m[4], 64)
			rssKB, _ := strconv.ParseFloat(m[5], 64)
			statStr := m[6]
			elapsedStr := m[7]
			command := ""
			if len(m) >= 9 {
				command = strings.TrimSpace(m[8])
			}
			executable := executables[pid]
			if executable == "" {
				if f := strings.Fields(command); len(f) > 0 {
					executable = f[0]
				}
			}
			name := filepath.Base(executable)
			if name == "" || name == "." {
				if executable != "" {
					name = executable
				} else {
					name = command
				}
			}
			cmdVal := command
			if cmdVal == "" {
				cmdVal = executable
			}
			var threadsPtr *int
			if tc, ok := threads[pid]; ok {
				t := tc
				threadsPtr = &t
			}
			pList := []int{}
			if lp := ports[pid]; len(lp) > 0 {
				pList = append([]int(nil), lp...)
				sort.Ints(pList)
			}
			entries = append(entries, ProcessEntry{
				PID:         pid,
				PPID:        ppid,
				Name:        name,
				Command:     cmdVal,
				Path:        executable,
				User:        userName,
				State:       stateOf(statStr),
				Kind:        kindOf(executable, name, ppid, pid),
				CPU:         cpuPct,
				MemoryBytes: rssKB * 1024,
				Threads:     threadsPtr,
				Ports:       pList,
				StartedAt:   nowSec - ParseElapsed(elapsedStr),
			})
		}
		sort.Slice(entries, func(i, j int) bool { return entries[i].CPU > entries[j].CPU })
		return entries, nil
	})
}

func currentUsername() string {
	if u, err := user.Current(); err == nil && u.Username != "" {
		return u.Username
	}
	return ""
}

// RegisterRoutes mounts GET /api/processes and POST /api/processes/kill.
func RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/processes", func(w http.ResponseWriter, r *http.Request) {
		var (
			procs    []ProcessEntry
			overview dashboard.MachineOverview
			procErr  error
			overErr  error
		)
		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); procs, procErr = CollectProcesses(r.Context()) }()
		go func() { defer wg.Done(); overview, overErr = dashboard.CollectMachineOverview(r.Context()) }()
		wg.Wait()

		if procErr != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: procErr.Error()})
			return
		}
		if overErr != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: overErr.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, ProcessListResponse{
			Processes:   procs,
			Overview:    overview,
			CurrentUser: currentUsername(),
		})
	})

	mux.HandleFunc("POST /api/processes/kill", func(w http.ResponseWriter, r *http.Request) {
		var body KillProcessesBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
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
		httpx.WriteJSON(w, http.StatusOK, cli.KillProcesses(body.PIDs, body.Force))
	})
}
