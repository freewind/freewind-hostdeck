package hosts

import (
	"fmt"
	"net"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	LocalHostID            = "local"
	HostBindHost           = "0.0.0.0"
	HostBeaconApp          = "freewind-hostdeck"
	ProxyUpstreamHeader    = "x-host-proxy-upstream"
	ProxyHopHeader         = "x-hostdeck-proxy-hop"
	HostRuntimeTokenHeader = "x-hostdeck-runtime-token"

	MaxNameLength   = 64
	MaxHostLength   = 253
	MinPort         = 1
	MaxPort         = 65535
	MaxRemoteHosts  = 32
	TestTimeout     = 5 * time.Second
	ScanTimeout     = 1200 * time.Millisecond
	ScanConcurrency = 24
	MaxScanSubnets  = 3
	ProxyTimeout    = 60 * time.Second
	LongProxyTimeout = 5 * time.Minute
)

var ignoredInterfacePrefixes = []string{
	"lo", "tun", "utun", "tap", "wg", "ppp", "rmnet", "ccmni", "pdp",
	"dummy", "docker", "br-", "veth", "virbr", "ipsec", "awdl", "llw",
	"anpi", "gif", "stf", "ap",
}

var lanInterfacePrefixes = []string{"en", "eth", "wlan"}

var (
	reIPv6Bracket = regexp.MustCompile(`^\[[0-9a-fA-F:]+\]$`)
	reHostname    = regexp.MustCompile(`^[a-zA-Z0-9.-]+$`)
	reWhitespace  = regexp.MustCompile(`\s`)
	reOctet       = regexp.MustCompile(`^\d{1,3}$`)
)

type NetworkInterfaceCandidate struct {
	InterfaceName string
	Address       string
	Netmask       string
	Family        string // "IPv4" | "IPv6"
	Internal      bool
}

func NormalizeIPAddress(raw string) string {
	trimmed := strings.TrimSpace(raw)
	return strings.TrimPrefix(trimmed, "::ffff:")
}

func IsValidIPv4(ip string) bool {
	parts := strings.Split(ip, ".")
	if len(parts) != 4 {
		return false
	}
	for _, p := range parts {
		if !reOctet.MatchString(p) {
			return false
		}
		if len(p) > 1 && strings.HasPrefix(p, "0") {
			return false
		}
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 || n > 255 {
			return false
		}
	}
	return true
}

func ipv4Octets(ip string) ([4]int, bool) {
	if !IsValidIPv4(ip) {
		return [4]int{}, false
	}
	parts := strings.Split(ip, ".")
	var out [4]int
	for i := 0; i < 4; i++ {
		out[i], _ = strconv.Atoi(parts[i])
	}
	return out, true
}

func IsIgnoredInterface(name string) bool {
	lower := strings.ToLower(name)
	for _, prefix := range ignoredInterfacePrefixes {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}
	return false
}

func IsUsableLanIPv4(rawIP string) bool {
	ip := NormalizeIPAddress(rawIP)
	octets, ok := ipv4Octets(ip)
	if !ok {
		return false
	}
	a, b := octets[0], octets[1]
	if a == 0 || a == 127 {
		return false
	}
	if a == 169 && b == 254 {
		return false
	}
	if a >= 224 {
		return false
	}
	if a == 100 && (b&0b11000000) == 64 {
		return false
	}
	if a == 198 && (b == 18 || b == 19) {
		return false
	}
	return true
}

func IsRFC1918IPv4(rawIP string) bool {
	octets, ok := ipv4Octets(NormalizeIPAddress(rawIP))
	if !ok {
		return false
	}
	a, b := octets[0], octets[1]
	return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168)
}

func LanIPv4Priority(interfaceName, ip string) int {
	if IsIgnoredInterface(interfaceName) {
		return -1
	}
	normalized := NormalizeIPAddress(ip)
	if !IsUsableLanIPv4(normalized) {
		return -1
	}
	lower := strings.ToLower(interfaceName)
	isLanNic := false
	for _, prefix := range lanInterfacePrefixes {
		if strings.HasPrefix(lower, prefix) {
			isLanNic = true
			break
		}
	}
	isPrivate := IsRFC1918IPv4(normalized)
	if isLanNic {
		if isPrivate {
			return 0
		}
		return 2
	}
	if isPrivate {
		return 1
	}
	return 3
}

func RankLanIPv4Candidates(candidates []NetworkInterfaceCandidate) []NetworkInterfaceCandidate {
	type scored struct {
		item     NetworkInterfaceCandidate
		priority int
	}
	var list []scored
	for _, item := range candidates {
		if item.Internal || item.Family != "IPv4" {
			continue
		}
		norm := NormalizeIPAddress(item.Address)
		prio := LanIPv4Priority(item.InterfaceName, norm)
		if prio < 0 {
			continue
		}
		cp := item
		cp.Address = norm
		list = append(list, scored{item: cp, priority: prio})
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].priority != list[j].priority {
			return list[i].priority < list[j].priority
		}
		return list[i].item.InterfaceName < list[j].item.InterfaceName
	})
	seen := make(map[string]bool)
	unique := make([]NetworkInterfaceCandidate, 0, len(list))
	for _, entry := range list {
		if seen[entry.item.Address] {
			continue
		}
		seen[entry.item.Address] = true
		unique = append(unique, entry.item)
	}
	return unique
}

func BuildSlash24Targets(localIPs []string, maxSubnets int) (subnets []string, targets []string) {
	if maxSubnets <= 0 {
		maxSubnets = MaxScanSubnets
	}
	selfIPs := make(map[string]bool)
	seenPrefixes := make(map[string]bool)
	var prefixes []string

	for _, raw := range localIPs {
		ip := NormalizeIPAddress(raw)
		octets, ok := ipv4Octets(ip)
		if !ok || !IsUsableLanIPv4(ip) {
			continue
		}
		selfIPs[ip] = true
		prefix := fmt.Sprintf("%d.%d.%d", octets[0], octets[1], octets[2])
		if !seenPrefixes[prefix] && len(prefixes) < maxSubnets {
			seenPrefixes[prefix] = true
			prefixes = append(prefixes, prefix)
		}
	}

	subnets = make([]string, len(prefixes))
	for i, p := range prefixes {
		subnets[i] = p + ".0/24"
	}
	targets = make([]string, 0, len(prefixes)*254)
	for _, p := range prefixes {
		for host := 1; host <= 254; host++ {
			cand := fmt.Sprintf("%s.%d", p, host)
			if !selfIPs[cand] {
				targets = append(targets, cand)
			}
		}
	}
	return subnets, targets
}

func ValidateHostAddress(raw string) (string, string) {
	trimmed := NormalizeIPAddress(raw)
	if trimmed == "" {
		return "", "请输入主机 IP 或域名"
	}
	if len(trimmed) > MaxHostLength {
		return "", fmt.Sprintf("主机地址不能超过 %d 个字符", MaxHostLength)
	}
	if strings.Contains(trimmed, "://") ||
		strings.Contains(trimmed, "/") ||
		strings.Contains(trimmed, "?") ||
		strings.Contains(trimmed, "#") ||
		reWhitespace.MatchString(trimmed) {
		return "", "只填写 IP 或主机名，不要带协议或路径"
	}
	if IsValidIPv4(trimmed) {
		return trimmed, ""
	}
	if reIPv6Bracket.MatchString(trimmed) || reHostname.MatchString(trimmed) {
		return trimmed, ""
	}
	return "", "主机地址格式不合法"
}

func ExtractSafeProxyTargetPath(rawTailWithQuery string) (string, string) {
	normalized := rawTailWithQuery
	if !strings.HasPrefix(normalized, "/") {
		normalized = "/" + normalized
	}
	pathname := normalized
	if qIdx := strings.IndexByte(normalized, '?'); qIdx >= 0 {
		pathname = normalized[:qIdx]
	}
	if !strings.HasPrefix(pathname, "/api/") && pathname != "/api" {
		return "", "代理只允许访问 /api/ 路径"
	}
	if pathname == "/api/hosts" || strings.HasPrefix(pathname, "/api/hosts/") {
		return "", "禁止通过代理嵌套访问主机管理接口"
	}
	if strings.Contains(pathname, "..") {
		return "", "代理路径包含非法段"
	}
	return normalized, ""
}

func BuildProxyTargetURL(host string, port int, targetPathAndQuery string) string {
	formatted := host
	if strings.Contains(host, ":") && !strings.HasPrefix(host, "[") {
		formatted = "[" + host + "]"
	}
	return fmt.Sprintf("http://%s:%d%s", formatted, port, targetPathAndQuery)
}

func netmaskString(mask net.IPMask) string {
	if len(mask) == 4 {
		return net.IP(mask).String()
	}
	return ""
}
