package caddy

import (
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const (
	ManagedStart   = "# hostdeck:rules:start"
	ManagedEnd     = "# hostdeck:rules:end"
	ManagedNotice  = "# 本区域由 hostdeck 生成，手工改动会在下次应用时被覆盖。"
	DisabledPrefix = "# [disabled] "
	MetaPrefix     = "# hostdeck:meta "
	indent         = "\t"
)

type Rule struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Note        string  `json:"note"`
	MatchKind   string  `json:"matchKind"`
	Host        *string `json:"host"`
	PathPrefix  *string `json:"pathPrefix"`
	StripPrefix bool    `json:"stripPrefix"`
	Upstream    string  `json:"upstream"`
	Enabled     bool    `json:"enabled"`
	SortOrder   int     `json:"sortOrder"`
}

type ExternalRule struct {
	ID          string  `json:"id"`
	MatchKind   string  `json:"matchKind"`
	Host        *string `json:"host"`
	PathPrefix  *string `json:"pathPrefix"`
	StripPrefix bool    `json:"stripPrefix"`
	Upstream    string  `json:"upstream"`
	Line        int     `json:"line"`
}

type Certificate struct {
	Listen          []string `json:"listen"`
	CertFile        string   `json:"certFile"`
	KeyFile         *string  `json:"keyFile"`
	Subject         *string  `json:"subject"`
	Issuer          *string  `json:"issuer"`
	SubjectAltNames []string `json:"subjectAltNames"`
	ValidFrom       *string  `json:"validFrom"`
	ValidTo         *string  `json:"validTo"`
	Fingerprint256  *string  `json:"fingerprint256"`
	SerialNumber    *string  `json:"serialNumber"`
	Error           *string  `json:"error"`
}

type RuleInput struct {
	ID          *string `json:"id,omitempty"`
	Name        string  `json:"name"`
	Note        string  `json:"note"`
	MatchKind   string  `json:"matchKind"`
	Host        *string `json:"host"`
	PathPrefix  *string `json:"pathPrefix"`
	StripPrefix bool    `json:"stripPrefix"`
	Upstream    string  `json:"upstream"`
	Enabled     bool    `json:"enabled"`
}

type Status struct {
	ProcessRunning       bool    `json:"processRunning"`
	Version              *string `json:"version"`
	ConfigFile           string  `json:"configFile"`
	BinaryPath           string  `json:"binaryPath"`
	LaunchdLabel         string  `json:"launchdLabel"`
	AdminURL             string  `json:"adminUrl"`
	AdminReachable       bool    `json:"adminReachable"`
	ManagedRegionPresent bool    `json:"managedRegionPresent"`
	ReadAt               float64 `json:"readAt"`
}

type RulesResponse struct {
	Status             Status         `json:"status"`
	Rules              []Rule         `json:"rules"`
	ExternalRules      []ExternalRule `json:"externalRules"`
	Certificates       []Certificate  `json:"certificates"`
	UnsupportedLines   int            `json:"unsupportedLines"`
	UnsupportedSamples []string       `json:"unsupportedSamples"`
	RawContent         string         `json:"rawContent"`
	FileFingerprint    string         `json:"fileFingerprint"`
	PreviewText        string         `json:"previewText"`
	Writable           bool           `json:"writable"`
	BlockedReason      *string        `json:"blockedReason"`
}

type ValidateInput struct {
	Mode                string      `json:"mode"`
	Rules               []RuleInput `json:"rules,omitempty"`
	RawContent          string      `json:"rawContent,omitempty"`
	ExpectedFingerprint *string     `json:"expectedFingerprint,omitempty"`
}

type ValidateResult struct {
	Valid       bool     `json:"valid"`
	Message     string   `json:"message"`
	Errors      []string `json:"errors"`
	PreviewText string   `json:"previewText"`
}

type ApplyInput struct {
	Mode                string      `json:"mode"`
	Rules               []RuleInput `json:"rules,omitempty"`
	RawContent          string      `json:"rawContent,omitempty"`
	ExpectedFingerprint string      `json:"expectedFingerprint"`
}

type ApplyResult struct {
	Message    string  `json:"message"`
	VersionID  string  `json:"versionId"`
	AppliedAt  int64   `json:"appliedAt"`
	RuleCount  int     `json:"ruleCount"`
	Verified   bool    `json:"verified"`
	BackupFile *string `json:"backupFile"`
}

type ServiceActionBody struct {
	Action string `json:"action"`
}

type parsedRule struct {
	id          string
	matchKind   string
	host        *string
	pathPrefix  *string
	stripPrefix bool
	upstream    string
	origin      string
	line        int
}

type tlsBinding struct {
	listen   []string
	certFile string
	keyFile  *string
}

var (
	reReverseProxy  = regexp.MustCompile(`^reverse_proxy\s+(\S+)$`)
	reHandlePath    = regexp.MustCompile(`^handle_path\s+(\S+)\s*\{$`)
	reHandle        = regexp.MustCompile(`^handle\s+(\S+)\s*\{$`)
	reHandleMatcher = regexp.MustCompile(`^handle\s+@(\S+)\s*\{$`)
	reMatcherHost   = regexp.MustCompile(`^@(\S+)\s+host\s+(\S+)$`)
	reForbiddenChar = regexp.MustCompile("[" + `\s{}#` + "`\"']")
	reHostAllowed   = regexp.MustCompile(`^[A-Za-z0-9.*-]+$`)
	reUpstream      = regexp.MustCompile(`^(?:https?://)?(\[[^\]]+\]|[^:]+):(\d{1,5})$`)
	reIPv4          = regexp.MustCompile(`^(\d{1,3})(\.\d{1,3}){3}$`)
	reIPv6Bracket   = regexp.MustCompile(`^\[[0-9A-Fa-f:.]+\]$`)
	reDomain        = regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$`)
	reNonAlnum      = regexp.MustCompile(`[^A-Za-z0-9]`)
)

func sha256Text(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

func splitLines(text string) []string {
	lines := strings.Split(text, "\n")
	for i, l := range lines {
		lines[i] = strings.TrimSuffix(l, "\r")
	}
	return lines
}

func isIgnorable(trimmed string) bool {
	return trimmed == "" || strings.HasPrefix(trimmed, "#")
}

func stripComment(line string) string {
	if idx := strings.IndexByte(line, '#'); idx >= 0 {
		return line[:idx]
	}
	return line
}

func findBlockEnd(lines []string, startIndex int) int {
	depth := 0
	for i := startIndex; i < len(lines); i++ {
		for _, ch := range stripComment(lines[i]) {
			if ch == '{' {
				depth++
			} else if ch == '}' {
				depth--
				if depth == 0 {
					return i
				}
			}
		}
	}
	return -1
}

type managedRegionInfo struct {
	startLine int
	endLine   int
	bodyText  string
}

func findManagedRegion(lines []string) (startLine, endLine int, ok bool) {
	startIdx, endIdx := -1, -1
	for i, l := range lines {
		t := strings.TrimSpace(l)
		if startIdx < 0 && t == ManagedStart {
			startIdx = i
		} else if endIdx < 0 && t == ManagedEnd {
			endIdx = i
		}
	}
	if startIdx < 0 || endIdx < 0 || endIdx <= startIdx {
		return 0, 0, false
	}
	return startIdx + 1, endIdx + 1, true
}

func extractManagedRegionBody(text string) *managedRegionInfo {
	lines := splitLines(text)
	startLine, endLine, ok := findManagedRegion(lines)
	if !ok {
		return nil
	}
	return &managedRegionInfo{
		startLine: startLine,
		endLine:   endLine,
		bodyText:  strings.Join(lines[startLine:endLine-1], "\n"),
	}
}

func replaceManagedRegion(text, body string) (string, bool) {
	lines := strings.Split(text, "\n")
	startIdx := -1
	for i, l := range lines {
		if strings.TrimSpace(l) == ManagedStart {
			startIdx = i
			break
		}
	}
	if startIdx < 0 {
		return text, false
	}
	endIdx := -1
	for i := startIdx + 1; i < len(lines); i++ {
		if strings.TrimSpace(lines[i]) == ManagedEnd {
			endIdx = i
			break
		}
	}
	if endIdx < 0 {
		return text, false
	}

	cr := ""
	if strings.HasSuffix(lines[startIdx], "\r") {
		cr = "\r"
	}
	var bodyLines []string
	if body != "" {
		bodyLines = strings.Split(body, "\n")
		if len(bodyLines) > 0 && bodyLines[len(bodyLines)-1] == "" {
			bodyLines = bodyLines[:len(bodyLines)-1]
		}
	}
	next := make([]string, 0, len(lines)+len(bodyLines))
	next = append(next, lines[:startIdx+1]...)
	for _, bl := range bodyLines {
		next = append(next, bl+cr)
	}
	next = append(next, lines[endIdx:]...)
	return strings.Join(next, "\n"), true
}

func parseCaddyfileSnippet(text string) (rules []parsedRule, unsupportedCount int) {
	lines := splitLines(text)
	idCounts := make(map[string]int)

	addRule := func(kind string, host, pathPrefix *string, stripPrefix bool, upstream string, line int) {
		base := "path:"
		if kind == "host" {
			h := ""
			if host != nil {
				h = *host
			}
			base = "host:" + h
		} else if pathPrefix != nil {
			base = "path:" + *pathPrefix
		}
		idCounts[base]++
		cnt := idCounts[base]
		id := base
		if cnt > 1 {
			id = fmt.Sprintf("%s#%d", base, cnt)
		}
		rules = append(rules, parsedRule{
			id:          id,
			matchKind:   kind,
			host:        host,
			pathPrefix:  pathPrefix,
			stripPrefix: stripPrefix,
			upstream:    upstream,
			origin:      "external",
			line:        line,
		})
	}

	addHandleRule := func(openIdx int, kind string, host, pathPrefix *string, stripPrefix bool) int {
		end := findBlockEnd(lines, openIdx)
		var body []string
		if end >= 0 {
			for i := openIdx + 1; i < end; i++ {
				t := strings.TrimSpace(lines[i])
				if !isIgnorable(t) {
					body = append(body, t)
				}
			}
		}
		if len(body) == 1 {
			if m := reReverseProxy.FindStringSubmatch(body[0]); len(m) == 2 {
				addRule(kind, host, pathPrefix, stripPrefix, m[1], openIdx+1)
				if end < 0 {
					return len(lines)
				}
				return end + 1
			}
		}
		unsupportedCount += 1 + len(body)
		if end < 0 {
			return len(lines)
		}
		return end + 1
	}

	scanSiteBody := func(startIdx int) int {
		matcherHosts := make(map[string]string)
		i := startIdx
		for i < len(lines) {
			header := strings.TrimSpace(lines[i])
			if isIgnorable(header) {
				i++
				continue
			}
			if header == "}" {
				return i + 1
			}
			if m := reHandlePath.FindStringSubmatch(header); len(m) == 2 {
				p := m[1]
				i = addHandleRule(i, "path", nil, &p, true)
				continue
			}
			if m := reHandle.FindStringSubmatch(header); len(m) == 2 && strings.HasPrefix(m[1], "/") {
				p := m[1]
				i = addHandleRule(i, "path", nil, &p, false)
				continue
			}
			if m := reMatcherHost.FindStringSubmatch(header); len(m) == 3 {
				matcherHosts[m[1]] = m[2]
				i++
				continue
			}
			if m := reHandleMatcher.FindStringSubmatch(header); len(m) == 2 {
				host, ok := matcherHosts[m[1]]
				if !ok {
					unsupportedCount++
					end := findBlockEnd(lines, i)
					if end < 0 {
						return len(lines)
					}
					i = end + 1
					continue
				}
				h := host
				i = addHandleRule(i, "host", &h, nil, false)
				continue
			}
			if header == "tls" || strings.HasPrefix(header, "tls ") {
				i++
				continue
			}
			unsupportedCount++
			if strings.HasSuffix(header, "{") {
				end := findBlockEnd(lines, i)
				if end < 0 {
					return len(lines)
				}
				i = end + 1
				continue
			}
			i++
		}
		return len(lines)
	}

	i := 0
	for i < len(lines) {
		header := strings.TrimSpace(lines[i])
		if isIgnorable(header) {
			i++
			continue
		}
		if header == "{" {
			end := findBlockEnd(lines, i)
			if end < 0 {
				break
			}
			i = end + 1
			continue
		}
		if strings.HasSuffix(header, "{") {
			i = scanSiteBody(i + 1)
			continue
		}
		unsupportedCount++
		i++
	}
	return rules, unsupportedCount
}

func defaultRuleLabel(kind string, host, pathPrefix *string) string {
	if kind == "host" {
		if host != nil {
			return *host
		}
		return ""
	}
	if pathPrefix != nil {
		return *pathPrefix
	}
	return ""
}

func hashSuffix(value string) string {
	var hash uint32 = 0x811c9dc5
	for _, r := range value {
		hash ^= uint32(r)
		hash *= 0x01000193
	}
	return fmt.Sprintf("%08x", hash)[:4]
}

func caddyMatcherName(id string) string {
	alnum := reNonAlnum.ReplaceAllString(id, "")
	if len(alnum) > 13 {
		alnum = alnum[:13]
	}
	return "hd_" + alnum + hashSuffix(id)
}

func generateManagedRules(rules []Rule) string {
	if len(rules) == 0 {
		return ""
	}
	sorted := make([]Rule, len(rules))
	copy(sorted, rules)
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].SortOrder != sorted[j].SortOrder {
			return sorted[i].SortOrder < sorted[j].SortOrder
		}
		return sorted[i].ID < sorted[j].ID
	})

	lines := []string{indent + ManagedNotice}
	for _, r := range sorted {
		label := defaultRuleLabel(r.MatchKind, r.Host, r.PathPrefix)
		customName := strings.TrimSpace(r.Name) != "" && r.Name != label
		customNote := strings.TrimSpace(r.Note) != ""
		if customName || customNote {
			name := r.Name
			if name == "" {
				name = label
			}
			metaJSON, _ := json.Marshal(struct {
				Name string `json:"name"`
				Note string `json:"note"`
			}{Name: name, Note: r.Note})
			lines = append(lines, indent+MetaPrefix+string(metaJSON))
		}
		var ruleLines []string
		if r.MatchKind == "host" {
			matcher := caddyMatcherName(r.ID)
			h := ""
			if r.Host != nil {
				h = *r.Host
			}
			ruleLines = append(ruleLines, fmt.Sprintf("@%s host %s", matcher, h))
			ruleLines = append(ruleLines, fmt.Sprintf("handle @%s {", matcher))
		} else {
			dir := "handle"
			if r.StripPrefix {
				dir = "handle_path"
			}
			p := ""
			if r.PathPrefix != nil {
				p = *r.PathPrefix
			}
			ruleLines = append(ruleLines, fmt.Sprintf("%s %s {", dir, p))
		}
		ruleLines = append(ruleLines, "\treverse_proxy "+r.Upstream)
		ruleLines = append(ruleLines, "}")

		for _, rl := range ruleLines {
			if r.Enabled {
				lines = append(lines, indent+rl)
			} else {
				lines = append(lines, indent+DisabledPrefix+rl)
			}
		}
	}
	return strings.Join(lines, "\n") + "\n"
}

func parseManagedRegionRules(bodyText string, regionStartLine int) ([]Rule, int) {
	lines := splitLines(bodyText)
	rules := make([]Rule, 0)
	idCounts := make(map[string]int)
	unsupportedLines := 0

	type metaInfo struct {
		name string
		note string
	}
	var pendingMeta *metaInfo

	appendSnippet := func(snippet string, enabled bool) {
		parsed, unsup := parseCaddyfileSnippet(":0 {\n" + snippet + "\n}")
		unsupportedLines += unsup
		for _, item := range parsed {
			base := "path:"
			if item.matchKind == "host" {
				h := ""
				if item.host != nil {
					h = *item.host
				}
				base = "host:" + h
			} else if item.pathPrefix != nil {
				base = "path:" + *item.pathPrefix
			}
			idCounts[base]++
			cnt := idCounts[base]
			defaultName := defaultRuleLabel(item.matchKind, item.host, item.pathPrefix)
			name := defaultName
			note := ""
			if pendingMeta != nil {
				if strings.TrimSpace(pendingMeta.name) != "" {
					name = strings.TrimSpace(pendingMeta.name)
				}
				note = pendingMeta.note
			}
			rules = append(rules, Rule{
				ID:          fmt.Sprintf("%s#%d", base, cnt),
				Name:        name,
				Note:        note,
				MatchKind:   item.matchKind,
				Host:        item.host,
				PathPrefix:  item.pathPrefix,
				StripPrefix: item.stripPrefix,
				Upstream:    item.upstream,
				Enabled:     enabled,
				SortOrder:   len(rules),
			})
			pendingMeta = nil
		}
	}

	disabledTrim := strings.TrimRight(DisabledPrefix, " ")
	i := 0
	for i < len(lines) {
		trimmed := strings.TrimSpace(lines[i])
		if trimmed == "" {
			i++
			continue
		}
		if strings.HasPrefix(trimmed, MetaPrefix) {
			var raw struct {
				Name string `json:"name"`
				Note string `json:"note"`
			}
			if json.Unmarshal([]byte(strings.TrimPrefix(trimmed, MetaPrefix)), &raw) == nil {
				pendingMeta = &metaInfo{name: raw.Name, note: raw.Note}
			}
			i++
			continue
		}
		if strings.HasPrefix(trimmed, disabledTrim) {
			var disabledLines []string
			for i < len(lines) {
				cur := strings.TrimSpace(lines[i])
				if !strings.HasPrefix(cur, disabledTrim) {
					break
				}
				if strings.HasPrefix(cur, DisabledPrefix) {
					disabledLines = append(disabledLines, strings.TrimPrefix(cur, DisabledPrefix))
				} else {
					disabledLines = append(disabledLines, strings.TrimPrefix(cur, disabledTrim))
				}
				i++
			}
			appendSnippet(strings.Join(disabledLines, "\n"), false)
			pendingMeta = nil
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			i++
			continue
		}

		var activeLines []string
		if reMatcherHost.MatchString(trimmed) {
			activeLines = append(activeLines, lines[i])
			i++
		}
		if i < len(lines) {
			hdr := strings.TrimSpace(lines[i])
			if strings.HasSuffix(hdr, "{") {
				end := findBlockEnd(lines, i)
				sliceEnd := len(lines)
				if end >= 0 {
					sliceEnd = end + 1
				}
				for j := i; j < sliceEnd; j++ {
					activeLines = append(activeLines, lines[j])
				}
				i = sliceEnd
			} else {
				activeLines = append(activeLines, lines[i])
				i++
			}
		}
		appendSnippet(strings.Join(activeLines, "\n"), true)
		pendingMeta = nil
	}
	return rules, unsupportedLines
}

// --- Validation ---

func validateCaddyHost(value string) string {
	if value == "" {
		return "域名不能为空"
	}
	if len(value) > 253 {
		return "域名长度不能超过 253 个字符"
	}
	if reForbiddenChar.MatchString(value) || strings.Contains(value, "/") || strings.Contains(value, ":") {
		return "域名不能包含空白、斜杠、冒号、引号、花括号、井号或反引号"
	}
	if !reHostAllowed.MatchString(value) {
		return "域名只能包含字母、数字、点、连字符和通配符"
	}
	if strings.HasPrefix(value, ".") || strings.HasPrefix(value, "-") || strings.HasSuffix(value, ".") || strings.HasSuffix(value, "-") {
		return "域名不能以点或连字符开头或结尾"
	}
	return ""
}

func validateCaddyPathPrefix(value string) string {
	if value == "" {
		return "路径不能为空"
	}
	if len(value) > 512 {
		return "路径长度不能超过 512 个字符"
	}
	if !strings.HasPrefix(value, "/") {
		return "路径必须以 / 开头"
	}
	if reForbiddenChar.MatchString(value) {
		return "路径不能包含空白、引号、花括号、井号或反引号"
	}
	return ""
}

func isIPv4(v string) bool {
	if !reIPv4.MatchString(v) {
		return false
	}
	for _, part := range strings.Split(v, ".") {
		n, err := strconv.Atoi(part)
		if err != nil || n > 255 {
			return false
		}
	}
	return true
}

func validateCaddyUpstream(value string) string {
	if value == "" {
		return "上游地址不能为空"
	}
	if strings.ContainsAny(value, " \t\r\n") {
		return "上游地址不能包含空白"
	}
	if strings.ContainsAny(value, "{}#`\"'") {
		return "上游地址不能包含引号、花括号、井号或反引号"
	}
	m := reUpstream.FindStringSubmatch(value)
	if len(m) != 3 {
		return "上游地址必须是 host:port、http://host:port 或 https://host:port"
	}
	port, err := strconv.Atoi(m[2])
	if err != nil || port < 1 || port > 65535 {
		return "端口必须是 1 到 65535 之间的整数"
	}
	host := m[1]
	if isIPv4(host) || reIPv6Bracket.MatchString(host) || reDomain.MatchString(host) {
		return ""
	}
	return "主机名必须是 IPv4、[IPv6] 或合法域名"
}

func normalizeCaddyPathPrefix(value string) string {
	s := strings.TrimRight(value, "*")
	if len(s) <= 1 {
		return s
	}
	return strings.TrimRight(s, "/")
}

func prefixesOverlap(left, right string) bool {
	if left == "/" || right == "/" {
		return true
	}
	return left == right || strings.HasPrefix(left, right+"/") || strings.HasPrefix(right, left+"/")
}

func normalizeAndValidateDraftRules(inputs []RuleInput) ([]Rule, []string) {
	var errs []string
	normalized := make([]Rule, 0, len(inputs))
	seenMatches := make(map[string]string)
	type pathEntry struct {
		name string
		raw  string
		norm string
	}
	var pathEntries []pathEntry

	for idx, raw := range inputs {
		name := strings.TrimSpace(raw.Name)
		label := name
		if label == "" {
			label = fmt.Sprintf("第 %d 条规则", idx+1)
		}
		if len(name) == 0 || len([]rune(name)) > 60 {
			errs = append(errs, label+"：名称长度须在 1 到 60 个字符之间")
		}

		var host, pathPrefix *string
		if raw.MatchKind == "host" {
			if raw.PathPrefix != nil && *raw.PathPrefix != "" {
				errs = append(errs, label+"：host 匹配不能同时填写路径前缀")
			}
			h := ""
			if raw.Host != nil {
				h = strings.TrimSpace(*raw.Host)
			}
			if msg := validateCaddyHost(h); msg != "" {
				errs = append(errs, label+"："+msg)
			}
			host = &h
		} else if raw.MatchKind == "path" {
			if raw.Host != nil && *raw.Host != "" {
				errs = append(errs, label+"：路径匹配不能同时填写域名")
			}
			p := ""
			if raw.PathPrefix != nil {
				p = strings.TrimSpace(*raw.PathPrefix)
			}
			if msg := validateCaddyPathPrefix(p); msg != "" {
				errs = append(errs, label+"："+msg)
			}
			pathPrefix = &p
		} else {
			errs = append(errs, label+"：不支持的匹配类型")
		}

		upstream := strings.TrimSpace(raw.Upstream)
		if msg := validateCaddyUpstream(upstream); msg != "" {
			errs = append(errs, label+"："+msg)
		}

		id := fmt.Sprintf("draft_%d_%s", idx, caddyMatcherName(fmt.Sprintf("%d_%s", idx, label)))
		if raw.ID != nil && *raw.ID != "" {
			id = *raw.ID
		}
		finalName := name
		if finalName == "" {
			finalName = label
		}
		item := Rule{
			ID:          id,
			Name:        finalName,
			Note:        strings.TrimSpace(raw.Note),
			MatchKind:   raw.MatchKind,
			Host:        host,
			PathPrefix:  pathPrefix,
			StripPrefix: raw.MatchKind == "path" && raw.StripPrefix,
			Upstream:    upstream,
			Enabled:     raw.Enabled,
			SortOrder:   idx,
		}

		key := "path:"
		if item.MatchKind == "host" && item.Host != nil {
			key = "host:" + *item.Host
		} else if item.PathPrefix != nil {
			key = "path:" + *item.PathPrefix
		}
		if dup, exists := seenMatches[key]; exists {
			errs = append(errs, fmt.Sprintf("%s：与「%s」使用了相同的匹配条件", label, dup))
		} else {
			seenMatches[key] = item.Name
		}

		if item.MatchKind == "path" && item.PathPrefix != nil {
			norm := normalizeCaddyPathPrefix(*item.PathPrefix)
			for _, ex := range pathEntries {
				if prefixesOverlap(norm, ex.norm) {
					errs = append(errs, fmt.Sprintf("%s：路径前缀 %s 与「%s」（%s）重叠", label, *item.PathPrefix, ex.name, ex.raw))
				}
			}
			pathEntries = append(pathEntries, pathEntry{name: item.Name, raw: *item.PathPrefix, norm: norm})
		}

		normalized = append(normalized, item)
	}
	return normalized, errs
}

// --- Caddy JSON extraction ---

func asMap(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func asStringSlice(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		if s, ok := item.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

type proxyActions struct {
	upstreams       []string
	stripPathPrefix *string
}

func collectProxyActions(handlers any, out *proxyActions) {
	arr, ok := handlers.([]any)
	if !ok {
		return
	}
	for _, item := range arr {
		h := asMap(item)
		if h == nil {
			continue
		}
		kind, _ := h["handler"].(string)
		switch kind {
		case "subroute":
			if routes, ok := h["routes"].([]any); ok {
				for _, ri := range routes {
					if r := asMap(ri); r != nil {
						collectProxyActions(r["handle"], out)
					}
				}
			}
		case "rewrite":
			if sp, ok := h["strip_path_prefix"].(string); ok {
				out.stripPathPrefix = &sp
			}
		case "reverse_proxy":
			if ups, ok := h["upstreams"].([]any); ok {
				transport := asMap(h["transport"])
				hasTLS := transport != nil && asMap(transport["tls"]) != nil
				for _, ui := range ups {
					u := asMap(ui)
					if u == nil {
						continue
					}
					dial, ok := u["dial"].(string)
					if !ok {
						continue
					}
					if hasTLS {
						out.upstreams = append(out.upstreams, "https://"+dial)
					} else {
						out.upstreams = append(out.upstreams, dial)
					}
				}
			}
		}
	}
}

func findMatchingLine(lines []string, needles ...string) int {
	for _, needle := range needles {
		if needle == "" {
			continue
		}
		for i, l := range lines {
			if strings.Contains(l, needle) {
				return i + 1
			}
		}
	}
	return 1
}

func extractRulesFromCaddyJSON(cfg any, sourceText, origin string) []parsedRule {
	root := asMap(cfg)
	apps := asMap(root["apps"])
	httpApp := asMap(apps["http"])
	servers := asMap(httpApp["servers"])
	if servers == nil {
		return nil
	}

	lines := splitLines(sourceText)
	rules := make([]parsedRule, 0)
	idCounts := make(map[string]int)

	pushRule := func(kind string, host, pathPrefix *string, stripPrefix bool, upstream string) {
		base := "path:"
		needle := ""
		if kind == "host" && host != nil {
			base = "host:" + *host
			needle = *host
		} else if pathPrefix != nil {
			base = "path:" + *pathPrefix
			needle = *pathPrefix
		}
		idCounts[base]++
		cnt := idCounts[base]
		line := findMatchingLine(lines, needle, upstream)
		rules = append(rules, parsedRule{
			id:          fmt.Sprintf("%s:%s#%d", origin, base, cnt),
			matchKind:   kind,
			host:        host,
			pathPrefix:  pathPrefix,
			stripPrefix: stripPrefix,
			upstream:    upstream,
			origin:      origin,
			line:        line,
		})
	}

	var visitRoutes func(routeList any)
	visitRoutes = func(routeList any) {
		arr, ok := routeList.([]any)
		if !ok {
			return
		}
		for _, item := range arr {
			route := asMap(item)
			if route == nil {
				continue
			}
			matches, _ := route["match"].([]any)
			if len(matches) == 0 {
				if handles, ok := route["handle"].([]any); ok {
					for _, hi := range handles {
						h := asMap(hi)
						if h != nil && h["handler"] == "subroute" {
							visitRoutes(h["routes"])
						}
					}
				}
				continue
			}
			if len(matches) != 1 {
				continue
			}
			match := asMap(matches[0])
			if match == nil {
				continue
			}
			hosts := asStringSlice(match["host"])
			paths := asStringSlice(match["path"])
			var actions proxyActions
			collectProxyActions(route["handle"], &actions)
			if len(actions.upstreams) != 1 {
				continue
			}
			upstream := actions.upstreams[0]

			if len(hosts) == 1 && len(paths) == 0 && len(match) == 1 {
				h := hosts[0]
				pushRule("host", &h, nil, false, upstream)
			} else if len(paths) == 1 && len(hosts) == 0 && len(match) == 1 {
				p := paths[0]
				pushRule("path", nil, &p, actions.stripPathPrefix != nil, upstream)
			}
		}
	}

	// Deterministic iteration over servers
	serverNames := make([]string, 0, len(servers))
	for k := range servers {
		serverNames = append(serverNames, k)
	}
	sort.Strings(serverNames)
	for _, k := range serverNames {
		if srv := asMap(servers[k]); srv != nil {
			visitRoutes(srv["routes"])
		}
	}
	return rules
}

func extractTLSBindingsFromCaddyJSON(cfg any) []tlsBinding {
	root := asMap(cfg)
	tlsObj := asMap(root["tls"])
	certsObj := asMap(tlsObj["certificates"])
	loadFiles, _ := certsObj["load_files"].([]any)
	apps := asMap(root["apps"])
	httpApp := asMap(apps["http"])
	servers := asMap(httpApp["servers"])

	tagToListens := make(map[string]map[string]struct{})
	for _, srvItem := range servers {
		srv := asMap(srvItem)
		if srv == nil {
			continue
		}
		listens := asStringSlice(srv["listen"])
		policies, _ := srv["tls_connection_policies"].([]any)
		for _, pi := range policies {
			pol := asMap(pi)
			sel := asMap(pol["certificate_selection"])
			for _, tag := range asStringSlice(sel["any_tag"]) {
				if tagToListens[tag] == nil {
					tagToListens[tag] = make(map[string]struct{})
				}
				for _, addr := range listens {
					tagToListens[tag][addr] = struct{}{}
				}
			}
		}
	}

	type acc struct {
		certFile string
		keyFile  *string
		listens  map[string]struct{}
	}
	byKey := make(map[string]*acc)
	var order []string

	for _, item := range loadFiles {
		entry := asMap(item)
		if entry == nil {
			continue
		}
		certFile, ok := entry["certificate"].(string)
		if !ok || certFile == "" {
			continue
		}
		var keyFile *string
		kfStr := ""
		if kf, ok := entry["key"].(string); ok {
			keyFile = &kf
			kfStr = kf
		}
		id := certFile + "\x00" + kfStr
		rec := byKey[id]
		if rec == nil {
			rec = &acc{certFile: certFile, keyFile: keyFile, listens: make(map[string]struct{})}
			byKey[id] = rec
			order = append(order, id)
		}
		for _, tag := range asStringSlice(entry["tags"]) {
			for addr := range tagToListens[tag] {
				rec.listens[addr] = struct{}{}
			}
		}
	}

	out := make([]tlsBinding, 0, len(order))
	for _, id := range order {
		rec := byKey[id]
		listens := make([]string, 0, len(rec.listens))
		for addr := range rec.listens {
			listens = append(listens, addr)
		}
		sort.Strings(listens)
		out = append(out, tlsBinding{
			listen:   listens,
			certFile: rec.certFile,
			keyFile:  rec.keyFile,
		})
	}
	return out
}

func readCertificateDetails(bindings []tlsBinding) []Certificate {
	out := make([]Certificate, 0, len(bindings))
	for _, b := range bindings {
		listens := b.listen
		if listens == nil {
			listens = make([]string, 0)
		}
		raw, err := os.ReadFile(b.certFile)
		if err != nil {
			msg := fmt.Sprintf("读取或解析证书失败（%s）：%s", b.certFile, err.Error())
			out = append(out, Certificate{
				Listen:          listens,
				CertFile:        b.certFile,
				KeyFile:         b.keyFile,
				SubjectAltNames: make([]string, 0),
				Error:           &msg,
			})
			continue
		}
		block, _ := pem.Decode(raw)
		if block == nil {
			msg := fmt.Sprintf("读取或解析证书失败（%s）：无效的 PEM 证书", b.certFile)
			out = append(out, Certificate{
				Listen:          listens,
				CertFile:        b.certFile,
				KeyFile:         b.keyFile,
				SubjectAltNames: make([]string, 0),
				Error:           &msg,
			})
			continue
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			msg := fmt.Sprintf("读取或解析证书失败（%s）：%s", b.certFile, err.Error())
			out = append(out, Certificate{
				Listen:          listens,
				CertFile:        b.certFile,
				KeyFile:         b.keyFile,
				SubjectAltNames: make([]string, 0),
				Error:           &msg,
			})
			continue
		}
		subj := cert.Subject.String()
		iss := cert.Issuer.String()
		vf := cert.NotBefore.UTC().Format("Jan _2 15:04:05 2006 GMT")
		vt := cert.NotAfter.UTC().Format("Jan _2 15:04:05 2006 GMT")
		sum := sha256.Sum256(cert.Raw)
		hexParts := make([]string, len(sum))
		for i, by := range sum {
			hexParts[i] = fmt.Sprintf("%02X", by)
		}
		fp := strings.Join(hexParts, ":")
		serial := fmt.Sprintf("%X", cert.SerialNumber)

		sans := make([]string, 0, len(cert.DNSNames)+len(cert.IPAddresses))
		for _, dns := range cert.DNSNames {
			sans = append(sans, "DNS:"+dns)
		}
		for _, ip := range cert.IPAddresses {
			sans = append(sans, "IP Address:"+ip.String())
		}
		out = append(out, Certificate{
			Listen:          listens,
			CertFile:        b.certFile,
			KeyFile:         b.keyFile,
			Subject:         strPtrNonEmpty(subj),
			Issuer:          strPtrNonEmpty(iss),
			SubjectAltNames: sans,
			ValidFrom:       &vf,
			ValidTo:         &vt,
			Fingerprint256:  &fp,
			SerialNumber:    &serial,
			Error:           nil,
		})
	}
	return out
}

func strPtrNonEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
