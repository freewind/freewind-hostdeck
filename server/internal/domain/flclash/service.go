package flclash

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
)

type Service struct {
	cfg   *config.Config
	store *Store
	ctrl  *controllerClient
	geo   *geoCache
}

func New(cfg *config.Config) (*Service, error) {
	store, err := NewStore(cfg.SettingsDatabaseFile, cfg.FlClashRuleSetsDir)
	if err != nil {
		return nil, err
	}
	s := &Service{
		cfg:   cfg,
		store: store,
		geo:   newGeoCache(),
	}
	s.ctrl = newControllerClient(s)
	return s, nil
}

func (s *Service) Close() error {
	if s == nil || s.store == nil {
		return nil
	}
	return s.store.Close()
}

func availabilityOf(state string, msg *string) Availability {
	return Availability{State: state, Message: msg}
}

func unavailableResult(err error) Availability {
	var ce *controllerError
	if errors.As(err, &ce) {
		state := "unavailable"
		switch ce.kind {
		case errCtrlDisabled:
			state = "controller_disabled"
		case errNotConfigured:
			state = "not_configured"
		case errUnauthorized:
			state = "unauthorized"
		}
		m := ce.message
		return availabilityOf(state, &m)
	}
	m := "无法读取 FlClash 控制接口"
	return availabilityOf("unavailable", &m)
}

func mapControllerMutationError(err error) error {
	var ce *controllerError
	if errors.As(err, &ce) {
		switch ce.kind {
		case errUnauthorized:
			return httpx.Forbidden(ce.message)
		case errNotFound:
			return httpx.NotFound(ce.message)
		default:
			return httpx.Conflict(ce.message)
		}
	}
	return err
}

func nullableNonNegFloat(v any) *float64 {
	switch n := v.(type) {
	case float64:
		if !math.IsNaN(n) && !math.IsInf(n, 0) && n >= 0 {
			return &n
		}
	case int:
		if n >= 0 {
			f := float64(n)
			return &f
		}
	case int64:
		if n >= 0 {
			f := float64(n)
			return &f
		}
	}
	return nil
}

func nullableString(v any) *string {
	s, ok := v.(string)
	if !ok || s == "" {
		return nil
	}
	if len(s) > 2048 {
		s = s[:2048]
	}
	return &s
}

type sectionResult struct {
	value       map[string]any
	targetLabel string
	status      Availability
}

func (s *Service) readSection(ctx context.Context, endpoint string) sectionResult {
	val, targetLabel, err := s.ctrl.requestRead(ctx, endpoint)
	if err != nil {
		return sectionResult{status: unavailableResult(err)}
	}
	m, _ := val.(map[string]any)
	return sectionResult{
		value:       m,
		targetLabel: targetLabel,
		status:      availabilityOf("available", nil),
	}
}

func (s *Service) GetStatus(ctx context.Context) StatusResponse {
	var verRes, cfgRes, trfRes sectionResult
	var wg sync.WaitGroup
	wg.Add(3)
	go func() { defer wg.Done(); verRes = s.readSection(ctx, "version") }()
	go func() { defer wg.Done(); cfgRes = s.readSection(ctx, "configs") }()
	go func() { defer wg.Done(); trfRes = s.readSection(ctx, "traffic") }()
	wg.Wait()

	var failures []sectionResult
	for _, r := range []sectionResult{verRes, cfgRes, trfRes} {
		if r.status.State != "available" {
			failures = append(failures, r)
		}
	}
	state := "available"
	hasState := func(st string) bool {
		for _, f := range failures {
			if f.status.State == st {
				return true
			}
		}
		return false
	}
	switch {
	case hasState("controller_disabled"):
		state = "controller_disabled"
	case hasState("unauthorized"):
		state = "unauthorized"
	case hasState("not_configured"):
		state = "not_configured"
	case len(failures) > 0:
		state = "unavailable"
	}

	var availMsg *string
	if state != "available" && len(failures) > 0 {
		availMsg = failures[0].status.Message
	}

	var targetPtr *string
	for _, lbl := range []string{verRes.targetLabel, cfgRes.targetLabel, trfRes.targetLabel} {
		if lbl != "" {
			v := lbl
			targetPtr = &v
			break
		}
	}

	var core StatusCore
	if verRes.status.State == "available" && verRes.value != nil {
		if v, ok := verRes.value["version"].(string); ok {
			core.Version = &v
		}
		if m, ok := verRes.value["meta"].(bool); ok {
			core.Meta = &m
		}
	}

	var cfgOut StatusConfig
	if cfgRes.status.State == "available" && cfgRes.value != nil {
		if m, ok := cfgRes.value["mode"].(string); ok {
			cfgOut.Mode = &m
		}
		if tun, ok := cfgRes.value["tun"].(map[string]any); ok {
			if en, ok := tun["enable"].(bool); ok {
				cfgOut.TunEnabled = &en
			}
		}
		if mp, ok := intFromAny(cfgRes.value["mixed-port"]); ok {
			cfgOut.MixedPort = &mp
		}
		if al, ok := cfgRes.value["allow-lan"].(bool); ok {
			cfgOut.AllowLan = &al
		}
	}

	var trf StatusTraffic
	if trfRes.status.State == "available" && trfRes.value != nil {
		trf.UploadRate = nullableNonNegFloat(trfRes.value["up"])
		trf.DownloadRate = nullableNonNegFloat(trfRes.value["down"])
		trf.UploadTotal = nullableNonNegFloat(trfRes.value["upTotal"])
		trf.DownloadTotal = nullableNonNegFloat(trfRes.value["downTotal"])
	}

	return StatusResponse{
		SampledAt:        time.Now().UnixMilli(),
		Availability:     availabilityOf(state, availMsg),
		ClientKind:       detectProxyClientKind(s.resolveSettings().dataDir),
		ControllerTarget: targetPtr,
		Core:             core,
		Config:           cfgOut,
		Traffic:          trf,
		Sections: StatusSections{
			Core:    verRes.status,
			Config:  cfgRes.status,
			Traffic: trfRes.status,
		},
	}
}

func (s *Service) SetMode(ctx context.Context, mode string) (string, error) {
	labels := map[string]string{
		"rule":   "规则模式（rule）",
		"global": "全局模式（global）",
		"direct": "直连模式（direct）",
	}
	label, ok := labels[mode]
	if !ok {
		return "", httpx.BadRequest("不支持的运行模式")
	}
	if _, err := s.ctrl.requestWrite(ctx, http.MethodPatch, "/configs", map[string]string{"mode": mode}, 0, true); err != nil {
		return "", mapControllerMutationError(err)
	}
	return "已切换运行模式为 " + label, nil
}

func (s *Service) GetProxies(ctx context.Context) ProxiesResponse {
	val, _, err := s.ctrl.requestRead(ctx, "proxies")
	if err != nil {
		return ProxiesResponse{
			SampledAt:    time.Now().UnixMilli(),
			Availability: unavailableResult(err),
			Proxies:      make([]ProxyItem, 0),
		}
	}
	root, ok := val.(map[string]any)
	rawMap, ok2 := root["proxies"].(map[string]any)
	if !ok || !ok2 {
		return ProxiesResponse{
			SampledAt:    time.Now().UnixMilli(),
			Availability: unavailableResult(&controllerError{kind: errInvalidResp, message: "FlClash 代理组数据格式无效"}),
			Proxies:      make([]ProxyItem, 0),
		}
	}

	names := make([]string, 0, len(rawMap))
	for k := range rawMap {
		names = append(names, k)
	}
	sort.Strings(names)
	if len(names) > 2000 {
		names = names[:2000]
	}

	proxies := make([]ProxyItem, 0, len(names))
	for _, name := range names {
		m, ok := rawMap[name].(map[string]any)
		if !ok {
			continue
		}
		typ, ok := m["type"].(string)
		if !ok {
			continue
		}
		var alive *bool
		if a, ok := m["alive"].(bool); ok {
			alive = &a
		}
		var selected *string
		if now, ok := m["now"].(string); ok {
			selected = &now
		}
		var fixed *string
		if fx, ok := m["fixed"].(string); ok && fx != "" {
			fixed = &fx
		}
		members := make([]string, 0)
		if all, ok := m["all"].([]any); ok {
			for _, item := range all {
				if ms, ok := item.(string); ok && len(members) < 1000 {
					members = append(members, ms)
				}
			}
		}
		delays := make([]ProxyDelayHistory, 0)
		if hist, ok := m["history"].([]any); ok {
			for _, h := range hist {
				hm, ok := h.(map[string]any)
				if !ok {
					continue
				}
				t, ok1 := hm["time"].(string)
				d := nullableNonNegFloat(hm["delay"])
				if ok1 && d != nil {
					delays = append(delays, ProxyDelayHistory{Time: t, Delay: *d})
				}
			}
			if len(delays) > 32 {
				delays = delays[len(delays)-32:]
			}
		}
		proxies = append(proxies, ProxyItem{
			Name:     name,
			Type:     typ,
			Alive:    alive,
			Selected: selected,
			Fixed:    fixed,
			Members:  members,
			Delays:   delays,
		})
	}
	return ProxiesResponse{
		SampledAt:    time.Now().UnixMilli(),
		Availability: availabilityOf("available", nil),
		Proxies:      proxies,
	}
}

func (s *Service) SelectProxy(ctx context.Context, group, member string) (string, error) {
	path := "/proxies/" + url.PathEscape(group)
	if _, err := s.ctrl.requestWrite(ctx, http.MethodPut, path, map[string]string{"name": member}, 0, true); err != nil {
		return "", mapControllerMutationError(err)
	}
	return fmt.Sprintf("已将「%s」切换至「%s」", group, member), nil
}

func (s *Service) UnpinProxy(ctx context.Context, group string) (string, error) {
	path := "/proxies/" + url.PathEscape(group)
	if _, err := s.ctrl.requestWrite(ctx, http.MethodDelete, path, nil, 0, true); err != nil {
		return "", mapControllerMutationError(err)
	}
	return fmt.Sprintf("已取消「%s」的固定节点，恢复自动选择", group), nil
}

func (s *Service) TestProxyDelay(ctx context.Context, body TestDelayBody) (TestDelayResponse, error) {
	timeoutMs := defaultDelayTimeout
	if body.TimeoutMs != nil {
		timeoutMs = *body.TimeoutMs
	}
	testURL := defaultDelayTestURL
	if body.URL != nil && strings.TrimSpace(*body.URL) != "" {
		testURL = strings.TrimSpace(*body.URL)
	}
	prefix := "/proxies/"
	if body.IsGroup {
		prefix = "/group/"
	}
	q := url.Values{}
	q.Set("url", testURL)
	q.Set("timeout", strconv.Itoa(timeoutMs))
	path := prefix + url.PathEscape(body.Name) + "/delay?" + q.Encode()

	raw, err := s.ctrl.requestWrite(ctx, http.MethodGet, path, nil, time.Duration(timeoutMs+2000)*time.Millisecond, false)
	if err != nil {
		return TestDelayResponse{}, mapControllerMutationError(err)
	}

	if body.IsGroup {
		delays := make(map[string]float64)
		var fastest *float64
		if m, ok := raw.(map[string]any); ok {
			for k, v := range m {
				if d := nullableNonNegFloat(v); d != nil {
					delays[k] = *d
					if fastest == nil || *d < *fastest {
						val := *d
						fastest = &val
					}
				}
			}
		}
		msg := fmt.Sprintf("「%s」测速完成，但未测出可用节点", body.Name)
		if len(delays) > 0 && fastest != nil {
			msg = fmt.Sprintf("「%s」测速完成：%d 个可用，最低 %s ms", body.Name, len(delays), fmtFloatMS(*fastest))
		}
		return TestDelayResponse{
			Name:    body.Name,
			IsGroup: true,
			Delay:   fastest,
			Delays:  delays,
			Message: msg,
		}, nil
	}

	var delay *float64
	if m, ok := raw.(map[string]any); ok {
		delay = nullableNonNegFloat(m["delay"])
	}
	msg := fmt.Sprintf("「%s」测速超时或不可达", body.Name)
	if delay != nil {
		msg = fmt.Sprintf("「%s」延迟 %s ms", body.Name, fmtFloatMS(*delay))
	}
	return TestDelayResponse{
		Name:    body.Name,
		IsGroup: false,
		Delay:   delay,
		Message: msg,
	}, nil
}

func (s *Service) GetConnections(ctx context.Context) ConnectionsResponse {
	val, _, err := s.ctrl.requestRead(ctx, "connections")
	if err != nil {
		return ConnectionsResponse{
			SampledAt:    time.Now().UnixMilli(),
			Availability: unavailableResult(err),
			Connections:  make([]ConnectionItem, 0),
		}
	}
	root, ok := val.(map[string]any)
	rawList, ok2 := root["connections"].([]any)
	if !ok || !ok2 {
		return ConnectionsResponse{
			SampledAt:    time.Now().UnixMilli(),
			Availability: unavailableResult(&controllerError{kind: errInvalidResp, message: "FlClash 连接数据格式无效"}),
			Connections:  make([]ConnectionItem, 0),
		}
	}

	conns := make([]ConnectionItem, 0, min(len(rawList), maxConnections))
	for _, raw := range rawList {
		if len(conns) >= maxConnections {
			break
		}
		m, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		meta, ok := m["metadata"].(map[string]any)
		if !ok {
			continue
		}
		id, _ := m["id"].(string)
		if len(id) > 256 {
			id = id[:256]
		}
		dest := nullableString(meta["host"])
		if dest == nil {
			dest = nullableString(meta["destinationIP"])
		}
		var upload, download float64
		if u := nullableNonNegFloat(m["upload"]); u != nil {
			upload = *u
		}
		if d := nullableNonNegFloat(m["download"]); d != nil {
			download = *d
		}
		startedAt, _ := m["start"].(string)
		chains := make([]string, 0)
		if rawChains, ok := m["chains"].([]any); ok {
			for _, ch := range rawChains {
				if cs, ok := ch.(string); ok && len(chains) < 32 {
					chains = append(chains, cs)
				}
			}
		}
		conns = append(conns, ConnectionItem{
			ID:          id,
			Source:      nullableString(meta["sourceIP"]),
			Destination: dest,
			Network:     nullableString(meta["network"]),
			Process:     nullableString(meta["process"]),
			Upload:      upload,
			Download:    download,
			StartedAt:   startedAt,
			Chains:      chains,
			Rule:        nullableString(m["rule"]),
			RulePayload: nullableString(m["rulePayload"]),
		})
	}
	lim := maxConnections
	return ConnectionsResponse{
		SampledAt:    time.Now().UnixMilli(),
		Availability: availabilityOf("available", nil),
		Total:        len(rawList),
		Truncated:    len(rawList) > maxConnections,
		Limit:        &lim,
		Connections:  conns,
	}
}

func (s *Service) CloseConnection(ctx context.Context, id string) (string, error) {
	if _, err := s.ctrl.requestWrite(ctx, http.MethodDelete, "/connections/"+url.PathEscape(id), nil, 0, true); err != nil {
		return "", mapControllerMutationError(err)
	}
	return "已断开该连接", nil
}

func (s *Service) CloseAllConnections(ctx context.Context) (string, error) {
	if _, err := s.ctrl.requestWrite(ctx, http.MethodDelete, "/connections", nil, 0, true); err != nil {
		return "", mapControllerMutationError(err)
	}
	return "已断开全部活动连接", nil
}

const providerUpdateConcurrency = 3

type providerUpdateDeps struct {
	readProviders  func() (ProvidersResponse, error)
	updateProvider func(ctx context.Context, providerName string) error
}

func isControllerAvailabilityError(err error) bool {
	var ce *controllerError
	if !errors.As(err, &ce) {
		return false
	}
	switch ce.kind {
	case errCtrlDisabled, errNotConfigured, errUnauthorized, errUnavailable:
		return true
	default:
		return false
	}
}

func (s *Service) UpdateProviders(ctx context.Context, body UpdateProvidersBody, injected ...providerUpdateDeps) (UpdateProvidersResponse, error) {
	deps := providerUpdateDeps{
		readProviders:  s.ReadProviders,
		updateProvider: s.ctrl.updateProvider,
	}
	if len(injected) > 0 {
		if injected[0].readProviders != nil {
			deps.readProviders = injected[0].readProviders
		}
		if injected[0].updateProvider != nil {
			deps.updateProvider = injected[0].updateProvider
		}
	}

	var targetID *string
	if body.ID != nil {
		trimmed := strings.TrimSpace(*body.ID)
		if !isValidProviderID(trimmed) {
			return UpdateProvidersResponse{}, httpx.BadRequest("非法的订阅标识")
		}
		if trimmed == inlineProviderID {
			return UpdateProvidersResponse{}, httpx.BadRequest("内联节点不支持远程订阅更新")
		}
		targetID = &trimmed
	}

	initial, err := deps.readProviders()
	if err != nil {
		return UpdateProvidersResponse{}, err
	}

	var targets []ProviderItem
	if targetID != nil {
		var matched *ProviderItem
		for i := range initial.Providers {
			if initial.Providers[i].ID == *targetID {
				matched = &initial.Providers[i]
				break
			}
		}
		if matched == nil {
			return UpdateProvidersResponse{}, httpx.NotFound("订阅不存在：未在 FlClash / Mihomo 中找到该配置")
		}
		if !matched.Updatable {
			return UpdateProvidersResponse{}, httpx.BadRequest("该订阅不是运行中的 HTTP 远程订阅，无法通过内核自动更新")
		}
		targets = []ProviderItem{*matched}
	} else {
		for _, item := range initial.Providers {
			if item.Updatable {
				targets = append(targets, item)
			}
		}
		if len(targets) == 0 {
			return UpdateProvidersResponse{}, httpx.NotFound("当前配置中没有可远程更新的 HTTP 订阅（proxy-providers）")
		}
	}

	if targetID != nil && len(targets) == 1 {
		single := targets[0]
		if err := deps.updateProvider(ctx, single.Name); err != nil {
			return UpdateProvidersResponse{}, mapControllerMutationError(err)
		}
		nodeCount := single.NodeCount
		updatedAt := single.UpdatedAt
		if refreshed, rerr := deps.readProviders(); rerr == nil {
			for _, item := range refreshed.Providers {
				if item.ID == single.ID {
					nodeCount = item.NodeCount
					updatedAt = item.UpdatedAt
					break
				}
			}
		}
		nc := nodeCount
		return UpdateProvidersResponse{
			Message:      fmt.Sprintf("已更新订阅「%s」（共 %d 个节点）", single.Name, nodeCount),
			UpdatedCount: 1,
			FailedCount:  0,
			Results: []ProviderUpdateResult{{
				ID:        single.ID,
				Name:      single.Name,
				Success:   true,
				NodeCount: &nc,
				UpdatedAt: updatedAt,
				Message:   fmt.Sprintf("共 %d 个节点", nodeCount),
			}},
		}, nil
	}

	type attempt struct {
		id      string
		name    string
		success bool
		err     error
	}
	attempts := make([]attempt, len(targets))
	jobs := make(chan int, len(targets))
	for i := range targets {
		jobs <- i
	}
	close(jobs)

	workers := providerUpdateConcurrency
	if len(targets) < workers {
		workers = len(targets)
	}
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				p := targets[idx]
				uerr := deps.updateProvider(ctx, p.Name)
				attempts[idx] = attempt{
					id:      p.ID,
					name:    p.Name,
					success: uerr == nil,
					err:     uerr,
				}
			}
		}()
	}
	wg.Wait()

	var succeededCount, failedCount int
	allAvailabilityErr := true
	var firstErr error
	for _, a := range attempts {
		if a.success {
			succeededCount++
			allAvailabilityErr = false
		} else {
			failedCount++
			if firstErr == nil {
				firstErr = a.err
			}
			if !isControllerAvailabilityError(a.err) {
				allAvailabilityErr = false
			}
		}
	}
	if succeededCount == 0 && failedCount > 0 && allAvailabilityErr && firstErr != nil {
		return UpdateProvidersResponse{}, mapControllerMutationError(firstErr)
	}

	latestMap := make(map[string]ProviderItem, len(targets))
	for _, item := range targets {
		latestMap[item.ID] = item
	}
	if succeededCount > 0 {
		if refreshed, rerr := deps.readProviders(); rerr == nil {
			for _, item := range refreshed.Providers {
				latestMap[item.ID] = item
			}
		}
	}

	results := make([]ProviderUpdateResult, 0, len(attempts))
	for _, a := range attempts {
		latest, hasLatest := latestMap[a.id]
		var nc *int
		var ua *int64
		if hasLatest {
			v := latest.NodeCount
			nc = &v
			ua = latest.UpdatedAt
		}
		if a.success {
			msg := "已更新"
			if nc != nil {
				msg = fmt.Sprintf("已更新（%d 个节点）", *nc)
			}
			results = append(results, ProviderUpdateResult{
				ID:        a.id,
				Name:      a.name,
				Success:   true,
				NodeCount: nc,
				UpdatedAt: ua,
				Message:   msg,
			})
		} else {
			msg := "更新订阅失败"
			if a.err != nil && strings.TrimSpace(a.err.Error()) != "" {
				msg = strings.TrimSpace(a.err.Error())
			}
			results = append(results, ProviderUpdateResult{
				ID:        a.id,
				Name:      a.name,
				Success:   false,
				NodeCount: nc,
				UpdatedAt: ua,
				Message:   msg,
			})
		}
	}

	msg := fmt.Sprintf("已更新全部 %d 个订阅", succeededCount)
	if failedCount > 0 {
		if succeededCount == 0 {
			msg = fmt.Sprintf("更新订阅失败（%d 个均未成功）", failedCount)
		} else {
			msg = fmt.Sprintf("已更新 %d 个订阅，%d 个失败", succeededCount, failedCount)
		}
	}
	return UpdateProvidersResponse{
		Message:      msg,
		UpdatedCount: succeededCount,
		FailedCount:  failedCount,
		Results:      results,
	}, nil
}

func (s *Service) validateGeositeValues(rules []RuleEntry) error {
	var values []string
	seen := make(map[string]struct{})
	for _, r := range rules {
		if r.Type != "GEOSITE" {
			continue
		}
		v := strings.ToLower(strings.TrimSpace(r.Value))
		if v == "" {
			continue
		}
		if _, dup := seen[v]; !dup {
			seen[v] = struct{}{}
			values = append(values, v)
		}
	}
	if len(values) == 0 {
		return nil
	}
	_, _, _, cats, err := s.geo.loadGeositeCategories(s.resolveSettings().dataDir)
	if err != nil {
		return nil
	}
	codes := make(map[string]struct{}, len(cats))
	for _, c := range cats {
		codes[strings.ToLower(c.code)] = struct{}{}
	}
	var unknown []string
	for _, v := range values {
		if _, ok := codes[v]; !ok {
			unknown = append(unknown, v)
		}
	}
	if len(unknown) > 0 {
		return httpx.BadRequest(fmt.Sprintf("GEOSITE 分类不存在：%s（可在「规则库与配置」页核对）", strings.Join(unknown, "、")))
	}
	return nil
}

func (s *Service) ListRuleSets() (RuleSetsResponse, error) {
	sets, err := s.store.ListRuleSets()
	if err != nil {
		return RuleSetsResponse{}, err
	}
	legacy := s.store.ReadLegacyCustomRules()
	return RuleSetsResponse{
		RuleSetsDir:           s.store.ruleSetsDir,
		HasLegacyMergeConfig:  len(legacy) > 0,
		LegacyCustomRuleCount: len(legacy),
		RuleSets:              sets,
	}, nil
}

func (s *Service) UpsertRuleSet(slug string, body UpsertRuleSetBody) (RuleSet, error) {
	if !isValidRuleSetSlug(slug) {
		return RuleSet{}, httpx.BadRequest("规则集标识仅支持小写字母、数字和连字符（1~48 字符）")
	}
	if strings.TrimSpace(body.Name) == "" || len([]rune(strings.TrimSpace(body.Name))) > 60 {
		return RuleSet{}, httpx.BadRequest("规则集名称须为 1~60 个字符")
	}
	if err := s.validateGeositeValues(body.Rules); err != nil {
		return RuleSet{}, err
	}
	return s.store.UpsertRuleSet(slug, body)
}

func (s *Service) DeleteRuleSet(slug string) (string, error) {
	deleted, err := s.store.RemoveRuleSet(slug)
	if err != nil {
		return "", err
	}
	if !deleted {
		return "", httpx.NotFound(fmt.Sprintf("规则集「%s」不存在", slug))
	}
	return fmt.Sprintf("已删除规则集「%s」及对应 YAML 文件", slug), nil
}

func (s *Service) ReadRuleSetYaml(slug string) (string, error) {
	rs, err := s.store.GetRuleSet(slug)
	if err != nil {
		return "", err
	}
	if rs == nil {
		return "", httpx.NotFound(fmt.Sprintf("规则集「%s」不存在", slug))
	}
	return renderRuleSetYaml(rs.Rules), nil
}

func (s *Service) ImportRuleSet(body ImportRuleSetBody) (ImportRuleSetResponse, error) {
	mergeExisting := body.MergeExisting == nil || *body.MergeExisting

	if body.Source == "runtimeConfig" {
		if !isValidRuleSetSlug(body.Slug) {
			return ImportRuleSetResponse{}, httpx.BadRequest("规则集标识不合法")
		}
		if strings.TrimSpace(body.TargetFilter) == "" || strings.TrimSpace(body.Name) == "" {
			return ImportRuleSetResponse{}, httpx.BadRequest("targetFilter 和 name 不能为空")
		}
		routing, err := s.ReadRouting()
		if err != nil {
			return ImportRuleSetResponse{}, err
		}
		var extracted []RuleEntry
		for _, r := range routing.Rules {
			if r.Target != body.TargetFilter || !isFlClashRuleType(r.Type) {
				continue
			}
			extracted = append(extracted, RuleEntry{
				Type:      r.Type,
				Value:     r.Value,
				NoResolve: r.NoResolve,
			})
		}
		if len(extracted) == 0 {
			return ImportRuleSetResponse{}, httpx.NotFound(fmt.Sprintf("当前 config.yaml 中「%s」下没有可导入的标准规则", body.TargetFilter))
		}
		var baseRules []RuleEntry
		if mergeExisting {
			if existing, _ := s.store.GetRuleSet(body.Slug); existing != nil {
				baseRules = existing.Rules
			}
		}
		merged := normalizeRuleEntries(append(baseRules, extracted...))
		desc := strings.TrimSpace(body.Description)
		if desc == "" {
			desc = fmt.Sprintf("从 FlClash config.yaml（%s）导入", body.TargetFilter)
		}
		defTarget := body.TargetFilter
		if body.DefaultTarget != nil && strings.TrimSpace(*body.DefaultTarget) != "" {
			defTarget = strings.TrimSpace(*body.DefaultTarget)
		}
		if _, err := s.store.UpsertRuleSet(body.Slug, UpsertRuleSetBody{
			Name:          body.Name,
			Description:   desc,
			DefaultTarget: defTarget,
			Rules:         merged,
		}); err != nil {
			return ImportRuleSetResponse{}, err
		}
		return ImportRuleSetResponse{
			Message:       fmt.Sprintf("已导入 %d 条规则到「%s」（合并去重后共 %d 条）", len(extracted), body.Name, len(merged)),
			ImportedSlugs: []string{body.Slug},
			ImportedCount: len(extracted),
		}, nil
	}

	if body.Source != "legacyMerge" {
		return ImportRuleSetResponse{}, httpx.BadRequest("不支持的导入来源")
	}

	legacyRules := s.store.ReadLegacyCustomRules()
	if len(legacyRules) == 0 {
		return ImportRuleSetResponse{}, httpx.NotFound("未在历史 clash_merge_config 中找到可导入的自定义规则")
	}
	byTarget := make(map[string][]RuleEntry)
	var targetOrder []string
	for _, r := range legacyRules {
		if _, ok := byTarget[r.target]; !ok {
			targetOrder = append(targetOrder, r.target)
		}
		byTarget[r.target] = append(byTarget[r.target], RuleEntry{Type: r.ruleType, Value: r.value})
	}

	type presetMeta struct {
		slug          string
		name          string
		defaultTarget string
	}
	presets := map[string]presetMeta{
		"direct": {slug: "legacy-direct", name: "旧版自定义直连", defaultTarget: "DIRECT"},
		"reject": {slug: "legacy-reject", name: "旧版自定义拒绝", defaultTarget: "REJECT"},
		"proxy":  {slug: "legacy-proxy", name: "旧版自定义代理", defaultTarget: "__PRIMARY__"},
	}

	importedSlugs := make([]string, 0, len(targetOrder))
	importedCount := 0
	fallbackIdx := 1
	for _, target := range targetOrder {
		rules := byTarget[target]
		var slug, name, defTarget string
		if p, ok := presets[target]; ok {
			slug, name, defTarget = p.slug, p.name, p.defaultTarget
		} else {
			rawSlug := normalizeRuleSetSlug("legacy-" + target)
			if isValidRuleSetSlug(rawSlug) {
				slug = rawSlug
			} else {
				slug = fmt.Sprintf("legacy-group-%d", fallbackIdx)
				fallbackIdx++
			}
			name = "旧版规则 · " + target
			defTarget = target
		}
		var baseRules []RuleEntry
		if mergeExisting {
			if existing, _ := s.store.GetRuleSet(slug); existing != nil {
				baseRules = existing.Rules
			}
		}
		merged := normalizeRuleEntries(append(baseRules, rules...))
		if _, err := s.store.UpsertRuleSet(slug, UpsertRuleSetBody{
			Name:          name,
			Description:   fmt.Sprintf("从历史 Clash Verge 合并规则（%s）迁移", target),
			DefaultTarget: defTarget,
			Rules:         merged,
		}); err != nil {
			return ImportRuleSetResponse{}, err
		}
		importedSlugs = append(importedSlugs, slug)
		importedCount += len(rules)
	}
	return ImportRuleSetResponse{
		Message:       fmt.Sprintf("已从历史规则迁移 %d 条规则到 %d 个可复用规则集", importedCount, len(importedSlugs)),
		ImportedSlugs: importedSlugs,
		ImportedCount: importedCount,
	}, nil
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/flclash/status", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, s.GetStatus(r.Context()))
	})

	mux.HandleFunc("PATCH /api/flclash/mode", func(w http.ResponseWriter, r *http.Request) {
		var body SetModeBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		msg, err := s.SetMode(r.Context(), body.Mode)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("GET /api/flclash/proxies", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, s.GetProxies(r.Context()))
	})

	mux.HandleFunc("PUT /api/flclash/proxies/select", func(w http.ResponseWriter, r *http.Request) {
		var body SelectProxyBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		group := strings.TrimSpace(body.Group)
		member := strings.TrimSpace(body.Member)
		if group == "" || len([]rune(group)) > 200 || member == "" || len([]rune(member)) > 200 {
			httpx.WriteError(w, httpx.BadRequest("代理组或节点名称不合法"))
			return
		}
		msg, err := s.SelectProxy(r.Context(), group, member)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/flclash/proxies/unpin", func(w http.ResponseWriter, r *http.Request) {
		var body UnpinProxyBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		group := strings.TrimSpace(body.Group)
		if group == "" || len([]rune(group)) > 200 {
			httpx.WriteError(w, httpx.BadRequest("代理组名称不合法"))
			return
		}
		msg, err := s.UnpinProxy(r.Context(), group)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/flclash/proxies/delay", func(w http.ResponseWriter, r *http.Request) {
		var body TestDelayBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		body.Name = strings.TrimSpace(body.Name)
		if body.Name == "" || len([]rune(body.Name)) > 200 {
			httpx.WriteError(w, httpx.BadRequest("名称不能为空"))
			return
		}
		if body.URL != nil {
			u := strings.TrimSpace(*body.URL)
			if len(u) > 300 || !reDelayURL.MatchString(u) {
				httpx.WriteError(w, httpx.BadRequest("测速地址必须以 http:// 或 https:// 开头"))
				return
			}
			body.URL = &u
		}
		if body.TimeoutMs != nil && (*body.TimeoutMs < 500 || *body.TimeoutMs > 15000) {
			httpx.WriteError(w, httpx.BadRequest("timeoutMs 必须在 500~15000 之间"))
			return
		}
		res, err := s.TestProxyDelay(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/connections", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, s.GetConnections(r.Context()))
	})

	mux.HandleFunc("DELETE /api/flclash/connections", func(w http.ResponseWriter, r *http.Request) {
		msg, err := s.CloseAllConnections(r.Context())
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("DELETE /api/flclash/connections/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" || len(id) > 256 {
			httpx.WriteError(w, httpx.BadRequest("连接 ID 不合法"))
			return
		}
		msg, err := s.CloseConnection(r.Context(), id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("GET /api/flclash/providers", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.ReadProviders()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/flclash/providers/update", func(w http.ResponseWriter, r *http.Request) {
		var body UpdateProvidersBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.UpdateProviders(r.Context(), body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/providers/file", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.URL.Query().Get("id"))
		if id == "" || len(id) > 128 {
			httpx.WriteError(w, httpx.BadRequest("非法的订阅标识"))
			return
		}
		res, err := s.ReadProviderFile(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/routing", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.ReadRouting()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/runtime-config", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.ReadRuntimeConfig()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/rule-sets", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.ListRuleSets()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("PUT /api/flclash/rule-sets/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := strings.TrimSpace(r.PathValue("slug"))
		var body UpsertRuleSetBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.UpsertRuleSet(slug, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("DELETE /api/flclash/rule-sets/{slug}", func(w http.ResponseWriter, r *http.Request) {
		slug := strings.TrimSpace(r.PathValue("slug"))
		if !isValidRuleSetSlug(slug) {
			httpx.WriteError(w, httpx.BadRequest("规则集标识仅支持小写字母、数字和连字符（1~48 字符）"))
			return
		}
		msg, err := s.DeleteRuleSet(slug)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/flclash/rule-sets/import", func(w http.ResponseWriter, r *http.Request) {
		var body ImportRuleSetBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.ImportRuleSet(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/rule-sets/{slug}/yaml", func(w http.ResponseWriter, r *http.Request) {
		slug := strings.TrimSpace(r.PathValue("slug"))
		yamlText, err := s.ReadRuleSetYaml(slug)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.Header().Set("Content-Type", "text/yaml; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(yamlText))
	})

	mux.HandleFunc("GET /api/flclash/lan-subscription", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, s.GetLanSubscriptionStatus(r.Context(), r.Host))
	})

	mux.HandleFunc("POST /api/flclash/lan-subscription", func(w http.ResponseWriter, r *http.Request) {
		var body UpdateLanSubscriptionBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Action != "enable" && body.Action != "disable" && body.Action != "rotate" {
			httpx.WriteError(w, httpx.BadRequest("不支持的订阅操作"))
			return
		}
		res, err := s.UpdateLanSubscription(r.Context(), body.Action, r.Host)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/sub/{file}", func(w http.ResponseWriter, r *http.Request) {
		file := r.PathValue("file")
		yamlText, filename, err := s.ServeLanSubscriptionYaml(r.Context(), file, r.Host)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.Header().Set("Content-Type", "text/yaml; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, filename))
		w.Header().Set("Profile-Update-Interval", "24")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(yamlText))
	})

	mux.HandleFunc("GET /api/flclash/geosite", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.geo.readGeosite(s.resolveSettings().dataDir)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/geoip", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.geo.readGeoip(s.resolveSettings().dataDir)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/geoip-db", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.geo.readMmdb(geoipDbCandidates, "geoipDb", s.resolveSettings().dataDir)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/asn", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.geo.readMmdb(asnCandidates, "asn", s.resolveSettings().dataDir)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/flclash/builder", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.GetBuilderOverview()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/flclash/builder/import-runtime", func(w http.ResponseWriter, r *http.Request) {
		res, err := s.ImportBuilderFromRuntime()
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("PUT /api/flclash/subscriptions", func(w http.ResponseWriter, r *http.Request) {
		var body UpsertSubscriptionBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.UpsertSubscription(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("DELETE /api/flclash/subscriptions", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.URL.Query().Get("id"))
		msg, err := s.DeleteSubscription(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("PUT /api/flclash/proxy-groups", func(w http.ResponseWriter, r *http.Request) {
		var body UpsertProxyGroupBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.UpsertProxyGroup(body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("DELETE /api/flclash/proxy-groups", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimSpace(r.URL.Query().Get("name"))
		msg, err := s.DeleteProxyGroup(name)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("PUT /api/flclash/profiles/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.PathValue("id"))
		var body UpsertProfileBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.UpsertProfile(id, body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("DELETE /api/flclash/profiles/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.PathValue("id"))
		msg, err := s.DeleteProfile(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/flclash/profiles/{id}/preview", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.PathValue("id"))
		res, err := s.PreviewProfile(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/flclash/profiles/{id}/apply", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.PathValue("id"))
		res, err := s.ApplyProfile(r.Context(), id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})
}
