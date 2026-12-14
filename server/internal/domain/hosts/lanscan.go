package hosts

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"runtime"
	"sort"
	"sync"
	"time"

	"github.com/google/uuid"

	"hostdeck/server/internal/config"
)

type HostInterfaceOption struct {
	InterfaceName string `json:"interfaceName"`
	Address       string `json:"address"`
	Recommended   bool   `json:"recommended"`
}

type LocalHostInfo struct {
	ID          string                `json:"id"`
	InstanceID  string                `json:"instanceId"`
	DisplayName string                `json:"displayName"`
	ListenHost  string                `json:"listenHost"`
	Port        int                   `json:"port"`
	PrimaryIP   *string               `json:"primaryIp"`
	Interfaces  []HostInterfaceOption `json:"interfaces"`
}

type DiscoveredHostItem struct {
	InstanceID         string  `json:"instanceId"`
	Name               string  `json:"name"`
	IP                 string  `json:"ip"`
	Port               int     `json:"port"`
	Platform           *string `json:"platform"`
	AlreadyAddedHostID *string `json:"alreadyAddedHostId"`
	LastSeenAt         int64   `json:"lastSeenAt"`
}

type HostBeaconResponse struct {
	App          string `json:"app"`
	InstanceID   string `json:"instanceId"`
	DisplayName  string `json:"displayName"`
	Platform     string `json:"platform"`
	RuntimeToken string `json:"runtimeToken"`
}

type HostIdentityResponse struct {
	InstanceID  string  `json:"instanceId"`
	DisplayName string  `json:"displayName"`
	Platform    string  `json:"platform"`
	Port        int     `json:"port"`
	LanIP       *string `json:"lanIp"`
}

type HostTestResult struct {
	Reachable   bool    `json:"reachable"`
	LatencyMs   *int64  `json:"latencyMs"`
	InstanceID  *string `json:"instanceId"`
	DisplayName *string `json:"displayName"`
	Platform    *string `json:"platform"`
	LanIP       *string `json:"lanIp"`
	Message     string  `json:"message"`
}

type scannedLanEntry struct {
	instanceID string
	name       string
	ip         string
	port       int
	platform   *string
	lastSeenAt int64
}

func collectNetworkInterfaceCandidates() []NetworkInterfaceCandidate {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var result []NetworkInterfaceCandidate
	for _, iface := range ifaces {
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		isLoopback := iface.Flags&net.FlagLoopback != 0
		for _, addr := range addrs {
			ipNet, ok := addr.(*net.IPNet)
			if !ok || ipNet.IP == nil {
				continue
			}
			family := "IPv6"
			ipStr := ipNet.IP.String()
			if v4 := ipNet.IP.To4(); v4 != nil {
				family = "IPv4"
				ipStr = v4.String()
			}
			result = append(result, NetworkInterfaceCandidate{
				InterfaceName: iface.Name,
				Address:       ipStr,
				Netmask:       netmaskString(ipNet.Mask),
				Family:        family,
				Internal:      isLoopback || ipNet.IP.IsLoopback(),
			})
		}
	}
	return result
}

func probeUDPRouteIPv4(targetHost string) string {
	conn, err := net.DialTimeout("udp4", net.JoinHostPort(targetHost, "80"), 300*time.Millisecond)
	if err != nil {
		return ""
	}
	defer conn.Close()
	if udpAddr, ok := conn.LocalAddr().(*net.UDPAddr); ok && udpAddr.IP != nil {
		addr := NormalizeIPAddress(udpAddr.IP.String())
		if IsUsableLanIPv4(addr) {
			return addr
		}
	}
	return ""
}

func resolveLocalLanInterfaces() []NetworkInterfaceCandidate {
	ranked := RankLanIPv4Candidates(collectNetworkInterfaceCandidates())
	if len(ranked) > 0 {
		return ranked
	}
	for _, target := range []string{"223.5.5.5", "192.0.2.1"} {
		if ip := probeUDPRouteIPv4(target); ip != "" {
			return []NetworkInterfaceCandidate{
				{
					InterfaceName: "udp-route",
					Address:       ip,
					Netmask:       "255.255.255.0",
					Family:        "IPv4",
					Internal:      false,
				},
			}
		}
	}
	return []NetworkInterfaceCandidate{}
}

func resolveScanPorts(projectRoot string, currentPort int) []int {
	seen := make(map[int]bool)
	var ports []int
	add := func(p int) {
		if p > 0 && !seen[p] {
			seen[p] = true
			ports = append(ports, p)
		}
	}
	if devPort, prodPort, err := config.ResolveConfiguredPorts(projectRoot); err == nil {
		add(prodPort)
		add(devPort)
	} else {
		add(51510)
		add(51509)
	}
	add(currentPort)
	return ports
}

type LanScanner struct {
	projectRoot  string
	port         int
	runtimeToken string
	client       *http.Client

	mu            sync.RWMutex
	lastEntries   []scannedLanEntry
	lastSubnets   []string
	lastScannedAt *int64
}

func NewLanScanner(projectRoot string, port int) *LanScanner {
	return &LanScanner{
		projectRoot:  projectRoot,
		port:         port,
		runtimeToken: uuid.NewString(),
		client: &http.Client{
			Timeout: ScanTimeout,
			Transport: &http.Transport{
				DisableKeepAlives: true,
			},
		},
	}
}

func (l *LanScanner) Port() int            { return l.port }
func (l *LanScanner) RuntimeToken() string { return l.runtimeToken }

func attachRemoteMatch(entries []scannedLanEntry, remotes []HostRemoteRecord) []DiscoveredHostItem {
	items := make([]DiscoveredHostItem, 0, len(entries))
	for _, entry := range entries {
		var matchedID *string
		for _, r := range remotes {
			if (r.InstanceID != nil && *r.InstanceID == entry.instanceID) || (r.Host == entry.ip && r.Port == entry.port) {
				id := r.ID
				matchedID = &id
				break
			}
		}
		items = append(items, DiscoveredHostItem{
			InstanceID:         entry.instanceID,
			Name:               entry.name,
			IP:                 entry.ip,
			Port:               entry.port,
			Platform:           entry.platform,
			AlreadyAddedHostID: matchedID,
			LastSeenAt:         entry.lastSeenAt,
		})
	}
	return items
}

func (l *LanScanner) GetOverviewDiscovery(remotes []HostRemoteRecord) ([]DiscoveredHostItem, []string, *int64) {
	l.mu.RLock()
	entries := append([]scannedLanEntry(nil), l.lastEntries...)
	subnets := append([]string(nil), l.lastSubnets...)
	var lastAt *int64
	if l.lastScannedAt != nil {
		v := *l.lastScannedAt
		lastAt = &v
	}
	l.mu.RUnlock()

	if subnets == nil {
		subnets = []string{}
	}
	return attachRemoteMatch(entries, remotes), subnets, lastAt
}

func (l *LanScanner) probeBeacon(ctx context.Context, ip string, port int) *scannedLanEntry {
	url := BuildProxyTargetURL(ip, port, "/api/hosts/beacon")
	reqCtx, cancel := context.WithTimeout(ctx, ScanTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, url, nil)
	if err != nil {
		return nil
	}
	req.Header.Set(HostRuntimeTokenHeader, l.runtimeToken)
	req.Close = true
	resp, err := l.client.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil
	}
	var beacon HostBeaconResponse
	if err := json.NewDecoder(resp.Body).Decode(&beacon); err != nil {
		return nil
	}
	if beacon.App != HostBeaconApp || beacon.InstanceID == "" || beacon.RuntimeToken == l.runtimeToken {
		return nil
	}
	var plat *string
	if beacon.Platform != "" {
		p := beacon.Platform
		plat = &p
	}
	return &scannedLanEntry{
		instanceID: beacon.InstanceID,
		name:       beacon.DisplayName,
		ip:         ip,
		port:       port,
		platform:   plat,
		lastSeenAt: time.Now().UnixMilli(),
	}
}

func (l *LanScanner) ScanLan(ctx context.Context, remotes []HostRemoteRecord) ([]DiscoveredHostItem, []string, int64) {
	ifaces := resolveLocalLanInterfaces()
	localIPs := make([]string, len(ifaces))
	for i, it := range ifaces {
		localIPs[i] = it.Address
	}
	subnets, targets := BuildSlash24Targets(localIPs, MaxScanSubnets)
	ports := resolveScanPorts(l.projectRoot, l.port)

	var found []scannedLanEntry
	var foundMu sync.Mutex

	if len(targets) > 0 && len(ports) > 0 {
		sem := make(chan struct{}, ScanConcurrency)
		var wg sync.WaitGroup
		for _, ip := range targets {
			ip := ip
			wg.Add(1)
			sem <- struct{}{}
			go func() {
				defer wg.Done()
				defer func() { <-sem }()
				var pwg sync.WaitGroup
				for _, port := range ports {
					port := port
					pwg.Add(1)
					go func() {
						defer pwg.Done()
						if item := l.probeBeacon(ctx, ip, port); item != nil {
							foundMu.Lock()
							found = append(found, *item)
							foundMu.Unlock()
						}
					}()
				}
				pwg.Wait()
			}()
		}
		wg.Wait()
	}

	sort.Slice(found, func(i, j int) bool {
		if found[i].name != found[j].name {
			return found[i].name < found[j].name
		}
		if found[i].ip != found[j].ip {
			return found[i].ip < found[j].ip
		}
		return found[i].port < found[j].port
	})

	scannedAt := time.Now().UnixMilli()
	l.mu.Lock()
	l.lastEntries = found
	l.lastSubnets = subnets
	l.lastScannedAt = &scannedAt
	l.mu.Unlock()

	if subnets == nil {
		subnets = []string{}
	}
	return attachRemoteMatch(found, remotes), subnets, scannedAt
}

func BuildLocalHostInfo(store *Store, port int) (LocalHostInfo, error) {
	local, err := store.GetLocalSettings()
	if err != nil {
		return LocalHostInfo{}, err
	}
	ifaces := resolveLocalLanInterfaces()
	opts := make([]HostInterfaceOption, len(ifaces))
	var primaryIP *string
	for i, item := range ifaces {
		if i == 0 {
			addr := item.Address
			primaryIP = &addr
		}
		opts[i] = HostInterfaceOption{
			InterfaceName: item.InterfaceName,
			Address:       item.Address,
			Recommended:   i == 0,
		}
	}
	return LocalHostInfo{
		ID:          LocalHostID,
		InstanceID:  local.InstanceID,
		DisplayName: local.DisplayName,
		ListenHost:  HostBindHost,
		Port:        port,
		PrimaryIP:   primaryIP,
		Interfaces:  opts,
	}, nil
}

func ProbeRemoteHost(ctx context.Context, host string, port int) HostTestResult {
	startedAt := time.Now()
	client := &http.Client{Timeout: TestTimeout}

	selfURL := BuildProxyTargetURL(host, port, "/api/hosts/self")
	reqCtx, cancel := context.WithTimeout(ctx, TestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, selfURL, nil)
	if err != nil {
		return HostTestResult{
			Reachable: false,
			Message:   "连接失败：" + err.Error(),
		}
	}
	resp, err := client.Do(req)
	if err != nil {
		return HostTestResult{
			Reachable: false,
			Message:   "连接失败：" + err.Error(),
		}
	}
	defer resp.Body.Close()

	latency := time.Since(startedAt).Milliseconds()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		var ident HostIdentityResponse
		if err := json.NewDecoder(resp.Body).Decode(&ident); err == nil && ident.InstanceID != "" {
			return HostTestResult{
				Reachable:   true,
				LatencyMs:   &latency,
				InstanceID:  &ident.InstanceID,
				DisplayName: &ident.DisplayName,
				Platform:    &ident.Platform,
				LanIP:       ident.LanIP,
				Message:     fmt.Sprintf("连接成功（%d ms）", latency),
			}
		}
	}

	if resp.StatusCode == http.StatusNotFound {
		healthURL := BuildProxyTargetURL(host, port, "/api/health")
		hCtx, hCancel := context.WithTimeout(ctx, TestTimeout)
		defer hCancel()
		if hReq, err := http.NewRequestWithContext(hCtx, http.MethodGet, healthURL, nil); err == nil {
			if hResp, err := client.Do(hReq); err == nil {
				defer hResp.Body.Close()
				if hResp.StatusCode >= 200 && hResp.StatusCode < 300 {
					lat2 := time.Since(startedAt).Milliseconds()
					return HostTestResult{
						Reachable: true,
						LatencyMs: &lat2,
						Message:   fmt.Sprintf("连接成功（%d ms）", lat2),
					}
				}
			}
		}
	}

	return HostTestResult{
		Reachable: true,
		LatencyMs: &latency,
		Message:   fmt.Sprintf("主机响应异常（HTTP %d）", resp.StatusCode),
	}
}

func currentPlatform() string {
	return runtime.GOOS
}
