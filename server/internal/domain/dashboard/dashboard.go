package dashboard

import (
	"context"
	"math"
	"net"
	"net/http"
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
)

const OverviewRefreshIntervalSeconds = 3

type SystemInfo struct {
	Hostname      string `json:"hostname"`
	Model         string `json:"model"`
	Chip          string `json:"chip"`
	OSVersion     string `json:"osVersion"`
	UptimeSeconds int64  `json:"uptimeSeconds"`
	UserCount     int    `json:"userCount"`
}

type CpuInfo struct {
	LoadAverage []float64 `json:"loadAverage"`
	CoreCount   int       `json:"coreCount"`
	CoreUsage   []float64 `json:"coreUsage"`
}

type MemoryInfo struct {
	Total      float64 `json:"total"`
	Used       float64 `json:"used"`
	Wired      float64 `json:"wired"`
	Compressed float64 `json:"compressed"`
	Free       float64 `json:"free"`
	SwapTotal  float64 `json:"swapTotal"`
	SwapUsed   float64 `json:"swapUsed"`
}

type DiskVolume struct {
	Name  string  `json:"name"`
	Mount string  `json:"mount"`
	Total float64 `json:"total"`
	Used  float64 `json:"used"`
	Free  float64 `json:"free"`
}

type NetworkInfo struct {
	InterfaceName string  `json:"interfaceName"`
	Address       string  `json:"address"`
	DownloadRate  float64 `json:"downloadRate"`
	UploadRate    float64 `json:"uploadRate"`
	TotalDown     float64 `json:"totalDown"`
	TotalUp       float64 `json:"totalUp"`
}

type MachineOverview struct {
	SampledAt int64        `json:"sampledAt"`
	System    SystemInfo   `json:"system"`
	CPU       CpuInfo      `json:"cpu"`
	Memory    MemoryInfo   `json:"memory"`
	Disk      []DiskVolume `json:"disk"`
	Network   NetworkInfo  `json:"network"`
}

type DashboardOverview struct {
	MachineOverview
	RefreshIntervalSeconds int `json:"refreshIntervalSeconds"`
}

type ProcessInfo struct {
	PID     int     `json:"pid"`
	Name    string  `json:"name"`
	User    string  `json:"user"`
	CPU     float64 `json:"cpu"`
	Memory  float64 `json:"memory"`
	Command string  `json:"command"`
}

type PortInfo struct {
	Port    int    `json:"port"`
	Process string `json:"process"`
	PID     int    `json:"pid"`
	Address string `json:"address"`
}

type cpuTick struct {
	busy  float64
	total float64
}

type cpuSnapshot struct {
	at    time.Time
	ticks []cpuTick
}

type netSnapshot struct {
	at       time.Time
	bytesIn  float64
	bytesOut float64
}

type ttlEntry struct {
	at    time.Time
	value any
}

var (
	cacheMu sync.Mutex
	cache   = make(map[string]ttlEntry)

	cpuMu        sync.Mutex
	lastCPU      *cpuSnapshot
	lastCPUUsage []float64

	netMu   sync.Mutex
	lastNet *netSnapshot
)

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
	cache[key] = ttlEntry{at: time.Now(), value: val}
	cacheMu.Unlock()
	return val, nil
}

func parseFloat(s string) float64 {
	v, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

func parseInt(s string) int {
	v, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil {
		return 0
	}
	return v
}

var (
	rePrettyName   = regexp.MustCompile(`(?m)^PRETTY_NAME=(?:"([^"]+)"|(\S+))`)
	reCPUModel     = regexp.MustCompile(`(?m)^model name\s*:\s*(.+)$`)
	reProdVersion  = regexp.MustCompile(`ProductVersion:\s*(\S+)`)
	reBuildVersion = regexp.MustCompile(`BuildVersion:\s*(\S+)`)
	reBootSec      = regexp.MustCompile(`sec = (\d+)`)
	rePageSize     = regexp.MustCompile(`page size of (\d+) bytes`)
	reSwapTotal    = regexp.MustCompile(`total = ([\d.]+)M`)
	reSwapUsed     = regexp.MustCompile(`used = ([\d.]+)M`)
	reMeminfoLine  = regexp.MustCompile(`(?i)^([^:]+):\s+(\d+)\s*kB`)
	reMountLine    = regexp.MustCompile(`^(\S+) on (.+?) \(([^)]*)\)$`)
	reDarwinDfLine = regexp.MustCompile(`^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+(\d+)\s+(\d+)\s+(\d+)%\s+(.+)$`)
	reLinuxDfLine  = regexp.MustCompile(`^(\S+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(.+)$`)
	reLinkTag      = regexp.MustCompile(`^<Link#\d+>$`)
	reTopPsLine    = regexp.MustCompile(`^\s*(\d+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(.+)$`)
	reSsUsers      = regexp.MustCompile(`users:\(\("([^"]+)",pid=(\d+)`)
	reListenSuffix = regexp.MustCompile(`\s*\(LISTEN\)\s*$`)
	reZoneSuffix   = regexp.MustCompile(`%[^%]+$`)
)

func readUptimeSeconds(ctx context.Context) int64 {
	if runtime.GOOS == "linux" {
		if raw, err := os.ReadFile("/proc/uptime"); err == nil {
			fields := strings.Fields(string(raw))
			if len(fields) > 0 {
				return int64(math.Round(parseFloat(fields[0])))
			}
		}
		return 0
	}
	res, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", "kern.boottime")
	if err != nil {
		return 0
	}
	if m := reBootSec.FindStringSubmatch(res.Stdout); len(m) == 2 {
		bootSec, err := strconv.ParseInt(m[1], 10, 64)
		if err == nil {
			diff := time.Now().Unix() - bootSec
			if diff < 0 {
				return 0
			}
			return diff
		}
	}
	return 0
}

func readLoadAvg(ctx context.Context) []float64 {
	if runtime.GOOS == "linux" {
		if raw, err := os.ReadFile("/proc/loadavg"); err == nil {
			fields := strings.Fields(string(raw))
			if len(fields) >= 3 {
				return []float64{parseFloat(fields[0]), parseFloat(fields[1]), parseFloat(fields[2])}
			}
		}
		return []float64{0, 0, 0}
	}
	res, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", "vm.loadavg")
	if err != nil {
		return []float64{0, 0, 0}
	}
	trimmed := strings.Trim(strings.TrimSpace(res.Stdout), "{}")
	fields := strings.Fields(trimmed)
	if len(fields) >= 3 {
		return []float64{parseFloat(fields[0]), parseFloat(fields[1]), parseFloat(fields[2])}
	}
	return []float64{0, 0, 0}
}

func collectSystem(ctx context.Context) (SystemInfo, error) {
	hostname, _ := os.Hostname()
	if runtime.GOOS == "linux" {
		osRelease, _ := os.ReadFile("/etc/os-release")
		cpuinfo, _ := os.ReadFile("/proc/cpuinfo")
		dmiModel, _ := os.ReadFile("/sys/class/dmi/id/product_name")
		whoRes, _ := cli.Run(ctx, 5*time.Second, "who")

		osVersion := "Linux"
		if m := rePrettyName.FindSubmatch(osRelease); len(m) >= 3 {
			if len(m[1]) > 0 {
				osVersion = string(m[1])
			} else if len(m[2]) > 0 {
				osVersion = string(m[2])
			}
		}
		chip := runtime.GOARCH
		if m := reCPUModel.FindSubmatch(cpuinfo); len(m) == 2 {
			if v := strings.TrimSpace(string(m[1])); v != "" {
				chip = v
			}
		}
		model := strings.TrimSpace(string(dmiModel))
		if model == "" {
			model = runtime.GOARCH
		}
		userCount := 0
		for _, line := range strings.Split(whoRes.Stdout, "\n") {
			if strings.TrimSpace(line) != "" {
				userCount++
			}
		}
		return SystemInfo{
			Hostname:      hostname,
			Model:         model,
			Chip:          chip,
			OSVersion:     osVersion,
			UptimeSeconds: readUptimeSeconds(ctx),
			UserCount:     userCount,
		}, nil
	}

	var swVers, model, chip, who string
	var wg sync.WaitGroup
	wg.Add(4)
	go func() {
		defer wg.Done()
		if r, err := cli.Run(ctx, 5*time.Second, "/usr/bin/sw_vers"); err == nil {
			swVers = r.Stdout
		}
	}()
	go func() {
		defer wg.Done()
		if r, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", "hw.model"); err == nil {
			model = strings.TrimSpace(r.Stdout)
		}
	}()
	go func() {
		defer wg.Done()
		if r, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", "machdep.cpu.brand_string"); err == nil {
			chip = strings.TrimSpace(r.Stdout)
		}
	}()
	go func() {
		defer wg.Done()
		if r, err := cli.Run(ctx, 5*time.Second, "/usr/bin/who"); err == nil {
			who = r.Stdout
		}
	}()
	wg.Wait()

	version := ""
	if m := reProdVersion.FindStringSubmatch(swVers); len(m) == 2 {
		version = m[1]
	}
	build := ""
	if m := reBuildVersion.FindStringSubmatch(swVers); len(m) == 2 {
		build = m[1]
	}
	osVersion := "macOS"
	if version != "" {
		osVersion = "macOS " + version
		if build != "" {
			osVersion += "（" + build + "）"
		}
	}
	if model == "" {
		model = "未知机型"
	}
	if chip == "" {
		chip = "未知芯片"
	}
	userCount := 0
	for _, line := range strings.Split(who, "\n") {
		if strings.TrimSpace(line) != "" {
			userCount++
		}
	}
	return SystemInfo{
		Hostname:      hostname,
		Model:         model,
		Chip:          chip,
		OSVersion:     osVersion,
		UptimeSeconds: readUptimeSeconds(ctx),
		UserCount:     userCount,
	}, nil
}

func usageBetween(before, after []cpuTick) []float64 {
	res := make([]float64, len(after))
	for i, item := range after {
		if i >= len(before) {
			continue
		}
		prev := before[i]
		total := item.total - prev.total
		if total <= 0 {
			continue
		}
		pct := ((item.busy - prev.busy) / total) * 100
		if pct < 0 {
			pct = 0
		}
		if pct > 100 {
			pct = 100
		}
		res[i] = pct
	}
	return res
}

func collectCPU(ctx context.Context) CpuInfo {
	loadAvg := readLoadAvg(ctx)
	current := cpuSnapshot{at: time.Now(), ticks: readCPUTicks()}

	cpuMu.Lock()
	if lastCPU == nil {
		cpuMu.Unlock()
		time.Sleep(200 * time.Millisecond)
		next := cpuSnapshot{at: time.Now(), ticks: readCPUTicks()}
		usage := usageBetween(current.ticks, next.ticks)
		cpuMu.Lock()
		lastCPUUsage = usage
		lastCPU = &next
		current = next
	} else if current.at.Sub(lastCPU.at) >= 800*time.Millisecond {
		lastCPUUsage = usageBetween(lastCPU.ticks, current.ticks)
		lastCPU = &current
	}
	rounded := make([]float64, len(lastCPUUsage))
	for i, v := range lastCPUUsage {
		rounded[i] = math.Round(v*10) / 10
	}
	cpuMu.Unlock()

	coreCount := len(current.ticks)
	if coreCount == 0 {
		coreCount = runtime.NumCPU()
	}
	return CpuInfo{
		LoadAverage: loadAvg,
		CoreCount:   coreCount,
		CoreUsage:   rounded,
	}
}

func collectMemory(ctx context.Context) (MemoryInfo, error) {
	if runtime.GOOS == "linux" {
		raw, err := os.ReadFile("/proc/meminfo")
		if err != nil {
			return MemoryInfo{}, err
		}
		vals := make(map[string]float64)
		for _, line := range strings.Split(string(raw), "\n") {
			if m := reMeminfoLine.FindStringSubmatch(line); len(m) == 3 {
				vals[m[1]] = parseFloat(m[2]) * 1024
			}
		}
		total := vals["MemTotal"]
		available, ok := vals["MemAvailable"]
		if !ok {
			available = vals["MemFree"] + vals["Buffers"] + vals["Cached"]
		}
		swapTotal := vals["SwapTotal"]
		swapFree := vals["SwapFree"]
		return MemoryInfo{
			Total:      total,
			Used:       math.Max(0, total-available),
			Wired:      0,
			Compressed: 0,
			Free:       available,
			SwapTotal:  swapTotal,
			SwapUsed:   math.Max(0, swapTotal-swapFree),
		}, nil
	}

	var memSizeStr, vmStatStr, swapStr string
	var memErr, vmErr, swapErr error
	var wg sync.WaitGroup
	wg.Add(3)
	go func() {
		defer wg.Done()
		r, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", "hw.memsize")
		memSizeStr, memErr = r.Stdout, err
	}()
	go func() {
		defer wg.Done()
		r, err := cli.Run(ctx, 5*time.Second, "/usr/bin/vm_stat")
		vmStatStr, vmErr = r.Stdout, err
	}()
	go func() {
		defer wg.Done()
		r, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/sysctl", "-n", "vm.swapusage")
		swapStr, swapErr = r.Stdout, err
	}()
	wg.Wait()
	if memErr != nil {
		return MemoryInfo{}, memErr
	}
	if vmErr != nil {
		return MemoryInfo{}, vmErr
	}
	if swapErr != nil {
		return MemoryInfo{}, swapErr
	}

	var pageSize float64
	if m := rePageSize.FindStringSubmatch(vmStatStr); len(m) == 2 {
		pageSize = parseFloat(m[1])
	}
	pages := func(label string) float64 {
		re := regexp.MustCompile(`(?m)^` + regexp.QuoteMeta(label) + `:\s+(\d+)\.`)
		if m := re.FindStringSubmatch(vmStatStr); len(m) == 2 {
			return parseFloat(m[1]) * pageSize
		}
		return 0
	}
	active := pages("Pages active")
	wired := pages("Pages wired down")
	compressed := pages("Pages occupied by compressor")
	free := pages("Pages free")
	inactive := pages("Pages inactive")
	speculative := pages("Pages speculative")

	var swapTotal, swapUsed float64
	if m := reSwapTotal.FindStringSubmatch(swapStr); len(m) == 2 {
		swapTotal = parseFloat(m[1]) * 1024 * 1024
	}
	if m := reSwapUsed.FindStringSubmatch(swapStr); len(m) == 2 {
		swapUsed = parseFloat(m[1]) * 1024 * 1024
	}
	return MemoryInfo{
		Total:      parseFloat(memSizeStr),
		Used:       active,
		Wired:      wired,
		Compressed: compressed,
		Free:       free + inactive + speculative,
		SwapTotal:  swapTotal,
		SwapUsed:   swapUsed,
	}, nil
}

var linuxPseudoFS = map[string]bool{
	"devtmpfs": true, "tmpfs": true, "squashfs": true, "overlay": true,
	"efivarfs": true, "proc": true, "sysfs": true, "cgroup": true,
	"cgroup2": true, "debugfs": true, "tracefs": true,
}

func collectDisk(ctx context.Context) ([]DiskVolume, error) {
	return cached("disk", 10*time.Second, func() ([]DiskVolume, error) {
		if runtime.GOOS == "linux" {
			res, err := cli.Run(ctx, 10*time.Second, "df", "-kPT")
			if err != nil {
				return nil, err
			}
			var others []DiskVolume
			var rootVol *DiskVolume
			lines := strings.Split(res.Stdout, "\n")
			for i := 1; i < len(lines); i++ {
				m := reLinuxDfLine.FindStringSubmatch(strings.TrimSpace(lines[i]))
				if len(m) != 7 {
					continue
				}
				fsType := m[2]
				mount := strings.TrimSpace(m[6])
				if linuxPseudoFS[fsType] || strings.HasPrefix(mount, "/run/") || strings.HasPrefix(mount, "/dev") {
					continue
				}
				name := filepath.Base(mount)
				if mount == "/" {
					name = "系统盘"
				} else if name == "" {
					name = mount
				}
				vol := DiskVolume{
					Name:  name,
					Mount: mount,
					Total: parseFloat(m[3]) * 1024,
					Used:  parseFloat(m[4]) * 1024,
					Free:  parseFloat(m[5]) * 1024,
				}
				if mount == "/" {
					v := vol
					rootVol = &v
				} else {
					others = append(others, vol)
				}
			}
			sort.Slice(others, func(i, j int) bool { return others[i].Total > others[j].Total })
			if rootVol != nil {
				return append([]DiskVolume{*rootVol}, others...), nil
			}
			if others == nil {
				return []DiskVolume{}, nil
			}
			return others, nil
		}

		var dfOut, mountOut string
		var dfErr, mountErr error
		var wg sync.WaitGroup
		wg.Add(2)
		go func() {
			defer wg.Done()
			r, err := cli.Run(ctx, 10*time.Second, "/bin/df", "-k")
			dfOut, dfErr = r.Stdout, err
		}()
		go func() {
			defer wg.Done()
			r, err := cli.Run(ctx, 10*time.Second, "/sbin/mount")
			mountOut, mountErr = r.Stdout, err
		}()
		wg.Wait()
		if dfErr != nil {
			return nil, dfErr
		}
		if mountErr != nil {
			return nil, mountErr
		}

		readOnly := make(map[string]bool)
		for _, line := range strings.Split(mountOut, "\n") {
			if m := reMountLine.FindStringSubmatch(line); len(m) == 4 {
				for _, opt := range strings.Split(m[3], ", ") {
					if opt == "read-only" {
						readOnly[m[1]] = true
						break
					}
				}
			}
		}

		var others []DiskVolume
		var dataVol, rootVol *DiskVolume
		lines := strings.Split(dfOut, "\n")
		for i := 1; i < len(lines); i++ {
			m := reDarwinDfLine.FindStringSubmatch(strings.TrimSpace(lines[i]))
			if len(m) != 10 {
				continue
			}
			device := m[1]
			mount := strings.TrimSpace(m[9])
			name := filepath.Base(mount)
			if mount == "/" {
				name = "系统盘"
			}
			vol := DiskVolume{
				Name:  name,
				Mount: mount,
				Total: parseFloat(m[2]) * 1024,
				Used:  parseFloat(m[3]) * 1024,
				Free:  parseFloat(m[4]) * 1024,
			}
			if mount == "/System/Volumes/Data" {
				v := vol
				v.Name = "系统盘"
				v.Mount = "/"
				dataVol = &v
			} else if mount == "/" {
				v := vol
				rootVol = &v
			} else if strings.HasPrefix(mount, "/Volumes/") && !readOnly[device] {
				others = append(others, vol)
			}
		}
		primary := dataVol
		if primary == nil {
			primary = rootVol
		}
		sort.Slice(others, func(i, j int) bool { return others[i].Total > others[j].Total })
		if primary != nil {
			return append([]DiskVolume{*primary}, others...), nil
		}
		if others == nil {
			return []DiskVolume{}, nil
		}
		return others, nil
	})
}

func primaryAddress(name string) string {
	iface, err := net.InterfaceByName(name)
	if err != nil {
		return "—"
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return "—"
	}
	var fallback string
	for _, addr := range addrs {
		var ip net.IP
		switch v := addr.(type) {
		case *net.IPNet:
			ip = v.IP
		case *net.IPAddr:
			ip = v.IP
		}
		if ip == nil || ip.IsLoopback() {
			continue
		}
		if v4 := ip.To4(); v4 != nil {
			return v4.String()
		}
		if fallback == "" {
			fallback = ip.String()
		}
	}
	if fallback != "" {
		return fallback
	}
	return "—"
}

func isIgnoredLinuxNetIf(name string) bool {
	if name == "lo" || strings.HasPrefix(name, "docker") || strings.HasPrefix(name, "veth") || name == "Meta" {
		return true
	}
	if _, err := os.Stat("/sys/class/net/" + name + "/brport"); err == nil {
		return true
	}
	return false
}

func collectNetwork(ctx context.Context) (NetworkInfo, error) {
	var bytesIn, bytesOut float64
	busiestName := ""
	busiestTotal := -1.0

	if runtime.GOOS == "linux" {
		raw, err := os.ReadFile("/proc/net/dev")
		if err != nil {
			return NetworkInfo{}, err
		}
		lines := strings.Split(string(raw), "\n")
		for i := 2; i < len(lines); i++ {
			line := lines[i]
			colon := strings.IndexByte(line, ':')
			if colon <= 0 {
				continue
			}
			name := strings.TrimSpace(line[:colon])
			if name == "" || isIgnoredLinuxNetIf(name) {
				continue
			}
			fields := strings.Fields(line[colon+1:])
			if len(fields) < 10 {
				continue
			}
			curIn := parseFloat(fields[0])
			curOut := parseFloat(fields[8])
			bytesIn += curIn
			bytesOut += curOut
			if curIn+curOut >= busiestTotal {
				busiestTotal = curIn + curOut
				busiestName = name
			}
		}
	} else {
		res, err := cli.Run(ctx, 5*time.Second, "/usr/sbin/netstat", "-ibn")
		if err != nil {
			return NetworkInfo{}, err
		}
		for _, line := range strings.Split(res.Stdout, "\n") {
			fields := strings.Fields(line)
			if len(fields) < 10 {
				continue
			}
			name := fields[0]
			if !reLinkTag.MatchString(fields[2]) {
				continue
			}
			if name == "lo0" || strings.HasPrefix(name, "gif") || strings.HasPrefix(name, "stf") {
				continue
			}
			curIn := parseFloat(fields[len(fields)-5])
			curOut := parseFloat(fields[len(fields)-2])
			bytesIn += curIn
			bytesOut += curOut
			if curIn+curOut > busiestTotal {
				busiestTotal = curIn + curOut
				busiestName = name
			}
		}
	}

	now := time.Now()
	netMu.Lock()
	prev := lastNet
	lastNet = &netSnapshot{at: now, bytesIn: bytesIn, bytesOut: bytesOut}
	netMu.Unlock()

	var downRate, upRate float64
	if prev != nil {
		secs := math.Max(0.001, now.Sub(prev.at).Seconds())
		downRate = math.Max(0, (bytesIn-prev.bytesIn)/secs)
		upRate = math.Max(0, (bytesOut-prev.bytesOut)/secs)
	}
	ifName := busiestName
	addr := "—"
	if ifName == "" {
		ifName = "—"
	} else {
		addr = primaryAddress(ifName)
	}
	return NetworkInfo{
		InterfaceName: ifName,
		Address:       addr,
		DownloadRate:  downRate,
		UploadRate:    upRate,
		TotalDown:     bytesIn,
		TotalUp:       bytesOut,
	}, nil
}

// CollectMachineOverview samples system, cpu, memory, disk, and network in parallel.
func CollectMachineOverview(ctx context.Context) (MachineOverview, error) {
	var (
		sysInfo SystemInfo
		cpuInfo CpuInfo
		memInfo MemoryInfo
		disks   []DiskVolume
		netInfo NetworkInfo
		sysErr, memErr, diskErr, netErr error
	)
	var wg sync.WaitGroup
	wg.Add(5)
	go func() { defer wg.Done(); sysInfo, sysErr = collectSystem(ctx) }()
	go func() { defer wg.Done(); cpuInfo = collectCPU(ctx) }()
	go func() { defer wg.Done(); memInfo, memErr = collectMemory(ctx) }()
	go func() { defer wg.Done(); disks, diskErr = collectDisk(ctx) }()
	go func() { defer wg.Done(); netInfo, netErr = collectNetwork(ctx) }()
	wg.Wait()

	for _, err := range []error{sysErr, memErr, diskErr, netErr} {
		if err != nil {
			return MachineOverview{}, err
		}
	}
	return MachineOverview{
		SampledAt: time.Now().UnixMilli(),
		System:    sysInfo,
		CPU:       cpuInfo,
		Memory:    memInfo,
		Disk:      disks,
		Network:   netInfo,
	}, nil
}

// CollectTopProcesses returns top N processes ordered by CPU usage.
func CollectTopProcesses(ctx context.Context, limit int) ([]ProcessInfo, error) {
	var args []string
	if runtime.GOOS == "linux" {
		args = []string{"-eo", "pid=,pcpu=,pmem=,rss=,user=,args=", "--sort=-pcpu"}
	} else {
		args = []string{"-axo", "pid=,pcpu=,pmem=,rss=,user=,args=", "-r"}
	}
	res, err := cli.Run(ctx, 10*time.Second, "ps", args...)
	if err != nil {
		return nil, err
	}
	procs := make([]ProcessInfo, 0, limit)
	for _, line := range strings.Split(res.Stdout, "\n") {
		m := reTopPsLine.FindStringSubmatch(line)
		if len(m) != 7 {
			continue
		}
		command := strings.TrimSpace(m[6])
		firstTok := ""
		if fields := strings.Fields(command); len(fields) > 0 {
			firstTok = fields[0]
		}
		name := filepath.Base(firstTok)
		if name == "" || name == "." {
			name = command
		}
		procs = append(procs, ProcessInfo{
			PID:     parseInt(m[1]),
			Name:    name,
			User:    m[5],
			CPU:     parseFloat(m[2]),
			Memory:  parseFloat(m[4]) * 1024,
			Command: command,
		})
		if len(procs) >= limit {
			break
		}
	}
	return procs, nil
}

func splitAddress(name string) (string, string) {
	text := reListenSuffix.ReplaceAllString(name, "")
	idx := strings.LastIndexByte(text, ':')
	if idx < 0 {
		return text, ""
	}
	addr := strings.TrimPrefix(strings.TrimSuffix(text[:idx], "]"), "[")
	return addr, text[idx+1:]
}

// CollectListeningPorts returns deduplicated listening TCP ports sorted by port number (5s cache).
func CollectListeningPorts(ctx context.Context) ([]PortInfo, error) {
	return cached("ports", 5*time.Second, func() ([]PortInfo, error) {
		ports := make(map[string]PortInfo)
		if runtime.GOOS == "linux" {
			res, err := cli.Run(ctx, 10*time.Second, "ss", "-H", "-tlnp")
			if err != nil {
				return nil, err
			}
			for _, line := range strings.Split(res.Stdout, "\n") {
				trimmed := strings.TrimSpace(line)
				if trimmed == "" {
					continue
				}
				tokens := strings.Fields(trimmed)
				if len(tokens) < 4 {
					continue
				}
				addr, portStr := splitAddress(tokens[3])
				portNum := parseInt(portStr)
				if portNum <= 0 {
					continue
				}
				pid := 0
				proc := "系统/受限"
				if m := reSsUsers.FindStringSubmatch(trimmed); len(m) == 3 {
					proc = m[1]
					pid = parseInt(m[2])
				}
				key := strconv.Itoa(portNum) + "-" + strconv.Itoa(pid)
				if _, exists := ports[key]; exists {
					continue
				}
				cleanAddr := reZoneSuffix.ReplaceAllString(addr, "")
				if cleanAddr == "" {
					cleanAddr = "*"
				}
				ports[key] = PortInfo{
					Port:    portNum,
					Process: proc,
					PID:     pid,
					Address: cleanAddr,
				}
			}
		} else {
			res, err := cli.Run(ctx, 10*time.Second, "/usr/sbin/lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpcn")
			if err != nil && res.ExitCode != 1 {
				return nil, err
			}
			pid := 0
			proc := ""
			for _, line := range strings.Split(res.Stdout, "\n") {
				if len(line) == 0 {
					continue
				}
				tag := line[0]
				val := strings.TrimSpace(line[1:])
				switch tag {
				case 'p':
					pid = parseInt(val)
				case 'c':
					proc = val
				case 'n':
					addr, portStr := splitAddress(val)
					portNum := parseInt(portStr)
					if portNum <= 0 {
						continue
					}
					key := strconv.Itoa(portNum) + "-" + strconv.Itoa(pid)
					if _, exists := ports[key]; exists {
						continue
					}
					pName := proc
					if pName == "" {
						pName = "—"
					}
					ports[key] = PortInfo{
						Port:    portNum,
						Process: pName,
						PID:     pid,
						Address: addr,
					}
				}
			}
		}
		list := make([]PortInfo, 0, len(ports))
		for _, item := range ports {
			list = append(list, item)
		}
		sort.Slice(list, func(i, j int) bool { return list[i].Port < list[j].Port })
		return list, nil
	})
}

// RegisterRoutes mounts GET /api/dashboard/overview, /api/dashboard/processes, /api/dashboard/ports.
func RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/dashboard/overview", func(w http.ResponseWriter, r *http.Request) {
		overview, err := CollectMachineOverview(r.Context())
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, DashboardOverview{
			MachineOverview:        overview,
			RefreshIntervalSeconds: OverviewRefreshIntervalSeconds,
		})
	})

	mux.HandleFunc("GET /api/dashboard/processes", func(w http.ResponseWriter, r *http.Request) {
		limit := 6
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			v, err := strconv.Atoi(raw)
			if err != nil || v < 1 || v > 50 {
				httpx.WriteError(w, httpx.BadRequest("limit 必须是 1 到 50 之间的整数"))
				return
			}
			limit = v
		}
		procs, err := CollectTopProcesses(r.Context(), limit)
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"processes": procs})
	})

	mux.HandleFunc("GET /api/dashboard/ports", func(w http.ResponseWriter, r *http.Request) {
		ports, err := CollectListeningPorts(r.Context())
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"ports": ports})
	})
}
