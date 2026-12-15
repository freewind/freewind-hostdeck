package flclash

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
	"hostdeck/server/internal/httpx"
)

type yamlHealthCheck struct {
	Enable   bool   `yaml:"enable"`
	URL      string `yaml:"url"`
	Interval int    `yaml:"interval"`
}

type yamlProviderSpec struct {
	Type          string           `yaml:"type"`
	URL           string           `yaml:"url"`
	Interval      int              `yaml:"interval"`
	Path          string           `yaml:"path"`
	HealthCheck   *yamlHealthCheck `yaml:"health-check,omitempty"`
	Filter        string           `yaml:"filter,omitempty"`
	ExcludeFilter string           `yaml:"exclude-filter,omitempty"`
}

type yamlProxyGroupSpec struct {
	Name          string   `yaml:"name"`
	Type          string   `yaml:"type"`
	Use           []string `yaml:"use,omitempty"`
	Proxies       []string `yaml:"proxies,omitempty"`
	URL           string   `yaml:"url,omitempty"`
	Interval      int      `yaml:"interval,omitempty"`
	Lazy          bool     `yaml:"lazy"`
	Filter        string   `yaml:"filter,omitempty"`
	ExcludeFilter string   `yaml:"exclude-filter,omitempty"`
	Tolerance     *int     `yaml:"tolerance,omitempty"`
}

func safeProviderFilename(id string) string {
	var clean strings.Builder
	allASCII := true
	for _, r := range strings.ToLower(strings.TrimSpace(id)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' {
			clean.WriteRune(r)
			continue
		}
		allASCII = false
		if r == ' ' {
			clean.WriteByte('-')
		}
	}
	sum := sha256.Sum256([]byte(id))
	shortHex := hex.EncodeToString(sum[:4])
	base := strings.Trim(clean.String(), "-._")
	if allASCII && base != "" && len(base) <= 48 {
		return base + ".yaml"
	}
	if base == "" {
		return "sub-" + shortHex + ".yaml"
	}
	if len(base) > 32 {
		base = base[:32]
	}
	return base + "-" + shortHex + ".yaml"
}

func sanitizeSingleLineName(raw string) string {
	s := strings.TrimSpace(raw)
	if strings.ContainsAny(s, "\r\n\x00") {
		return ""
	}
	return s
}

func validateHTTPURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", httpx.BadRequest("订阅链接必须是有效的 http:// 或 https:// URL")
	}
	return u.String(), nil
}

func (s *Service) GetBuilderOverview() (BuilderOverviewResponse, error) {
	dataDir := s.resolveSettings().dataDir
	clientKind := detectProxyClientKind(dataDir)
	configPath := filepath.Join(dataDir, "config.yaml")

	st, err := s.store.GetBuilderState()
	if err != nil {
		return BuilderOverviewResponse{}, err
	}
	subs, err := s.store.ListSubscriptions()
	if err != nil {
		return BuilderOverviewResponse{}, err
	}
	groups, err := s.store.ListProxyGroups()
	if err != nil {
		return BuilderOverviewResponse{}, err
	}
	ruleSets, err := s.store.ListRuleSets()
	if err != nil {
		return BuilderOverviewResponse{}, err
	}
	profiles, err := s.store.ListProfiles()
	if err != nil {
		return BuilderOverviewResponse{}, err
	}

	return BuilderOverviewResponse{
		ClientKind:      clientKind,
		ConfigPath:      configPath,
		Writable:        clientKind == "mihomo",
		ActiveProfileID: st.activeProfileID,
		LastAppliedAt:   st.lastAppliedAt,
		LastBackupPath:  st.lastBackupPath,
		Subscriptions:   subs,
		ProxyGroups:     groups,
		RuleSets:        ruleSets,
		Profiles:        profiles,
	}, nil
}

func (s *Service) UpsertSubscription(body UpsertSubscriptionBody) (SubscriptionItem, error) {
	id := sanitizeSingleLineName(body.ID)
	if id == "" || len([]rune(id)) > 64 || id == inlineProviderID {
		return SubscriptionItem{}, httpx.BadRequest("订阅名称须为 1~64 个字符，且不能包含换行符")
	}
	u, err := validateHTTPURL(body.URL)
	if err != nil {
		return SubscriptionItem{}, err
	}
	interval := 3600
	if body.Interval != nil {
		interval = *body.Interval
	}
	if interval < 60 || interval > 604800 {
		return SubscriptionItem{}, httpx.BadRequest("订阅更新间隔需在 60~604800 秒之间")
	}
	hcEnabled := true
	if body.HealthCheckEnabled != nil {
		hcEnabled = *body.HealthCheckEnabled
	}
	hcURL := strings.TrimSpace(body.HealthCheckURL)
	if hcURL == "" {
		hcURL = defaultDelayTestURL
	}
	hcInterval := 600
	if body.HealthCheckInterval != nil {
		hcInterval = *body.HealthCheckInterval
	}
	if hcInterval < 30 || hcInterval > 86400 {
		return SubscriptionItem{}, httpx.BadRequest("健康检查间隔需在 30~86400 秒之间")
	}
	originalID := sanitizeSingleLineName(body.OriginalID)
	return s.store.UpsertSubscription(SubscriptionItem{
		ID:                  id,
		URL:                 u,
		Interval:            interval,
		Filter:              strings.TrimSpace(body.Filter),
		ExcludeFilter:       strings.TrimSpace(body.ExcludeFilter),
		HealthCheckEnabled:  hcEnabled,
		HealthCheckURL:      hcURL,
		HealthCheckInterval: hcInterval,
		FilePath:            strings.TrimSpace(body.FilePath),
	}, originalID)
}

func (s *Service) DeleteSubscription(id string) (string, error) {
	id = sanitizeSingleLineName(id)
	if id == "" {
		return "", httpx.BadRequest("订阅名称不能为空")
	}
	ok, err := s.store.RemoveSubscription(id)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", httpx.NotFound(fmt.Sprintf("订阅「%s」不存在", id))
	}
	return fmt.Sprintf("已删除订阅「%s」", id), nil
}

func (s *Service) UpsertProxyGroup(body UpsertProxyGroupBody) (ProxyGroupItem, error) {
	name := sanitizeSingleLineName(body.Name)
	if name == "" || len([]rune(name)) > 64 || name == "DIRECT" || name == "REJECT" || name == "PASS" {
		return ProxyGroupItem{}, httpx.BadRequest("代理组名称须为 1~64 个字符，且不能使用 DIRECT/REJECT/PASS")
	}
	typ := strings.TrimSpace(body.Type)
	if typ == "" {
		typ = "url-test"
	}
	if !isValidBuilderProxyGroupType(typ) {
		return ProxyGroupItem{}, httpx.BadRequest("代理组类型仅支持 url-test、select、fallback、load-balance")
	}
	use := normalizeUniqueStringList(body.Use)
	proxies := normalizeUniqueStringList(body.Proxies)
	if len(use) == 0 && len(proxies) == 0 {
		return ProxyGroupItem{}, httpx.BadRequest("代理组至少需要引用一个订阅（use）或静态成员（proxies）")
	}
	interval := 300
	if body.Interval != nil {
		interval = *body.Interval
	}
	if interval < 30 || interval > 86400 {
		return ProxyGroupItem{}, httpx.BadRequest("测速间隔需在 30~86400 秒之间")
	}
	testURL := strings.TrimSpace(body.URL)
	if testURL == "" {
		testURL = defaultDelayTestURL
	}
	lazy := false
	if body.Lazy != nil {
		lazy = *body.Lazy
	}
	var tol *int
	if body.Tolerance != nil {
		if *body.Tolerance < 0 || *body.Tolerance > 5000 {
			return ProxyGroupItem{}, httpx.BadRequest("容差 tolerance 需在 0~5000 ms 之间")
		}
		v := *body.Tolerance
		tol = &v
	}
	originalName := sanitizeSingleLineName(body.OriginalName)
	return s.store.UpsertProxyGroup(ProxyGroupItem{
		Name:          name,
		Type:          typ,
		Use:           use,
		Proxies:       proxies,
		Filter:        strings.TrimSpace(body.Filter),
		ExcludeFilter: strings.TrimSpace(body.ExcludeFilter),
		URL:           testURL,
		Interval:      interval,
		Tolerance:     tol,
		Lazy:          lazy,
	}, originalName, -1)
}

func (s *Service) DeleteProxyGroup(name string) (string, error) {
	name = sanitizeSingleLineName(name)
	if name == "" {
		return "", httpx.BadRequest("代理组名称不能为空")
	}
	ok, err := s.store.RemoveProxyGroup(name)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", httpx.NotFound(fmt.Sprintf("代理组「%s」不存在", name))
	}
	return fmt.Sprintf("已删除代理组「%s」", name), nil
}

func (s *Service) UpsertProfile(id string, body UpsertProfileBody) (ConfigProfile, error) {
	if !isValidRuleSetSlug(id) {
		return ConfigProfile{}, httpx.BadRequest("方案标识仅支持小写字母、数字和连字符（1~48 字符）")
	}
	name := strings.TrimSpace(body.Name)
	if name == "" || len([]rune(name)) > 60 {
		return ConfigProfile{}, httpx.BadRequest("方案名称须为 1~60 个字符")
	}
	matchTarget := strings.TrimSpace(body.MatchTarget)
	if matchTarget == "" {
		return ConfigProfile{}, httpx.BadRequest("请指定兜底规则（MATCH）的目标出口")
	}
	return s.store.UpsertProfile(id, body)
}

func (s *Service) DeleteProfile(id string) (string, error) {
	if !isValidRuleSetSlug(id) {
		return "", httpx.BadRequest("方案标识不合法")
	}
	ok, err := s.store.RemoveProfile(id)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", httpx.NotFound(fmt.Sprintf("方案「%s」不存在", id))
	}
	return fmt.Sprintf("已删除方案「%s」", id), nil
}

type composedConfig struct {
	yamlText      string
	providerCount int
	groupCount    int
	ruleCount     int
	warnings      []string
}

func (s *Service) composeProfileConfig(profile ConfigProfile, requireBaseConfig bool) (composedConfig, error) {
	dataDir := s.resolveSettings().dataDir
	subs, err := s.store.ListSubscriptions()
	if err != nil {
		return composedConfig{}, err
	}
	groups, err := s.store.ListProxyGroups()
	if err != nil {
		return composedConfig{}, err
	}
	ruleSets, err := s.store.ListRuleSets()
	if err != nil {
		return composedConfig{}, err
	}

	subByID := make(map[string]SubscriptionItem, len(subs))
	for _, sub := range subs {
		subByID[sub.ID] = sub
	}
	groupByName := make(map[string]ProxyGroupItem, len(groups))
	for _, grp := range groups {
		groupByName[grp.Name] = grp
	}
	ruleSetBySlug := make(map[string]RuleSet, len(ruleSets))
	for _, rs := range ruleSets {
		ruleSetBySlug[rs.Slug] = rs
	}

	// 1. 组装选中的 proxy-providers（保留有序节点以稳定 YAML 输出）
	selectedSubSet := make(map[string]bool, len(profile.SubscriptionIDs))
	providerMapNode := &yaml.Node{Kind: yaml.MappingNode}
	providerCount := 0
	for _, subID := range profile.SubscriptionIDs {
		sub, ok := subByID[subID]
		if !ok {
			return composedConfig{}, httpx.BadRequest(fmt.Sprintf("方案引用的订阅「%s」不存在", subID))
		}
		if selectedSubSet[subID] {
			continue
		}
		selectedSubSet[subID] = true

		filePath := sub.FilePath
		if filePath == "" {
			filePath = filepath.Join(dataDir, "subscriptions", safeProviderFilename(sub.ID))
		}
		spec := yamlProviderSpec{
			Type:          "http",
			URL:           sub.URL,
			Interval:      sub.Interval,
			Path:          filePath,
			Filter:        sub.Filter,
			ExcludeFilter: sub.ExcludeFilter,
		}
		if sub.HealthCheckEnabled {
			hcURL := sub.HealthCheckURL
			if hcURL == "" {
				hcURL = defaultDelayTestURL
			}
			spec.HealthCheck = &yamlHealthCheck{
				Enable:   true,
				URL:      hcURL,
				Interval: sub.HealthCheckInterval,
			}
		}
		var valNode yaml.Node
		if err := valNode.Encode(spec); err != nil {
			return composedConfig{}, err
		}
		providerMapNode.Content = append(
			providerMapNode.Content,
			&yaml.Node{Kind: yaml.ScalarNode, Value: sub.ID},
			&valNode,
		)
		providerCount++
	}

	// 2. 校验并组装选中的 proxy-groups
	selectedGroupSet := make(map[string]bool, len(profile.ProxyGroupNames))
	orderedGroups := make([]ProxyGroupItem, 0, len(profile.ProxyGroupNames))
	for _, gName := range profile.ProxyGroupNames {
		grp, ok := groupByName[gName]
		if !ok {
			return composedConfig{}, httpx.BadRequest(fmt.Sprintf("方案引用的代理组「%s」不存在", gName))
		}
		if selectedGroupSet[gName] {
			continue
		}
		selectedGroupSet[gName] = true
		orderedGroups = append(orderedGroups, grp)
	}

	isAllowedTarget := func(t string) bool {
		return t == "DIRECT" || t == "REJECT" || t == "PASS" || selectedGroupSet[t]
	}

	var warnings []string
	groupSpecs := make([]yamlProxyGroupSpec, 0, len(orderedGroups))
	for _, grp := range orderedGroups {
		used := make([]string, 0, len(grp.Use))
		droppedSubs := make([]string, 0)
		for _, u := range grp.Use {
			if selectedSubSet[u] {
				used = append(used, u)
			} else {
				droppedSubs = append(droppedSubs, u)
			}
		}
		if len(droppedSubs) > 0 {
			warnings = append(warnings, fmt.Sprintf("代理组「%s」已自动剔除未勾选订阅：%s", grp.Name, strings.Join(droppedSubs, "、")))
		}
		staticProxies := make([]string, 0, len(grp.Proxies))
		for _, member := range grp.Proxies {
			if member == grp.Name {
				return composedConfig{}, httpx.BadRequest(fmt.Sprintf("代理组「%s」不能引用自己", grp.Name))
			}
			if !isAllowedTarget(member) {
				return composedConfig{}, httpx.BadRequest(fmt.Sprintf("代理组「%s」引用的成员「%s」未在当前方案中启用", grp.Name, member))
			}
			staticProxies = append(staticProxies, member)
		}
		if len(used) == 0 && len(staticProxies) == 0 {
			return composedConfig{}, httpx.BadRequest(fmt.Sprintf("代理组「%s」依赖的订阅均未在当前方案中启用，请至少保留一个可用订阅或成员", grp.Name))
		}

		spec := yamlProxyGroupSpec{
			Name:          grp.Name,
			Type:          grp.Type,
			Use:           used,
			Proxies:       staticProxies,
			Lazy:          grp.Lazy,
			Filter:        grp.Filter,
			ExcludeFilter: grp.ExcludeFilter,
		}
		if grp.Type != "select" {
			testURL := grp.URL
			if testURL == "" {
				testURL = defaultDelayTestURL
			}
			spec.URL = testURL
			spec.Interval = grp.Interval
			if grp.Type == "url-test" && grp.Tolerance != nil {
				spec.Tolerance = grp.Tolerance
			}
		}
		groupSpecs = append(groupSpecs, spec)
	}

	// 3. 按规则集顺序展平规则并去重，同时校验出口目标
	seenRules := make(map[string]struct{})
	ruleLines := make([]string, 0)
	for _, binding := range profile.RuleSetBindings {
		rs, ok := ruleSetBySlug[binding.Slug]
		if !ok {
			return composedConfig{}, httpx.BadRequest(fmt.Sprintf("方案引用的规则集「%s」不存在", binding.Slug))
		}
		target := rs.DefaultTarget
		if binding.Target != nil && strings.TrimSpace(*binding.Target) != "" {
			target = strings.TrimSpace(*binding.Target)
		}
		if !isAllowedTarget(target) {
			return composedConfig{}, httpx.BadRequest(fmt.Sprintf("规则集「%s」的分流目标「%s」未包含在当前方案的代理组中", rs.Name, target))
		}
		for _, entry := range rs.Rules {
			norm, ok := normalizeRuleEntry(entry)
			if !ok {
				continue
			}
			nr := "0"
			if norm.NoResolve {
				nr = "1"
			}
			dedupeKey := norm.Type + "|" + norm.Value + "|" + nr
			if _, dup := seenRules[dedupeKey]; dup {
				continue
			}
			seenRules[dedupeKey] = struct{}{}
			line := norm.Type + "," + norm.Value + "," + target
			if norm.NoResolve {
				line += ",no-resolve"
			}
			ruleLines = append(ruleLines, line)
		}
	}

	if !isAllowedTarget(profile.MatchTarget) {
		return composedConfig{}, httpx.BadRequest(fmt.Sprintf("兜底规则 MATCH 的目标「%s」未包含在当前方案的代理组中", profile.MatchTarget))
	}
	ruleLines = append(ruleLines, "MATCH,"+profile.MatchTarget)

	// 4. 读取现有 config.yaml 基础段落，原位替换 proxy-providers / proxy-groups / rules
	configPath := filepath.Join(dataDir, "config.yaml")
	var baseBytes []byte
	rawBytes, err := os.ReadFile(configPath)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return composedConfig{}, err
		}
		if requireBaseConfig {
			return composedConfig{}, httpx.NotFound(fmt.Sprintf("找不到运行时配置：%s", configPath))
		}
		warnings = append(warnings, fmt.Sprintf("未找到现有 %s，预览使用默认基础头（mode / mixed-port / allow-lan）", configPath))
		baseBytes = []byte("mode: rule\nmixed-port: 7897\nallow-lan: true\n")
	} else {
		baseBytes = rawBytes
	}

	var root yaml.Node
	if err := yaml.Unmarshal(baseBytes, &root); err != nil {
		return composedConfig{}, httpx.BadRequest(fmt.Sprintf("现有 config.yaml 解析失败：%v", err))
	}
	if root.Kind != yaml.DocumentNode || len(root.Content) == 0 || root.Content[0].Kind != yaml.MappingNode {
		return composedConfig{}, httpx.BadRequest("现有 config.yaml 根节点不是有效的 YAML 映射对象")
	}

	var groupsNode, rulesNode yaml.Node
	if err := groupsNode.Encode(groupSpecs); err != nil {
		return composedConfig{}, err
	}
	if err := rulesNode.Encode(ruleLines); err != nil {
		return composedConfig{}, err
	}

	docNode := root.Content[0]
	removeYAMLMappingKey(docNode, "rule-providers")
	setYAMLMappingKey(docNode, "proxy-providers", providerMapNode)
	setYAMLMappingKey(docNode, "proxy-groups", &groupsNode)
	setYAMLMappingKey(docNode, "rules", &rulesNode)

	var out bytes.Buffer
	enc := yaml.NewEncoder(&out)
	enc.SetIndent(2)
	if err := enc.Encode(&root); err != nil {
		_ = enc.Close()
		return composedConfig{}, err
	}
	if err := enc.Close(); err != nil {
		return composedConfig{}, err
	}

	if warnings == nil {
		warnings = make([]string, 0)
	}
	return composedConfig{
		yamlText:      out.String(),
		providerCount: providerCount,
		groupCount:    len(groupSpecs),
		ruleCount:     len(ruleLines),
		warnings:      warnings,
	}, nil
}

func removeYAMLMappingKey(mapping *yaml.Node, targetKey string) {
	if mapping == nil || mapping.Kind != yaml.MappingNode {
		return
	}
	next := make([]*yaml.Node, 0, len(mapping.Content))
	for i := 0; i+1 < len(mapping.Content); i += 2 {
		if mapping.Content[i].Value == targetKey {
			continue
		}
		next = append(next, mapping.Content[i], mapping.Content[i+1])
	}
	mapping.Content = next
}

func setYAMLMappingKey(mapping *yaml.Node, targetKey string, valNode *yaml.Node) {
	if mapping == nil || mapping.Kind != yaml.MappingNode {
		return
	}
	for i := 0; i+1 < len(mapping.Content); i += 2 {
		if mapping.Content[i].Value == targetKey {
			mapping.Content[i+1] = valNode
			return
		}
	}
	mapping.Content = append(
		mapping.Content,
		&yaml.Node{Kind: yaml.ScalarNode, Value: targetKey},
		valNode,
	)
}

func (s *Service) PreviewProfile(id string) (ProfilePreviewResponse, error) {
	if !isValidRuleSetSlug(id) {
		return ProfilePreviewResponse{}, httpx.BadRequest("方案标识不合法")
	}
	profile, err := s.store.GetProfile(id)
	if err != nil {
		return ProfilePreviewResponse{}, err
	}
	if profile == nil {
		return ProfilePreviewResponse{}, httpx.NotFound(fmt.Sprintf("方案「%s」不存在", id))
	}
	composed, err := s.composeProfileConfig(*profile, false)
	if err != nil {
		return ProfilePreviewResponse{}, err
	}
	return ProfilePreviewResponse{
		ProfileID:     profile.ID,
		ProfileName:   profile.Name,
		ProviderCount: composed.providerCount,
		GroupCount:    composed.groupCount,
		RuleCount:     composed.ruleCount,
		Warnings:      composed.warnings,
		PreviewYaml:   sanitizeRuntimeConfigYaml(composed.yamlText),
	}, nil
}

func (s *Service) ApplyProfile(ctx context.Context, id string) (ProfileApplyResponse, error) {
	if !isValidRuleSetSlug(id) {
		return ProfileApplyResponse{}, httpx.BadRequest("方案标识不合法")
	}
	dataDir := s.resolveSettings().dataDir
	if detectProxyClientKind(dataDir) != "mihomo" {
		return ProfileApplyResponse{}, httpx.BadRequest("桌面端 FlClash 由客户端管理 config.yaml，仅 Mihomo 服务端宿主支持应用写回")
	}
	profile, err := s.store.GetProfile(id)
	if err != nil {
		return ProfileApplyResponse{}, err
	}
	if profile == nil {
		return ProfileApplyResponse{}, httpx.NotFound(fmt.Sprintf("方案「%s」不存在", id))
	}
	composed, err := s.composeProfileConfig(*profile, true)
	if err != nil {
		return ProfileApplyResponse{}, err
	}

	configPath := filepath.Join(dataDir, "config.yaml")
	originalBytes, err := os.ReadFile(configPath)
	if err != nil {
		return ProfileApplyResponse{}, err
	}

	backupPath := fmt.Sprintf("%s.bak.%s", configPath, time.Now().Format("20060102150405"))
	if err := writeFileAtomic(backupPath, string(originalBytes)); err != nil {
		return ProfileApplyResponse{}, fmt.Errorf("创建备份失败：%w", err)
	}

	if err := writeFileAtomic(configPath, composed.yamlText); err != nil {
		return ProfileApplyResponse{}, fmt.Errorf("写入 config.yaml 失败：%w", err)
	}

	reloaded := false
	reloadErr := s.ctrl.reloadConfigs(ctx, configPath)
	if reloadErr != nil {
		var ce *controllerError
		if errors.As(reloadErr, &ce) && (ce.kind == errUnavailable || ce.kind == errCtrlDisabled || ce.kind == errNotConfigured) {
			// 控制器当前未开启或不可达：保留写入文件与备份，明确告知未热重载
			reloaded = false
		} else {
			// Mihomo 明确拒绝了新配置：自动回滚原始 config.yaml，防止留下坏配置
			if rbErr := writeFileAtomic(configPath, string(originalBytes)); rbErr != nil {
				return ProfileApplyResponse{}, fmt.Errorf(
					"Mihomo 热重载拒绝配置（%s），且自动回滚失败：%v；请使用备份 %s 恢复", reloadErr.Error(), rbErr, backupPath,
				)
			}
			return ProfileApplyResponse{}, mapControllerMutationError(reloadErr)
		}
	} else {
		reloaded = true
	}

	now := time.Now().Unix()
	if err := s.store.SaveBuilderAppliedState(profile.ID, now, backupPath); err != nil {
		return ProfileApplyResponse{}, err
	}

	msg := fmt.Sprintf("已切换至方案「%s」并热重载 Mihomo（%d 个订阅、%d 个代理组、%d 条规则）", profile.Name, composed.providerCount, composed.groupCount, composed.ruleCount)
	if !reloaded {
		msg = fmt.Sprintf("已将方案「%s」写入 config.yaml 并备份，但 Mihomo 控制器未响应热重载，请在 Mihomo 恢复运行后核实", profile.Name)
	}

	return ProfileApplyResponse{
		Message:    msg,
		ProfileID:  profile.ID,
		ConfigPath: configPath,
		BackupPath: backupPath,
		Reloaded:   reloaded,
		AppliedAt:  now,
	}, nil
}

func (s *Service) ImportBuilderFromRuntime() (BuilderImportResponse, error) {
	dataDir := s.resolveSettings().dataDir
	rtDoc, err := readRuntimeConfigDoc(dataDir)
	if err != nil {
		return BuilderImportResponse{}, err
	}

	// 1. 导入 HTTP proxy-providers
	importedSubIDs := make([]string, 0)
	if rawProviders, ok := rtDoc.doc["proxy-providers"].(map[string]any); ok {
		names := make([]string, 0, len(rawProviders))
		for k := range rawProviders {
			names = append(names, k)
		}
		// 保持可预测顺序
		for i := 0; i < len(names); i++ {
			for j := i + 1; j < len(names); j++ {
				if names[j] < names[i] {
					names[i], names[j] = names[j], names[i]
				}
			}
		}
		for _, k := range names {
			entry, ok := rawProviders[k].(map[string]any)
			if !ok {
				continue
			}
			typ, _ := entry["type"].(string)
			rawURL, _ := entry["url"].(string)
			if typ != "http" || strings.TrimSpace(rawURL) == "" {
				continue
			}
			interval := 3600
			if iv, ok := intFromAny(entry["interval"]); ok && iv >= 60 {
				interval = iv
			}
			hcEnabled := true
			hcURL := defaultDelayTestURL
			hcInterval := 600
			if hc, ok := entry["health-check"].(map[string]any); ok {
				if en, ok := hc["enable"].(bool); ok {
					hcEnabled = en
				}
				if u, ok := hc["url"].(string); ok && strings.TrimSpace(u) != "" {
					hcURL = strings.TrimSpace(u)
				}
				if iv, ok := intFromAny(hc["interval"]); ok && iv >= 30 {
					hcInterval = iv
				}
			}
			filter, _ := entry["filter"].(string)
			excludeFilter, _ := entry["exclude-filter"].(string)
			filePath, _ := entry["path"].(string)
			if _, err := s.store.UpsertSubscription(SubscriptionItem{
				ID:                  k,
				URL:                 strings.TrimSpace(rawURL),
				Interval:            interval,
				Filter:              strings.TrimSpace(filter),
				ExcludeFilter:       strings.TrimSpace(excludeFilter),
				HealthCheckEnabled:  hcEnabled,
				HealthCheckURL:      hcURL,
				HealthCheckInterval: hcInterval,
				FilePath:            strings.TrimSpace(filePath),
			}, ""); err != nil {
				return BuilderImportResponse{}, err
			}
			importedSubIDs = append(importedSubIDs, k)
		}
	}

	// 2. 导入 proxy-groups（保留原排列顺序）
	importedGroupNames := make([]string, 0)
	if rawGroups, ok := rtDoc.doc["proxy-groups"].([]any); ok {
		for idx, gRaw := range rawGroups {
			g, ok := gRaw.(map[string]any)
			if !ok {
				continue
			}
			gName, _ := g["name"].(string)
			gName = sanitizeSingleLineName(gName)
			if gName == "" {
				continue
			}
			gType, _ := g["type"].(string)
			if !isValidBuilderProxyGroupType(gType) {
				gType = "select"
			}
			var use []string
			if rawUse, ok := g["use"].([]any); ok {
				for _, u := range rawUse {
					if us, ok := u.(string); ok && strings.TrimSpace(us) != "" {
						use = append(use, strings.TrimSpace(us))
					}
				}
			}
			var proxies []string
			if rawProxies, ok := g["proxies"].([]any); ok {
				for _, p := range rawProxies {
					if ps, ok := p.(string); ok && strings.TrimSpace(ps) != "" {
						proxies = append(proxies, strings.TrimSpace(ps))
					}
				}
			}
			filter, _ := g["filter"].(string)
			excludeFilter, _ := g["exclude-filter"].(string)
			testURL, _ := g["url"].(string)
			if strings.TrimSpace(testURL) == "" {
				testURL = defaultDelayTestURL
			}
			interval := 300
			if iv, ok := intFromAny(g["interval"]); ok && iv >= 30 {
				interval = iv
			}
			var tol *int
			if tv, ok := intFromAny(g["tolerance"]); ok && tv >= 0 {
				v := tv
				tol = &v
			}
			lazy := false
			if lv, ok := g["lazy"].(bool); ok {
				lazy = lv
			}
			if _, err := s.store.UpsertProxyGroup(ProxyGroupItem{
				Name:          gName,
				Type:          gType,
				Use:           use,
				Proxies:       proxies,
				Filter:        strings.TrimSpace(filter),
				ExcludeFilter: strings.TrimSpace(excludeFilter),
				URL:           strings.TrimSpace(testURL),
				Interval:      interval,
				Tolerance:     tol,
				Lazy:          lazy,
			}, "", idx); err != nil {
				return BuilderImportResponse{}, err
			}
			importedGroupNames = append(importedGroupNames, gName)
		}
	}

	// 3. 按连续目标分组导入 rules 为 rule-sets（保留优先级顺序）
	type ruleBlock struct {
		target  string
		entries []RuleEntry
	}
	var blocks []ruleBlock
	matchTarget := "DIRECT"
	if len(importedGroupNames) > 0 {
		matchTarget = importedGroupNames[0]
	}

	if rawRules, ok := rtDoc.doc["rules"].([]any); ok {
		for _, rRaw := range rawRules {
			line, ok := rRaw.(string)
			if !ok {
				continue
			}
			parsed := parseConfigRuleLine(line)
			if parsed == nil {
				continue
			}
			if parsed.Type == "MATCH" {
				if parsed.Target != "" {
					matchTarget = parsed.Target
				}
				continue
			}
			if !isFlClashRuleType(parsed.Type) {
				continue
			}
			entry := RuleEntry{
				Type:      parsed.Type,
				Value:     parsed.Value,
				NoResolve: parsed.NoResolve,
			}
			if len(blocks) == 0 || blocks[len(blocks)-1].target != parsed.Target {
				blocks = append(blocks, ruleBlock{
					target:  parsed.Target,
					entries: []RuleEntry{entry},
				})
			} else {
				blocks[len(blocks)-1].entries = append(blocks[len(blocks)-1].entries, entry)
			}
		}
	}

	bindings := make([]ProfileRuleBinding, 0, len(blocks))
	for idx, blk := range blocks {
		slug := fmt.Sprintf("runtime-block-%d", idx+1)
		rsName := fmt.Sprintf("运行配置 · %s", blk.target)
		if len(blocks) > 1 && idx > 0 {
			// 若同一目标被拆成了多段，加序号区分
			seenTarget := false
			for j := 0; j < idx; j++ {
				if blocks[j].target == blk.target {
					seenTarget = true
					break
				}
			}
			if seenTarget {
				rsName = fmt.Sprintf("运行配置 · %s (#%d)", blk.target, idx+1)
			}
		}
		if _, err := s.store.UpsertRuleSet(slug, UpsertRuleSetBody{
			Name:          rsName,
			Description:   fmt.Sprintf("从 %s 导入的第 %d 段规则（原出口：%s）", rtDoc.filePath, idx+1, blk.target),
			DefaultTarget: blk.target,
			Rules:         blk.entries,
		}); err != nil {
			return BuilderImportResponse{}, err
		}
		bindings = append(bindings, ProfileRuleBinding{Slug: slug, Target: nil})
	}

	profileID := "runtime-default"
	if _, err := s.store.UpsertProfile(profileID, UpsertProfileBody{
		Name:            "路由器当前方案",
		Description:     fmt.Sprintf("从 %s 导入的基线配置", rtDoc.filePath),
		SubscriptionIDs: importedSubIDs,
		ProxyGroupNames: importedGroupNames,
		RuleSetBindings: bindings,
		MatchTarget:     matchTarget,
	}); err != nil {
		return BuilderImportResponse{}, err
	}
	if err := s.store.SaveBuilderAppliedState(profileID, time.Now().Unix(), ""); err != nil {
		return BuilderImportResponse{}, err
	}

	return BuilderImportResponse{
		Message: fmt.Sprintf(
			"已从运行配置导入 %d 个订阅、%d 个代理组、%d 组规则集，并生成方案「路由器当前方案」",
			len(importedSubIDs), len(importedGroupNames), len(bindings),
		),
		ImportedSubscriptions: len(importedSubIDs),
		ImportedGroups:        len(importedGroupNames),
		ImportedRuleSets:      len(bindings),
		ProfileID:             profileID,
	}, nil
}

// Helper for HTTP method guard when needed
var _ = http.MethodPut
