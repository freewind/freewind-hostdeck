package flclash

import (
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

var reSecretLine = regexp.MustCompile(`(?m)^(secret:\s*)(.+)$`)

func sanitizeRuntimeConfigYaml(text string) string {
	return reSecretLine.ReplaceAllString(text, `${1}"*** (已脱敏)"`)
}

func detectProxyClientKind(dataDir string) string {
	resolved, err := filepath.Abs(dataDir)
	if err != nil {
		resolved = dataDir
	}
	lower := strings.ToLower(resolved)
	base := filepath.Base(lower)
	if _, err := os.Stat(filepath.Join(resolved, "database.sqlite")); err == nil {
		return "flclash"
	}
	if _, err := os.Stat(filepath.Join(resolved, "profiles")); err == nil {
		return "flclash"
	}
	if strings.Contains(lower, "com.follow.clash") || base == "flclash" {
		return "flclash"
	}
	return "mihomo"
}

type hostDBProfile struct {
	id        string
	label     *string
	url       *string
	updatedAt *int64
}

func parseTimestampSeconds(v any) *int64 {
	switch val := v.(type) {
	case int64:
		if val <= 0 {
			return nil
		}
		if val > 10_000_000_000 {
			sec := val / 1000
			return &sec
		}
		return &val
	case float64:
		if val <= 0 {
			return nil
		}
		n := int64(val)
		if n > 10_000_000_000 {
			n /= 1000
		}
		return &n
	case string:
		s := strings.TrimSpace(val)
		if s == "" {
			return nil
		}
		if f, err := strconv.ParseFloat(s, 64); err == nil && f > 0 {
			n := int64(f)
			if n > 10_000_000_000 {
				n /= 1000
			}
			return &n
		}
		for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05"} {
			if t, err := time.Parse(layout, s); err == nil {
				sec := t.Unix()
				return &sec
			}
		}
	case []byte:
		return parseTimestampSeconds(string(val))
	}
	return nil
}

func readHostDBProfiles(dataDir string) map[string]hostDBProfile {
	res := make(map[string]hostDBProfile)
	dbPath := filepath.Join(dataDir, "database.sqlite")
	if _, err := os.Stat(dbPath); err != nil {
		return res
	}
	conn, err := db.OpenReadOnly(dbPath)
	if err != nil {
		return res
	}
	defer conn.Close()

	colSet := make(map[string]bool)
	rows, err := conn.Query("PRAGMA table_info(profiles)")
	if err != nil {
		return res
	}
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt sql.NullString
		if rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk) == nil {
			colSet[name] = true
		}
	}
	_ = rows.Close()
	if !colSet["id"] {
		return res
	}

	labelCol := ""
	if colSet["label"] {
		labelCol = "label"
	} else if colSet["name"] {
		labelCol = "name"
	}
	urlCol := ""
	if colSet["url"] {
		urlCol = "url"
	}
	updatedCol := ""
	if colSet["last_update_date"] {
		updatedCol = "last_update_date"
	} else if colSet["lastUpdateDate"] {
		updatedCol = "lastUpdateDate"
	}

	cols := []string{"id"}
	if labelCol != "" {
		cols = append(cols, labelCol)
	}
	if urlCol != "" {
		cols = append(cols, urlCol)
	}
	if updatedCol != "" {
		cols = append(cols, updatedCol)
	}

	qRows, err := conn.Query("SELECT " + strings.Join(cols, ", ") + " FROM profiles")
	if err != nil {
		return res
	}
	defer qRows.Close()

	for qRows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := qRows.Scan(ptrs...); err != nil {
			continue
		}
		byCol := make(map[string]any, len(cols))
		for i, c := range cols {
			byCol[c] = vals[i]
		}
		id := strings.TrimSpace(fmt.Sprint(byCol["id"]))
		if id == "" || id == "<nil>" {
			continue
		}
		var labelPtr, urlPtr *string
		if labelCol != "" {
			if s, ok := byCol[labelCol].(string); ok && strings.TrimSpace(s) != "" {
				v := strings.TrimSpace(s)
				labelPtr = &v
			}
		}
		if urlCol != "" {
			if s, ok := byCol[urlCol].(string); ok && strings.TrimSpace(s) != "" {
				v := strings.TrimSpace(s)
				urlPtr = &v
			}
		}
		var updatedAt *int64
		if updatedCol != "" {
			updatedAt = parseTimestampSeconds(byCol[updatedCol])
		}
		res[id] = hostDBProfile{
			id:        id,
			label:     labelPtr,
			url:       urlPtr,
			updatedAt: updatedAt,
		}
	}
	return res
}

type runtimeConfigDoc struct {
	filePath string
	text     string
	modified int64
	size     int64
	doc      map[string]any
}

func readRuntimeConfigDoc(dataDir string) (runtimeConfigDoc, error) {
	filePath := filepath.Join(dataDir, "config.yaml")
	info, err := os.Lstat(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return runtimeConfigDoc{}, httpx.NotFound(fmt.Sprintf("找不到 FlClash / Mihomo 运行时配置：%s（请先启动代理服务）", filePath))
		}
		return runtimeConfigDoc{}, err
	}
	b, err := os.ReadFile(filePath)
	if err != nil {
		return runtimeConfigDoc{}, err
	}
	text := string(b)
	return runtimeConfigDoc{
		filePath: filePath,
		text:     text,
		modified: info.ModTime().Unix(),
		size:     info.Size(),
		doc:      parseYamlRecord(text),
	}, nil
}

func stableKey(v any) string {
	switch val := v.(type) {
	case []any:
		parts := make([]string, len(val))
		for i, item := range val {
			parts[i] = stableKey(item)
		}
		return "[" + strings.Join(parts, ",") + "]"
	case map[string]any:
		keys := make([]string, 0, len(val))
		for k := range val {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		parts := make([]string, 0, len(keys))
		for _, k := range keys {
			parts = append(parts, k+":"+stableKey(val[k]))
		}
		return "{" + strings.Join(parts, ",") + "}"
	default:
		b, err := json.Marshal(val)
		if err != nil {
			return "null"
		}
		return string(b)
	}
}

type parsedNodes struct {
	totalCount     int
	nodes          []ProviderNode
	nodesTruncated bool
	allNames       []string
}

func parseProxyItems(raw any) parsedNodes {
	arr, ok := raw.([]any)
	if !ok {
		return parsedNodes{nodes: make([]ProviderNode, 0), allNames: make([]string, 0)}
	}
	type entry struct {
		node ProviderNode
		key  string
	}
	entries := make([]entry, 0, len(arr))
	allNames := make([]string, 0, len(arr))

	for _, itemRaw := range arr {
		m, ok := itemRaw.(map[string]any)
		if !ok {
			continue
		}
		name, ok := m["name"].(string)
		if !ok {
			continue
		}
		allNames = append(allNames, name)
		typ := "未知"
		if t, ok := m["type"].(string); ok {
			typ = t
		}
		srv, _ := m["server"].(string)
		var port *int
		switch pv := m["port"].(type) {
		case int:
			p := pv
			port = &p
		case int64:
			p := int(pv)
			port = &p
		case float64:
			p := int(pv)
			port = &p
		}
		rest := make(map[string]any, len(m))
		for k, v := range m {
			if k != "name" {
				rest[k] = v
			}
		}
		entries = append(entries, entry{
			node: ProviderNode{
				Name:   name,
				Type:   typ,
				Server: srv,
				Port:   port,
			},
			key: stableKey(rest),
		})
	}

	limit := len(entries)
	if limit > profileNodesLimit {
		limit = profileNodesLimit
	}
	firstSeen := make(map[string]int, limit)
	nodes := make([]ProviderNode, 0, limit)
	for i := 0; i < limit; i++ {
		e := entries[i]
		if first, exists := firstSeen[e.key]; exists {
			f := first
			e.node.DuplicateOf = &f
		} else {
			firstSeen[e.key] = i + 1
		}
		nodes = append(nodes, e.node)
	}
	return parsedNodes{
		totalCount:     len(entries),
		nodes:          nodes,
		nodesTruncated: len(entries) > profileNodesLimit,
		allNames:       allNames,
	}
}

func parseProfileNodes(filePath string) parsedNodes {
	b, err := os.ReadFile(filePath)
	if err != nil {
		return parsedNodes{nodes: make([]ProviderNode, 0), allNames: make([]string, 0)}
	}
	doc := parseYamlRecord(string(b))
	return parseProxyItems(doc["proxies"])
}

func compileMihomoFilter(pattern *string) *regexp.Regexp {
	if pattern == nil || strings.TrimSpace(*pattern) == "" {
		return nil
	}
	re, err := regexp.Compile(strings.TrimSpace(*pattern))
	if err != nil {
		return nil
	}
	return re
}

func isWithinDir(rootDir, targetPath string) bool {
	realRoot, err1 := filepath.Abs(rootDir)
	resolved, err2 := filepath.Abs(targetPath)
	if err1 != nil || err2 != nil {
		return false
	}
	return resolved == realRoot || strings.HasPrefix(resolved, realRoot+string(os.PathSeparator))
}

func safeProviderID(providerName string, usedIDs map[string]bool) string {
	ascii := strings.Trim(reNonProviderChars.ReplaceAllString(providerName, "-"), "-")
	cand := ""
	if ascii != "" && reSafeProviderID.MatchString(ascii) && ascii != inlineProviderID {
		cand = ascii
	} else {
		h := hex.EncodeToString([]byte(providerName))
		if len(h) > 24 {
			h = h[:24]
		}
		cand = "provider-" + h
	}
	base := ascii
	if base == "" {
		base = "provider"
	}
	for suffix := 2; usedIDs[cand]; suffix++ {
		cand = fmt.Sprintf("%s-%d", base, suffix)
	}
	return cand
}

func resolveImplicitProviderFile(dataDir, providerName string) string {
	if providerName == "" || strings.Contains(providerName, "/") || strings.Contains(providerName, "\\") || strings.Contains(providerName, "..") {
		return ""
	}
	cands := []string{
		filepath.Join(dataDir, "proxy_providers", providerName),
		filepath.Join(dataDir, "proxy_providers", providerName+".yaml"),
		filepath.Join(dataDir, "providers", providerName),
		filepath.Join(dataDir, "providers", providerName+".yaml"),
	}
	for _, c := range cands {
		if !isWithinDir(dataDir, c) {
			continue
		}
		if info, err := os.Lstat(c); err == nil && info.Mode().IsRegular() {
			return c
		}
	}
	return ""
}

type providerSourceInfo struct {
	id              string
	name            string
	providerType    string
	filePath        string
	url             *string
	inRuntimeConfig bool
	usedByGroups    []string
}

func isValidProviderID(id string) bool {
	return id != "" && filepath.Base(id) == id && !strings.Contains(id, "..") && reSafeProviderID.MatchString(id)
}

func collectProviderSources(dataDir string, doc map[string]any, dbProfiles map[string]hostDBProfile, clientKind string) []providerSourceInfo {
	usedByMap := make(map[string][]string)
	if groups, ok := doc["proxy-groups"].([]any); ok {
		for _, gRaw := range groups {
			g, ok := gRaw.(map[string]any)
			if !ok {
				continue
			}
			gName, ok := g["name"].(string)
			if !ok {
				continue
			}
			if uses, ok := g["use"].([]any); ok {
				for _, u := range uses {
					if pn, ok := u.(string); ok {
						usedByMap[pn] = append(usedByMap[pn], gName)
					}
				}
			}
		}
	}

	byID := make(map[string]providerSourceInfo)
	usedIDs := map[string]bool{inlineProviderID: true}

	if rawProviders, ok := doc["proxy-providers"].(map[string]any); ok {
		// Deterministic order
		names := make([]string, 0, len(rawProviders))
		for k := range rawProviders {
			names = append(names, k)
		}
		sort.Strings(names)
		for _, pName := range names {
			cfg, ok := rawProviders[pName].(map[string]any)
			if !ok {
				continue
			}
			var providerType string
			if t, ok := cfg["type"].(string); ok {
				providerType = strings.ToLower(strings.TrimSpace(t))
			}
			var urlPtr *string
			if u, ok := cfg["url"].(string); ok && strings.TrimSpace(u) != "" {
				v := strings.TrimSpace(u)
				urlPtr = &v
			}
			rawPath := ""
			if p, ok := cfg["path"].(string); ok {
				rawPath = strings.TrimSpace(p)
			}
			var filePath, id string
			if rawPath != "" {
				if filepath.IsAbs(rawPath) {
					filePath = rawPath
				} else {
					filePath = filepath.Join(dataDir, rawPath)
				}
				fileName := filepath.Base(filePath)
				stem := strings.TrimSuffix(fileName, ".yaml")
				stem = strings.TrimSuffix(stem, ".YAML")
				if stem != "" && reSafeProviderID.MatchString(stem) && !usedIDs[stem] {
					id = stem
				} else {
					id = safeProviderID(pName, usedIDs)
				}
			} else if urlPtr != nil {
				filePath = resolveImplicitProviderFile(dataDir, pName)
				id = safeProviderID(pName, usedIDs)
			} else {
				continue
			}
			usedIDs[id] = true
			ub := usedByMap[pName]
			if ub == nil {
				ub = make([]string, 0)
			}
			byID[id] = providerSourceInfo{
				id:              id,
				name:            pName,
				providerType:    providerType,
				filePath:        filePath,
				url:             urlPtr,
				inRuntimeConfig: true,
				usedByGroups:    ub,
			}
		}
	}

	if clientKind == "flclash" {
		profilesDir := filepath.Join(dataDir, "profiles")
		if entries, err := os.ReadDir(profilesDir); err == nil {
			for _, e := range entries {
				name := e.Name()
				if !strings.HasSuffix(name, ".yaml") {
					continue
				}
				id := strings.TrimSuffix(name, ".yaml")
				if id == "" {
					continue
				}
				if _, exists := byID[id]; exists {
					continue
				}
				displayName := id
				if meta, ok := dbProfiles[id]; ok && meta.label != nil {
					displayName = *meta.label
				}
				byID[id] = providerSourceInfo{
					id:              id,
					name:            displayName,
					providerType:    "file",
					filePath:        filepath.Join(profilesDir, name),
					url:             nil,
					inRuntimeConfig: false,
					usedByGroups:    make([]string, 0),
				}
			}
		}
	}

	out := make([]providerSourceInfo, 0, len(byID))
	for _, s := range byID {
		out = append(out, s)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].inRuntimeConfig != out[j].inRuntimeConfig {
			return out[i].inRuntimeConfig
		}
		return out[i].name < out[j].name
	})
	return out
}

func (s *Service) ReadProviders() (ProvidersResponse, error) {
	dataDir := s.resolveSettings().dataDir
	clientKind := detectProxyClientKind(dataDir)
	rtDoc, err := readRuntimeConfigDoc(dataDir)
	if err != nil {
		return ProvidersResponse{}, err
	}
	var dbProfiles map[string]hostDBProfile
	if clientKind == "flclash" {
		dbProfiles = readHostDBProfiles(dataDir)
	} else {
		dbProfiles = make(map[string]hostDBProfile)
	}
	sources := collectProviderSources(dataDir, rtDoc.doc, dbProfiles, clientKind)

	providers := make([]ProviderItem, 0, len(sources)+1)
	for _, src := range sources {
		dbMeta, hasDB := dbProfiles[src.id]
		var parsed parsedNodes
		var fileMtime *int64
		if src.filePath != "" {
			parsed = parseProfileNodes(src.filePath)
			if info, err := os.Lstat(src.filePath); err == nil {
				m := info.ModTime().Unix()
				fileMtime = &m
			}
		} else {
			parsed = parsedNodes{nodes: make([]ProviderNode, 0), allNames: make([]string, 0)}
		}
		u := src.url
		if hasDB && dbMeta.url != nil {
			u = dbMeta.url
		}
		updatedAt := fileMtime
		if hasDB && dbMeta.updatedAt != nil {
			updatedAt = dbMeta.updatedAt
		}
		var pTypePtr *string
		if src.providerType != "" {
			pt := src.providerType
			pTypePtr = &pt
		}
		providers = append(providers, ProviderItem{
			ID:              src.id,
			Name:            src.name,
			ProviderType:    pTypePtr,
			Updatable:       src.inRuntimeConfig && src.providerType == "http",
			URL:             u,
			UpdatedAt:       updatedAt,
			InRuntimeConfig: src.inRuntimeConfig,
			UsedByGroups:    src.usedByGroups,
			NodeCount:       parsed.totalCount,
			Nodes:           parsed.nodes,
			NodesTruncated:  parsed.nodesTruncated,
		})
	}

	inlineParsed := parseProxyItems(rtDoc.doc["proxies"])
	if inlineParsed.totalCount > 0 {
		nameSet := make(map[string]bool, len(inlineParsed.allNames))
		for _, n := range inlineParsed.allNames {
			nameSet[n] = true
		}
		usedBy := make([]string, 0)
		if groups, ok := rtDoc.doc["proxy-groups"].([]any); ok {
			for _, gRaw := range groups {
				g, ok := gRaw.(map[string]any)
				if !ok {
					continue
				}
				gName, ok := g["name"].(string)
				if !ok {
					continue
				}
				if members, ok := g["proxies"].([]any); ok {
					for _, m := range members {
						if ms, ok := m.(string); ok && nameSet[ms] {
							usedBy = append(usedBy, gName)
							break
						}
					}
				}
			}
		}
		mod := rtDoc.modified
		providers = append(providers, ProviderItem{
			ID:              inlineProviderID,
			Name:            "内联节点（config.yaml）",
			ProviderType:    nil,
			Updatable:       false,
			URL:             nil,
			UpdatedAt:       &mod,
			InRuntimeConfig: true,
			UsedByGroups:    usedBy,
			NodeCount:       inlineParsed.totalCount,
			Nodes:           inlineParsed.nodes,
			NodesTruncated:  inlineParsed.nodesTruncated,
		})
	}

	return ProvidersResponse{
		DataDir:    dataDir,
		ClientKind: clientKind,
		SampledAt:  time.Now().Unix(),
		Providers:  providers,
	}, nil
}

func (s *Service) ReadProviderFile(id string) (ProviderFileResponse, error) {
	if !isValidProviderID(id) {
		return ProviderFileResponse{}, httpx.BadRequest("非法的订阅标识")
	}
	dataDir := s.resolveSettings().dataDir
	rtDoc, err := readRuntimeConfigDoc(dataDir)
	if err != nil {
		return ProviderFileResponse{}, err
	}
	if id == inlineProviderID {
		inlineParsed := parseProxyItems(rtDoc.doc["proxies"])
		if inlineParsed.totalCount == 0 {
			return ProviderFileResponse{}, httpx.NotFound("当前 config.yaml 中没有内联节点")
		}
		sanitized := sanitizeRuntimeConfigYaml(rtDoc.text)
		truncated := len(sanitized) > maxFileChars
		content := sanitized
		if truncated {
			content = sanitized[:maxFileChars]
		}
		return ProviderFileResponse{
			Path:      rtDoc.filePath,
			Name:      "内联节点（config.yaml）",
			Size:      len(sanitized),
			Truncated: truncated,
			Content:   content,
		}, nil
	}

	clientKind := detectProxyClientKind(dataDir)
	var dbProfiles map[string]hostDBProfile
	if clientKind == "flclash" {
		dbProfiles = readHostDBProfiles(dataDir)
	} else {
		dbProfiles = make(map[string]hostDBProfile)
	}
	sources := collectProviderSources(dataDir, rtDoc.doc, dbProfiles, clientKind)
	var matched *providerSourceInfo
	for i := range sources {
		if sources[i].id == id {
			matched = &sources[i]
			break
		}
	}
	if matched == nil {
		return ProviderFileResponse{}, httpx.NotFound("订阅不存在：未在 FlClash / Mihomo 中找到该配置")
	}
	if matched.filePath == "" {
		return ProviderFileResponse{}, httpx.NotFound("该订阅未指定本地缓存路径或尚未下载到本地")
	}
	if !isWithinDir(dataDir, matched.filePath) {
		return ProviderFileResponse{}, httpx.Forbidden("拒绝读取配置数据目录之外的文件")
	}
	resolved, _ := filepath.Abs(matched.filePath)
	raw, err := os.ReadFile(resolved)
	if err != nil {
		return ProviderFileResponse{}, httpx.NotFound("该订阅配置文件尚未下载到本地")
	}
	content := string(raw)
	truncated := len(content) > maxFileChars
	if truncated {
		content = content[:maxFileChars]
	}
	return ProviderFileResponse{
		Path:      resolved,
		Name:      matched.name,
		Size:      len(raw),
		Truncated: truncated,
		Content:   content,
	}, nil
}

func (s *Service) ReadRouting() (RoutingResponse, error) {
	dataDir := s.resolveSettings().dataDir
	rtDoc, err := readRuntimeConfigDoc(dataDir)
	if err != nil {
		return RoutingResponse{}, err
	}
	clientKind := detectProxyClientKind(dataDir)
	var dbProfiles map[string]hostDBProfile
	if clientKind == "flclash" {
		dbProfiles = readHostDBProfiles(dataDir)
	} else {
		dbProfiles = make(map[string]hostDBProfile)
	}
	sources := collectProviderSources(dataDir, rtDoc.doc, dbProfiles, clientKind)

	providerNodeNames := make(map[string][]string)
	for _, src := range sources {
		if src.inRuntimeConfig && src.filePath != "" {
			parsed := parseProfileNodes(src.filePath)
			providerNodeNames[src.name] = parsed.allNames
		}
	}

	groups := make([]EffectiveGroup, 0)
	if rawGroups, ok := rtDoc.doc["proxy-groups"].([]any); ok {
		for _, gRaw := range rawGroups {
			if len(groups) >= 200 {
				break
			}
			g, ok := gRaw.(map[string]any)
			if !ok {
				continue
			}
			name, ok := g["name"].(string)
			if !ok {
				continue
			}
			typ := "unknown"
			if t, ok := g["type"].(string); ok {
				typ = t
			}
			use := make([]string, 0)
			if rawUse, ok := g["use"].([]any); ok {
				for _, u := range rawUse {
					if us, ok := u.(string); ok && len(use) < 100 {
						use = append(use, us)
					}
				}
			}
			proxies := make([]string, 0)
			if rawProxies, ok := g["proxies"].([]any); ok {
				for _, p := range rawProxies {
					if ps, ok := p.(string); ok && len(proxies) < 300 {
						proxies = append(proxies, ps)
					}
				}
			}
			var filter, excludeFilter, urlPtr *string
			if f, ok := g["filter"].(string); ok && strings.TrimSpace(f) != "" {
				v := strings.TrimSpace(f)
				filter = &v
			}
			if ef, ok := g["exclude-filter"].(string); ok && strings.TrimSpace(ef) != "" {
				v := strings.TrimSpace(ef)
				excludeFilter = &v
			}
			if u, ok := g["url"].(string); ok {
				v := u
				urlPtr = &v
			}
			var interval, tolerance *int
			if iv, ok := intFromAny(g["interval"]); ok {
				interval = &iv
			}
			if tv, ok := intFromAny(g["tolerance"]); ok {
				tolerance = &tv
			}

			incRe := compileMihomoFilter(filter)
			excRe := compileMihomoFilter(excludeFilter)
			matchedCount := 0
			preview := make([]string, 0)
			for _, pName := range use {
				for _, nodeName := range providerNodeNames[pName] {
					if incRe != nil && !incRe.MatchString(nodeName) {
						continue
					}
					if excRe != nil && excRe.MatchString(nodeName) {
						continue
					}
					matchedCount++
					if len(preview) < matchedPreviewLimit {
						preview = append(preview, nodeName)
					}
				}
			}

			groups = append(groups, EffectiveGroup{
				Name:           name,
				Type:           typ,
				Use:            use,
				Proxies:        proxies,
				Filter:         filter,
				ExcludeFilter:  excludeFilter,
				URL:            urlPtr,
				Interval:       interval,
				Tolerance:      tolerance,
				MatchedCount:   matchedCount,
				MatchedPreview: preview,
			})
		}
	}

	ruleProviders := make([]RuleProviderMeta, 0)
	if rawRP, ok := rtDoc.doc["rule-providers"].(map[string]any); ok {
		names := make([]string, 0, len(rawRP))
		for k := range rawRP {
			names = append(names, k)
		}
		sort.Strings(names)
		for _, k := range names {
			entry, ok := rawRP[k].(map[string]any)
			if !ok {
				continue
			}
			typ := "unknown"
			if t, ok := entry["type"].(string); ok {
				typ = t
			}
			ruleProviders = append(ruleProviders, RuleProviderMeta{
				Name:     k,
				Type:     typ,
				Behavior: optStr(entry["behavior"]),
				Format:   optStr(entry["format"]),
				Path:     optStr(entry["path"]),
				URL:      optStr(entry["url"]),
			})
		}
	}

	rules := make([]EffectiveRule, 0)
	var matchTarget *string
	counts := make(map[string]int)
	if rawRules, ok := rtDoc.doc["rules"].([]any); ok {
		for _, r := range rawRules {
			if len(rules) >= 10000 {
				break
			}
			line, ok := r.(string)
			if !ok {
				continue
			}
			parsed := parseConfigRuleLine(line)
			if parsed == nil {
				continue
			}
			rules = append(rules, *parsed)
			counts[parsed.Target]++
			if parsed.Type == "MATCH" && matchTarget == nil {
				mt := parsed.Target
				matchTarget = &mt
			}
		}
	}

	targetCounts := make([]TargetCount, 0, len(counts))
	for target, cnt := range counts {
		targetCounts = append(targetCounts, TargetCount{Target: target, Count: cnt})
	}
	sort.Slice(targetCounts, func(i, j int) bool {
		if targetCounts[i].Count != targetCounts[j].Count {
			return targetCounts[i].Count > targetCounts[j].Count
		}
		return targetCounts[i].Target < targetCounts[j].Target
	})

	return RoutingResponse{
		ConfigPath:    rtDoc.filePath,
		SampledAt:     time.Now().Unix(),
		MatchTarget:   matchTarget,
		RuleProviders: ruleProviders,
		Groups:        groups,
		Rules:         rules,
		TargetCounts:  targetCounts,
	}, nil
}

func (s *Service) ReadRuntimeConfig() (RuntimeConfigResponse, error) {
	dataDir := s.resolveSettings().dataDir
	rtDoc, err := readRuntimeConfigDoc(dataDir)
	if err != nil {
		return RuntimeConfigResponse{}, err
	}
	sanitized := sanitizeRuntimeConfigYaml(rtDoc.text)
	truncated := len(sanitized) > maxFileChars
	content := sanitized
	if truncated {
		content = sanitized[:maxFileChars]
	}
	return RuntimeConfigResponse{
		Path:      rtDoc.filePath,
		Size:      rtDoc.size,
		Modified:  rtDoc.modified,
		Truncated: truncated,
		Content:   content,
	}, nil
}

func optStr(v any) *string {
	s, ok := v.(string)
	if !ok {
		return nil
	}
	return &s
}

func intFromAny(v any) (int, bool) {
	switch n := v.(type) {
	case int:
		return n, true
	case int64:
		return int(n), true
	case float64:
		return int(n), true
	default:
		return 0, false
	}
}
