package flclash

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

const (
	maxRulesPerSet       = 3000
	maxSlugLength        = 48
	maxRuleValueLength   = 256
	maxConnections       = 200
	defaultDelayTestURL  = "https://www.gstatic.com/generate_204"
	defaultDelayTimeout  = 5000
	profileNodesLimit    = 300
	maxFileChars         = 2_000_000
	matchedPreviewLimit  = 50
	geoPreviewLimit      = 30
	mmdbGroupLimit       = 500
	inlineProviderID     = "__inline__"
)

var (
	reSlugPattern      = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,47}$`)
	reNonSlugChars     = regexp.MustCompile(`[^a-z0-9-]+`)
	reMultiDash        = regexp.MustCompile(`-+`)
	reDelayURL         = regexp.MustCompile(`(?i)^https?://\S+$`)
	reSafeProviderID   = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
	reNonProviderChars = regexp.MustCompile(`[^A-Za-z0-9._-]+`)
	reTokenPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
)

type Availability struct {
	State   string  `json:"state"`
	Message *string `json:"message"`
}

type StatusCore struct {
	Version *string `json:"version"`
	Meta    *bool   `json:"meta"`
}

type StatusConfig struct {
	Mode       *string `json:"mode"`
	TunEnabled *bool   `json:"tunEnabled"`
	MixedPort  *int    `json:"mixedPort"`
	AllowLan   *bool   `json:"allowLan"`
}

type StatusTraffic struct {
	UploadRate    *float64 `json:"uploadRate"`
	DownloadRate  *float64 `json:"downloadRate"`
	UploadTotal   *float64 `json:"uploadTotal"`
	DownloadTotal *float64 `json:"downloadTotal"`
}

type StatusSections struct {
	Core    Availability `json:"core"`
	Config  Availability `json:"config"`
	Traffic Availability `json:"traffic"`
}

type StatusResponse struct {
	SampledAt        int64          `json:"sampledAt"`
	Availability     Availability   `json:"availability"`
	ClientKind       string         `json:"clientKind"`
	ControllerTarget *string        `json:"controllerTarget"`
	Core             StatusCore     `json:"core"`
	Config           StatusConfig   `json:"config"`
	Traffic          StatusTraffic  `json:"traffic"`
	Sections         StatusSections `json:"sections"`
}

type ProxyDelayHistory struct {
	Time  string  `json:"time"`
	Delay float64 `json:"delay"`
}

type ProxyItem struct {
	Name     string              `json:"name"`
	Type     string              `json:"type"`
	Alive    *bool               `json:"alive"`
	Selected *string             `json:"selected"`
	Fixed    *string             `json:"fixed"`
	Members  []string            `json:"members"`
	Delays   []ProxyDelayHistory `json:"delays"`
}

type ProxiesResponse struct {
	SampledAt    int64        `json:"sampledAt"`
	Availability Availability `json:"availability"`
	Proxies      []ProxyItem  `json:"proxies"`
}

type SetModeBody struct {
	Mode string `json:"mode"`
}

type SelectProxyBody struct {
	Group  string `json:"group"`
	Member string `json:"member"`
}

type UnpinProxyBody struct {
	Group string `json:"group"`
}

type TestDelayBody struct {
	Name      string  `json:"name"`
	IsGroup   bool    `json:"isGroup"`
	URL       *string `json:"url,omitempty"`
	TimeoutMs *int    `json:"timeoutMs,omitempty"`
}

type TestDelayResponse struct {
	Name    string             `json:"name"`
	IsGroup bool               `json:"isGroup"`
	Delay   *float64           `json:"delay"`
	Delays  map[string]float64 `json:"delays,omitempty"`
	Message string             `json:"message"`
}

type ConnectionItem struct {
	ID          string   `json:"id"`
	Source      *string  `json:"source"`
	Destination *string  `json:"destination"`
	Network     *string  `json:"network"`
	Process     *string  `json:"process"`
	Upload      float64  `json:"upload"`
	Download    float64  `json:"download"`
	StartedAt   string   `json:"startedAt"`
	Chains      []string `json:"chains"`
	Rule        *string  `json:"rule"`
	RulePayload *string  `json:"rulePayload"`
}

type ConnectionsResponse struct {
	SampledAt    int64            `json:"sampledAt"`
	Availability Availability     `json:"availability"`
	Total        int              `json:"total"`
	Truncated    bool             `json:"truncated"`
	Limit        *int             `json:"limit,omitempty"`
	Connections  []ConnectionItem `json:"connections"`
}

type ProviderNode struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	Server      string `json:"server"`
	Port        *int   `json:"port"`
	DuplicateOf *int   `json:"duplicateOf"`
}

type ProviderItem struct {
	ID              string         `json:"id"`
	Name            string         `json:"name"`
	ProviderType    *string        `json:"providerType"`
	Updatable       bool           `json:"updatable"`
	URL             *string        `json:"url"`
	UpdatedAt       *int64         `json:"updatedAt"`
	InRuntimeConfig bool           `json:"inRuntimeConfig"`
	UsedByGroups    []string       `json:"usedByGroups"`
	NodeCount       int            `json:"nodeCount"`
	Nodes           []ProviderNode `json:"nodes"`
	NodesTruncated  bool           `json:"nodesTruncated"`
}

type ProvidersResponse struct {
	DataDir    string         `json:"dataDir"`
	ClientKind string         `json:"clientKind"`
	SampledAt  int64          `json:"sampledAt"`
	Providers  []ProviderItem `json:"providers"`
}

type UpdateProvidersBody struct {
	ID *string `json:"id,omitempty"`
}

type ProviderUpdateResult struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Success   bool   `json:"success"`
	NodeCount *int   `json:"nodeCount"`
	UpdatedAt *int64 `json:"updatedAt"`
	Message   string `json:"message"`
}

type UpdateProvidersResponse struct {
	Message      string                 `json:"message"`
	UpdatedCount int                    `json:"updatedCount"`
	FailedCount  int                    `json:"failedCount"`
	Results      []ProviderUpdateResult `json:"results"`
}

type ProviderFileResponse struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	Size      int    `json:"size"`
	Truncated bool   `json:"truncated"`
	Content   string `json:"content"`
}

type EffectiveGroup struct {
	Name           string   `json:"name"`
	Type           string   `json:"type"`
	Use            []string `json:"use"`
	Proxies        []string `json:"proxies"`
	Filter         *string  `json:"filter"`
	ExcludeFilter  *string  `json:"excludeFilter"`
	URL            *string  `json:"url"`
	Interval       *int     `json:"interval"`
	Tolerance      *int     `json:"tolerance"`
	MatchedCount   int      `json:"matchedCount"`
	MatchedPreview []string `json:"matchedPreview"`
}

type EffectiveRule struct {
	Raw       string `json:"raw"`
	Type      string `json:"type"`
	Value     string `json:"value"`
	Target    string `json:"target"`
	NoResolve bool   `json:"noResolve"`
}

type RuleProviderMeta struct {
	Name     string  `json:"name"`
	Type     string  `json:"type"`
	Behavior *string `json:"behavior"`
	Format   *string `json:"format"`
	Path     *string `json:"path"`
	URL      *string `json:"url"`
}

type TargetCount struct {
	Target string `json:"target"`
	Count  int    `json:"count"`
}

type RoutingResponse struct {
	ConfigPath    string             `json:"configPath"`
	SampledAt     int64              `json:"sampledAt"`
	MatchTarget   *string            `json:"matchTarget"`
	RuleProviders []RuleProviderMeta `json:"ruleProviders"`
	Groups        []EffectiveGroup   `json:"groups"`
	Rules         []EffectiveRule    `json:"rules"`
	TargetCounts  []TargetCount      `json:"targetCounts"`
}

type RuntimeConfigResponse struct {
	Path      string `json:"path"`
	Size      int64  `json:"size"`
	Modified  int64  `json:"modified"`
	Truncated bool   `json:"truncated"`
	Content   string `json:"content"`
}

type RuleEntry struct {
	Type      string `json:"type"`
	Value     string `json:"value"`
	NoResolve bool   `json:"noResolve,omitempty"`
	Note      string `json:"note,omitempty"`
}

type RuleSet struct {
	Slug          string      `json:"slug"`
	Name          string      `json:"name"`
	Description   string      `json:"description"`
	DefaultTarget string      `json:"defaultTarget"`
	Rules         []RuleEntry `json:"rules"`
	LocalFilePath string      `json:"localFilePath"`
	CreatedAt     int64       `json:"createdAt"`
	UpdatedAt     int64       `json:"updatedAt"`
}

type RuleSetsResponse struct {
	RuleSetsDir           string    `json:"ruleSetsDir"`
	HasLegacyMergeConfig  bool      `json:"hasLegacyMergeConfig"`
	LegacyCustomRuleCount int       `json:"legacyCustomRuleCount"`
	RuleSets              []RuleSet `json:"ruleSets"`
}

type UpsertRuleSetBody struct {
	Name          string      `json:"name"`
	Description   string      `json:"description"`
	DefaultTarget string      `json:"defaultTarget"`
	Rules         []RuleEntry `json:"rules"`
}

type ImportRuleSetBody struct {
	Source        string  `json:"source"`
	TargetFilter  string  `json:"targetFilter,omitempty"`
	Slug          string  `json:"slug,omitempty"`
	Name          string  `json:"name,omitempty"`
	Description   string  `json:"description,omitempty"`
	DefaultTarget *string `json:"defaultTarget,omitempty"`
	MergeExisting *bool   `json:"mergeExisting,omitempty"`
}

type ImportRuleSetResponse struct {
	Message       string   `json:"message"`
	ImportedSlugs []string `json:"importedSlugs"`
	ImportedCount int      `json:"importedCount"`
}

type LanSubscriptionResponse struct {
	Enabled          bool    `json:"enabled"`
	SubscriptionPath *string `json:"subscriptionPath"`
	AllowLan         *bool   `json:"allowLan"`
	ProxyPort        *int    `json:"proxyPort"`
	ProxyType        *string `json:"proxyType"`
	NodeName         string  `json:"nodeName"`
	SampleYaml       string  `json:"sampleYaml"`
	UpdatedAt        *int64  `json:"updatedAt"`
}

type UpdateLanSubscriptionBody struct {
	Action string `json:"action"`
}

type GeositeDomain struct {
	Type       string   `json:"type"`
	Value      string   `json:"value"`
	Attributes []string `json:"attributes"`
}

type GeositeCategory struct {
	Code    string          `json:"code"`
	Count   int             `json:"count"`
	Preview []GeositeDomain `json:"preview"`
}

type GeositeResponse struct {
	Path            string            `json:"path"`
	Size            int64             `json:"size"`
	Modified        int64             `json:"modified"`
	TotalCategories int               `json:"totalCategories"`
	TotalDomains    int               `json:"totalDomains"`
	Categories      []GeositeCategory `json:"categories"`
}

type GeoipCategory struct {
	Code    string   `json:"code"`
	Count   int      `json:"count"`
	Preview []string `json:"preview"`
}

type GeoipResponse struct {
	Path            string          `json:"path"`
	Size            int64           `json:"size"`
	Modified        int64           `json:"modified"`
	TotalCategories int             `json:"totalCategories"`
	TotalCidrs      int             `json:"totalCidrs"`
	Categories      []GeoipCategory `json:"categories"`
}

type MmdbMeta struct {
	DatabaseType string   `json:"databaseType"`
	BuildTime    uint64   `json:"buildTime"`
	NodeCount    uint     `json:"nodeCount"`
	RecordSize   uint     `json:"recordSize"`
	IPVersion    uint     `json:"ipVersion"`
	Languages    []string `json:"languages"`
}

type MmdbGroup struct {
	Key     string   `json:"key"`
	Label   string   `json:"label"`
	Count   int      `json:"count"`
	Preview []string `json:"preview"`
}

type MmdbResponse struct {
	Path          string      `json:"path"`
	Size          int64       `json:"size"`
	Modified      int64       `json:"modified"`
	Meta          MmdbMeta    `json:"meta"`
	TotalNetworks int         `json:"totalNetworks"`
	TotalGroups   int         `json:"totalGroups"`
	Groups        []MmdbGroup `json:"groups"`
}

// --- Pure rule helpers (port of @shared/flclash-rules) ---

func isFlClashRuleType(t string) bool {
	switch t {
	case "DOMAIN", "DOMAIN-SUFFIX", "DOMAIN-KEYWORD", "GEOSITE",
		"IP-CIDR", "IP-CIDR6", "GEOIP", "PROCESS-NAME":
		return true
	default:
		return false
	}
}

func isValidRuleSetSlug(slug string) bool {
	return reSlugPattern.MatchString(slug)
}

func normalizeRuleSetSlug(input string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	s = reNonSlugChars.ReplaceAllString(s, "-")
	s = reMultiDash.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > maxSlugLength {
		s = s[:maxSlugLength]
	}
	return s
}

func normalizeRuleEntry(e RuleEntry) (RuleEntry, bool) {
	if !isFlClashRuleType(e.Type) {
		return RuleEntry{}, false
	}
	trimmed := strings.TrimSpace(e.Value)
	if trimmed == "" || len(trimmed) > maxRuleValueLength {
		return RuleEntry{}, false
	}
	val := trimmed
	switch e.Type {
	case "DOMAIN", "DOMAIN-SUFFIX", "DOMAIN-KEYWORD", "GEOSITE":
		val = strings.ToLower(trimmed)
	case "GEOIP":
		val = strings.ToUpper(trimmed)
	}
	noResolve := false
	if e.NoResolve && (e.Type == "IP-CIDR" || e.Type == "IP-CIDR6" || e.Type == "GEOIP") {
		noResolve = true
	}
	return RuleEntry{
		Type:      e.Type,
		Value:     val,
		NoResolve: noResolve,
		Note:      strings.TrimSpace(e.Note),
	}, true
}

func normalizeRuleEntries(entries []RuleEntry) []RuleEntry {
	seen := make(map[string]struct{}, len(entries))
	out := make([]RuleEntry, 0, len(entries))
	for _, raw := range entries {
		norm, ok := normalizeRuleEntry(raw)
		if !ok {
			continue
		}
		nr := "0"
		if norm.NoResolve {
			nr = "1"
		}
		key := norm.Type + "|" + norm.Value + "|" + nr
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, norm)
		if len(out) >= maxRulesPerSet {
			break
		}
	}
	return out
}

func renderRuleSetYaml(entries []RuleEntry) string {
	normalized := normalizeRuleEntries(entries)
	if len(normalized) == 0 {
		return "payload: []\n"
	}
	lines := make([]string, 0, len(normalized)+1)
	lines = append(lines, "payload:")
	for _, e := range normalized {
		line := e.Type + "," + e.Value
		if e.NoResolve {
			line += ",no-resolve"
		}
		quoted, _ := json.Marshal(line)
		lines = append(lines, "  - "+string(quoted))
	}
	return strings.Join(lines, "\n") + "\n"
}

func parseConfigRuleLine(rawLine string) *EffectiveRule {
	raw := strings.TrimSpace(rawLine)
	if raw == "" {
		return nil
	}
	rawParts := strings.Split(raw, ",")
	parts := make([]string, len(rawParts))
	for i, p := range rawParts {
		parts[i] = strings.TrimSpace(p)
	}
	if len(parts) < 2 {
		return nil
	}
	if parts[0] == "MATCH" {
		return &EffectiveRule{
			Raw:       raw,
			Type:      "MATCH",
			Value:     "",
			Target:    parts[1],
			NoResolve: false,
		}
	}
	if len(parts) < 3 {
		return nil
	}
	noResolve := false
	for _, flag := range parts[3:] {
		if strings.EqualFold(flag, "no-resolve") {
			noResolve = true
			break
		}
	}
	return &EffectiveRule{
		Raw:       raw,
		Type:      parts[0],
		Value:     parts[1],
		Target:    parts[2],
		NoResolve: noResolve,
	}
}

type decodedGeoLabel struct {
	key   string
	label string
}

func extractGeoIPDbLabels(record any) []decodedGeoLabel {
	switch v := record.(type) {
	case string:
		code := strings.ToUpper(strings.TrimSpace(v))
		if code == "" {
			return []decodedGeoLabel{{key: "未知"}}
		}
		return []decodedGeoLabel{{key: code}}
	case []any:
		var out []decodedGeoLabel
		seen := make(map[string]struct{})
		for _, item := range v {
			s, ok := item.(string)
			if !ok {
				continue
			}
			code := strings.ToUpper(strings.TrimSpace(s))
			if code == "" {
				continue
			}
			if _, dup := seen[code]; dup {
				continue
			}
			seen[code] = struct{}{}
			out = append(out, decodedGeoLabel{key: code})
		}
		if len(out) == 0 {
			return []decodedGeoLabel{{key: "未知"}}
		}
		return out
	case map[string]any:
		country, _ := v["country"].(map[string]any)
		registered, _ := v["registered_country"].(map[string]any)
		iso := ""
		if country != nil {
			if s, ok := country["iso_code"].(string); ok && s != "" {
				iso = s
			}
		}
		if iso == "" && registered != nil {
			if s, ok := registered["iso_code"].(string); ok && s != "" {
				iso = s
			}
		}
		label := ""
		if country != nil {
			if names, ok := country["names"].(map[string]any); ok {
				if en, ok := names["en"].(string); ok {
					label = en
				}
			}
		}
		if iso == "" {
			return []decodedGeoLabel{{key: "未知", label: label}}
		}
		return []decodedGeoLabel{{key: strings.ToUpper(iso), label: label}}
	default:
		return []decodedGeoLabel{{key: "未知"}}
	}
}

func fmtFloatMS(v float64) string {
	if v == float64(int64(v)) {
		return fmt.Sprintf("%d", int64(v))
	}
	return fmt.Sprintf("%.0f", v)
}

// --- Mihomo 可插拔配置组装与方案切换 ---

type SubscriptionItem struct {
	ID                  string `json:"id"`
	URL                 string `json:"url"`
	Interval            int    `json:"interval"`
	Filter              string `json:"filter"`
	ExcludeFilter       string `json:"excludeFilter"`
	HealthCheckEnabled  bool   `json:"healthCheckEnabled"`
	HealthCheckURL      string `json:"healthCheckUrl"`
	HealthCheckInterval int    `json:"healthCheckInterval"`
	FilePath            string `json:"filePath"`
	CreatedAt           int64  `json:"createdAt"`
	UpdatedAt           int64  `json:"updatedAt"`
}

type UpsertSubscriptionBody struct {
	OriginalID          string `json:"originalId"`
	ID                  string `json:"id"`
	URL                 string `json:"url"`
	Interval            *int   `json:"interval"`
	Filter              string `json:"filter"`
	ExcludeFilter       string `json:"excludeFilter"`
	HealthCheckEnabled  *bool  `json:"healthCheckEnabled"`
	HealthCheckURL      string `json:"healthCheckUrl"`
	HealthCheckInterval *int   `json:"healthCheckInterval"`
	FilePath            string `json:"filePath"`
}

type ProxyGroupItem struct {
	Name          string   `json:"name"`
	Type          string   `json:"type"`
	Use           []string `json:"use"`
	Proxies       []string `json:"proxies"`
	Filter        string   `json:"filter"`
	ExcludeFilter string   `json:"excludeFilter"`
	URL           string   `json:"url"`
	Interval      int      `json:"interval"`
	Tolerance     *int     `json:"tolerance"`
	Lazy          bool     `json:"lazy"`
	CreatedAt     int64    `json:"createdAt"`
	UpdatedAt     int64    `json:"updatedAt"`
}

type UpsertProxyGroupBody struct {
	OriginalName  string   `json:"originalName"`
	Name          string   `json:"name"`
	Type          string   `json:"type"`
	Use           []string `json:"use"`
	Proxies       []string `json:"proxies"`
	Filter        string   `json:"filter"`
	ExcludeFilter string   `json:"excludeFilter"`
	URL           string   `json:"url"`
	Interval      *int     `json:"interval"`
	Tolerance     *int     `json:"tolerance"`
	Lazy          *bool    `json:"lazy"`
}

type ProfileRuleBinding struct {
	Slug   string  `json:"slug"`
	Target *string `json:"target"`
}

type ConfigProfile struct {
	ID              string               `json:"id"`
	Name            string               `json:"name"`
	Description     string               `json:"description"`
	SubscriptionIDs []string             `json:"subscriptionIds"`
	ProxyGroupNames []string             `json:"proxyGroupNames"`
	RuleSetBindings []ProfileRuleBinding `json:"ruleSetBindings"`
	MatchTarget     string               `json:"matchTarget"`
	CreatedAt       int64                `json:"createdAt"`
	UpdatedAt       int64                `json:"updatedAt"`
	LastAppliedAt   *int64               `json:"lastAppliedAt"`
}

type UpsertProfileBody struct {
	Name            string               `json:"name"`
	Description     string               `json:"description"`
	SubscriptionIDs []string             `json:"subscriptionIds"`
	ProxyGroupNames []string             `json:"proxyGroupNames"`
	RuleSetBindings []ProfileRuleBinding `json:"ruleSetBindings"`
	MatchTarget     string               `json:"matchTarget"`
}

type BuilderOverviewResponse struct {
	ClientKind      string             `json:"clientKind"`
	ConfigPath      string             `json:"configPath"`
	Writable        bool               `json:"writable"`
	ActiveProfileID *string            `json:"activeProfileId"`
	LastAppliedAt   *int64             `json:"lastAppliedAt"`
	LastBackupPath  *string            `json:"lastBackupPath"`
	Subscriptions   []SubscriptionItem `json:"subscriptions"`
	ProxyGroups     []ProxyGroupItem   `json:"proxyGroups"`
	RuleSets        []RuleSet          `json:"ruleSets"`
	Profiles        []ConfigProfile    `json:"profiles"`
}

type BuilderImportResponse struct {
	Message               string `json:"message"`
	ImportedSubscriptions int    `json:"importedSubscriptions"`
	ImportedGroups        int    `json:"importedGroups"`
	ImportedRuleSets      int    `json:"importedRuleSets"`
	ProfileID             string `json:"profileId"`
}

type ProfilePreviewResponse struct {
	ProfileID     string   `json:"profileId"`
	ProfileName   string   `json:"profileName"`
	ProviderCount int      `json:"providerCount"`
	GroupCount    int      `json:"groupCount"`
	RuleCount     int      `json:"ruleCount"`
	Warnings      []string `json:"warnings"`
	PreviewYaml   string   `json:"previewYaml"`
}

type ProfileApplyResponse struct {
	Message    string `json:"message"`
	ProfileID  string `json:"profileId"`
	ConfigPath string `json:"configPath"`
	BackupPath string `json:"backupPath"`
	Reloaded   bool   `json:"reloaded"`
	AppliedAt  int64  `json:"appliedAt"`
}

func isValidBuilderProxyGroupType(t string) bool {
	switch t {
	case "url-test", "select", "fallback", "load-balance":
		return true
	default:
		return false
	}
}
