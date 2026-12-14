package pi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"hostdeck/server/internal/httpx"
)

const (
	configModelsFile   = "models.json"
	configSettingsFile = "settings.json"
)

var (
	reSecretKey  = regexp.MustCompile(`(?i)api.?key|authorization|token|secret|credential|password`)
	reProviderID = regexp.MustCompile(`^[\p{L}\p{N}_.:@/-]+$`)
)

var defaultSettingsValues = SettingsDefaults{
	DefaultThinkingLevel: "medium",
	Theme:                "system",
	Retry: SettingsRetryDefaults{
		Enabled:     true,
		MaxRetries:  3,
		BaseDelayMs: 2000,
	},
	Compaction: SettingsCompactionDefaults{
		Enabled:          true,
		ReserveTokens:    16384,
		KeepRecentTokens: 20000,
	},
}

var allowedClearFields = map[string]bool{
	"defaultProvider":      true,
	"defaultModel":         true,
	"defaultThinkingLevel": true,
	"theme":                true,
	"retry":                true,
	"compaction":           true,
}

var allowedClearSubfields = map[string]bool{
	"defaultThinkingLevel":        true,
	"theme":                       true,
	"retry.enabled":               true,
	"retry.maxRetries":            true,
	"retry.baseDelayMs":           true,
	"compaction.enabled":          true,
	"compaction.reserveTokens":    true,
	"compaction.keepRecentTokens": true,
}

type loadedModelsDoc struct {
	doc       map[string]any
	providers map[string]map[string]any
	raw       string
	signature string
	mode      os.FileMode
}

type loadedSettingsDoc struct {
	raw       string
	signature string
	mode      os.FileMode
	settings  map[string]any
	exists    bool
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (s *Service) modelsPath() string {
	return filepath.Join(s.piAgentDir, configModelsFile)
}

func (s *Service) settingsPath() string {
	return filepath.Join(s.piAgentDir, configSettingsFile)
}

func parseModelsDocument(raw, file string) (map[string]any, map[string]map[string]any, error) {
	if len(raw) > MaxConfigBytes {
		return nil, nil, httpx.BadRequest("models.json 超过允许大小：" + file)
	}
	var parsed any
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return nil, nil, httpx.BadRequest("models.json 不是合法 JSON，未修改文件：" + file)
	}
	doc, ok := parsed.(map[string]any)
	if !ok {
		return nil, nil, httpx.BadRequest("models.json 缺少有效的 providers 对象：" + file)
	}
	rawProviders, ok := doc["providers"].(map[string]any)
	if !ok {
		return nil, nil, httpx.BadRequest("models.json 缺少有效的 providers 对象：" + file)
	}
	providers := make(map[string]map[string]any, len(rawProviders))
	for id, v := range rawProviders {
		if pm, ok := v.(map[string]any); ok {
			providers[id] = pm
		} else {
			return nil, nil, httpx.BadRequest("models.json 缺少有效的 providers 对象：" + file)
		}
	}
	return doc, providers, nil
}

func (s *Service) readModelsDocument() (*loadedModelsDoc, error) {
	file := s.modelsPath()
	info, err := os.Lstat(file)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, httpx.NotFound("Pi models.json 不存在：" + file)
		}
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return nil, httpx.Forbidden("拒绝访问非普通 models.json 文件：" + file)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	raw := string(data)
	doc, providers, err := parseModelsDocument(raw, file)
	if err != nil {
		return nil, err
	}
	return &loadedModelsDoc{
		doc:       doc,
		providers: providers,
		raw:       raw,
		signature: sha256Hex(raw),
		mode:      info.Mode().Perm(),
	}, nil
}

func redactHeaders(value any) any {
	switch v := value.(type) {
	case []any:
		out := make([]any, len(v))
		for i, item := range v {
			out[i] = redactHeaders(item)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(v))
		for k, entry := range v {
			if reSecretKey.MatchString(k) {
				if sv, ok := entry.(string); ok && sv != "" {
					out[k] = "••••••"
				} else {
					out[k] = entry
				}
			} else {
				out[k] = redactHeaders(entry)
			}
		}
		return out
	default:
		return value
	}
}

func apiKeyPreviewOf(raw any) string {
	key, ok := raw.(string)
	if !ok || key == "" {
		return ""
	}
	if len(key) > 8 {
		return "••••" + key[len(key)-4:]
	}
	return "••••"
}

func validateProviderID(providerID string) error {
	if providerID == "" ||
		len(providerID) > 256 ||
		strings.TrimSpace(providerID) != providerID ||
		providerID == "__proto__" ||
		!reProviderID.MatchString(providerID) {
		return httpx.BadRequest("provider 名称格式无效")
	}
	return nil
}

func validateProviderPayload(p map[string]any, requireNameAndModels bool) error {
	if p == nil {
		return httpx.BadRequest("provider 配置未通过校验")
	}
	if requireNameAndModels {
		name, _ := p["name"].(string)
		if name == "" || len(name) > 256 {
			return httpx.BadRequest("provider 配置未通过校验")
		}
	}
	baseURL, _ := p["baseUrl"].(string)
	if baseURL == "" || len(baseURL) > 2048 {
		return httpx.BadRequest("provider 配置未通过校验")
	}
	if u, err := url.Parse(baseURL); err != nil || u.Scheme == "" || u.Host == "" {
		return httpx.BadRequest("provider 配置未通过校验")
	}
	apiName, _ := p["api"].(string)
	if apiName == "" || len(apiName) > 128 {
		return httpx.BadRequest("provider 配置未通过校验")
	}
	models, ok := p["models"].([]any)
	if !ok || len(models) > 256 || (requireNameAndModels && len(models) < 1) {
		return httpx.BadRequest("provider 配置未通过校验")
	}
	for _, m := range models {
		mm, ok := m.(map[string]any)
		if !ok {
			return httpx.BadRequest("provider 配置未通过校验")
		}
		id, _ := mm["id"].(string)
		if id == "" || len(id) > 256 {
			return httpx.BadRequest("provider 配置未通过校验")
		}
	}
	return nil
}

func mergeSecrets(existing, input any) any {
	if s, ok := input.(string); ok && s == "••••••" {
		return existing
	}
	switch in := input.(type) {
	case []any:
		prev, _ := existing.([]any)
		out := make([]any, len(in))
		for i, item := range in {
			var p any
			if i < len(prev) {
				p = prev[i]
			}
			out[i] = mergeSecrets(p, item)
		}
		return out
	case map[string]any:
		prev, _ := existing.(map[string]any)
		out := make(map[string]any, len(in))
		for k, v := range in {
			var p any
			if prev != nil {
				p = prev[k]
			}
			out[k] = mergeSecrets(p, v)
		}
		return out
	default:
		return input
	}
}

func mergeProvider(existing map[string]any, input map[string]any, clearAPIKey bool) map[string]any {
	editable := make(map[string]any, len(input))
	var inputAPIKey string
	hasInputAPIKey := false
	for k, v := range input {
		if k == "apiKey" {
			if s, ok := v.(string); ok {
				inputAPIKey = s
				hasInputAPIKey = true
			}
			continue
		}
		editable[k] = v
	}
	if existing == nil {
		existing = map[string]any{}
	}
	next, _ := mergeSecrets(existing, editable).(map[string]any)
	if next == nil {
		next = map[string]any{}
	}
	if name, ok := input["name"].(string); ok {
		next["name"] = name
	}
	if clearAPIKey {
		delete(next, "apiKey")
	} else if hasInputAPIKey && inputAPIKey != "" && inputAPIKey != "••••••" {
		next["apiKey"] = inputAPIKey
	} else if existingKey, exists := existing["apiKey"]; exists && existingKey != nil {
		next["apiKey"] = existingKey
	} else {
		delete(next, "apiKey")
	}
	return next
}

func atomicWriteFile(file, contents string, mode os.FileMode) error {
	if mode == 0 {
		mode = 0o600
	}
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	tmp := filepath.Join(filepath.Dir(file), ".models-"+hex.EncodeToString(b)+".tmp")
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode&0o777)
	if err != nil {
		return err
	}
	defer func() {
		_ = os.Remove(tmp)
	}()
	if _, err := f.WriteString(contents); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, file)
}

func (s *Service) readSettingsIfPresent() (map[string]any, error) {
	file := s.settingsPath()
	info, err := os.Lstat(file)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() || info.Size() > 1024*1024 {
		return nil, httpx.Forbidden("拒绝读取非普通或过大的 settings.json：" + file)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	var parsed any
	if err := json.Unmarshal(data, &parsed); err != nil {
		return nil, httpx.Conflict("settings.json 无法解析，拒绝修改 provider：" + file)
	}
	m, ok := parsed.(map[string]any)
	if !ok {
		return nil, httpx.Conflict("settings.json 无法解析，拒绝修改 provider：" + file)
	}
	return m, nil
}

func (s *Service) validateDefaultReference(providers map[string]map[string]any, oldID, newID string) error {
	settings, err := s.readSettingsIfPresent()
	if err != nil || settings == nil {
		return err
	}
	defProv, ok := settings["defaultProvider"].(string)
	if !ok || oldID == "" || defProv != oldID {
		return nil
	}
	newProv, exists := providers[newID]
	if newID == "" || !exists {
		return httpx.Conflict("该 provider 是默认项，请先更换默认 provider")
	}
	defModel, ok := settings["defaultModel"].(string)
	if !ok || defModel == "" {
		return nil
	}
	if models, ok := newProv["models"].([]any); ok {
		found := false
		for _, m := range models {
			if mm, ok := m.(map[string]any); ok {
				if id, _ := mm["id"].(string); id == defModel {
					found = true
					break
				}
			}
		}
		if !found {
			return httpx.Conflict("新 provider 不包含默认模型，请先更换默认模型")
		}
	}
	return nil
}

func (s *Service) writeModelsDocument(loaded *loadedModelsDoc, providers map[string]map[string]any, oldID, newID string) error {
	if err := s.validateDefaultReference(providers, oldID, newID); err != nil {
		return err
	}
	latest, err := s.readModelsDocument()
	if err != nil {
		return err
	}
	if latest.signature != loaded.signature {
		return httpx.Conflict("models.json 已被其他程序修改，请刷新后重试")
	}
	nextDoc := make(map[string]any, len(loaded.doc))
	for k, v := range loaded.doc {
		nextDoc[k] = v
	}
	nextDoc["providers"] = providers
	encoded, err := json.MarshalIndent(nextDoc, "", "  ")
	if err != nil {
		return httpx.Internal("Pi 配置写入失败，请重新读取核实")
	}
	if err := atomicWriteFile(s.modelsPath(), string(encoded)+"\n", loaded.mode); err != nil {
		return httpx.Internal("Pi 配置写入失败，请重新读取核实")
	}
	return nil
}

func (s *Service) ListModels() (ModelsResponse, error) {
	loaded, err := s.readModelsDocument()
	if err != nil {
		return ModelsResponse{}, err
	}
	entries := make([]ProviderEntry, 0, len(loaded.providers))
	for id, prov := range loaded.providers {
		withoutKey := make(map[string]any, len(prov))
		for k, v := range prov {
			if k == "apiKey" {
				continue
			}
			withoutKey[k] = v
		}
		safeProv, _ := redactHeaders(withoutKey).(map[string]any)
		if err := validateProviderPayload(safeProv, false); err != nil {
			return ModelsResponse{}, httpx.BadRequest("Pi provider 配置无效，拒绝读改写")
		}
		apiKeyStr, _ := prov["apiKey"].(string)
		modelCount := 0
		if models, ok := prov["models"].([]any); ok {
			modelCount = len(models)
		}
		entries = append(entries, ProviderEntry{
			ID:            id,
			Provider:      safeProv,
			HasAPIKey:     apiKeyStr != "",
			APIKeyPreview: apiKeyPreviewOf(prov["apiKey"]),
			ModelCount:    modelCount,
		})
	}
	return ModelsResponse{
		Providers: entries,
		Signature: loaded.signature,
		UpdatedAt: time.Now().UnixMilli(),
	}, nil
}

func (s *Service) AddProvider(mut ProviderMutation) (ProviderWriteResult, error) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()

	if len(mut.Signature) != 64 {
		return ProviderWriteResult{}, httpx.BadRequest("provider 配置未通过校验")
	}
	if err := validateProviderID(mut.ProviderID); err != nil {
		return ProviderWriteResult{}, err
	}
	if err := validateProviderPayload(mut.Provider, true); err != nil {
		return ProviderWriteResult{}, err
	}
	loaded, err := s.readModelsDocument()
	if err != nil {
		return ProviderWriteResult{}, err
	}
	if loaded.signature != mut.Signature {
		return ProviderWriteResult{}, httpx.Conflict("models.json 已被其他程序修改，请刷新后重试")
	}
	if _, exists := loaded.providers[mut.ProviderID]; exists {
		return ProviderWriteResult{}, httpx.Conflict("provider 已存在")
	}
	providers := make(map[string]map[string]any, len(loaded.providers)+1)
	for k, v := range loaded.providers {
		providers[k] = v
	}
	next := mergeProvider(nil, mut.Provider, false)
	providers[mut.ProviderID] = next
	if err := s.writeModelsDocument(loaded, providers, "", ""); err != nil {
		return ProviderWriteResult{}, err
	}
	apiKey, _ := next["apiKey"].(string)
	return ProviderWriteResult{
		ProviderID: mut.ProviderID,
		HasAPIKey:  apiKey != "",
	}, nil
}

func (s *Service) UpdateProvider(providerID string, mut ProviderMutation) (ProviderWriteResult, error) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()

	if err := validateProviderID(providerID); err != nil {
		return ProviderWriteResult{}, err
	}
	if len(mut.Signature) != 64 {
		return ProviderWriteResult{}, httpx.BadRequest("provider 配置未通过校验")
	}
	if err := validateProviderID(mut.ProviderID); err != nil {
		return ProviderWriteResult{}, err
	}
	if err := validateProviderPayload(mut.Provider, true); err != nil {
		return ProviderWriteResult{}, err
	}
	loaded, err := s.readModelsDocument()
	if err != nil {
		return ProviderWriteResult{}, err
	}
	if loaded.signature != mut.Signature {
		return ProviderWriteResult{}, httpx.Conflict("models.json 已被其他程序修改，请刷新后重试")
	}
	existing, exists := loaded.providers[providerID]
	if !exists {
		return ProviderWriteResult{}, httpx.NotFound("provider 不存在")
	}
	if mut.ProviderID != providerID {
		if _, dup := loaded.providers[mut.ProviderID]; dup {
			return ProviderWriteResult{}, httpx.Conflict("目标 provider 名已存在")
		}
	}
	providers := make(map[string]map[string]any, len(loaded.providers))
	for k, v := range loaded.providers {
		if k != providerID {
			providers[k] = v
		}
	}
	next := mergeProvider(existing, mut.Provider, mut.ClearAPIKey)
	providers[mut.ProviderID] = next
	if err := s.writeModelsDocument(loaded, providers, providerID, mut.ProviderID); err != nil {
		return ProviderWriteResult{}, err
	}
	apiKey, _ := next["apiKey"].(string)
	return ProviderWriteResult{
		ProviderID: mut.ProviderID,
		HasAPIKey:  apiKey != "",
	}, nil
}

func (s *Service) DeleteProvider(providerID string, body ProviderDeleteBody) error {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()

	if len(body.Signature) != 64 {
		return httpx.BadRequest("删除 provider 入参无效")
	}
	if err := validateProviderID(providerID); err != nil {
		return err
	}
	loaded, err := s.readModelsDocument()
	if err != nil {
		return err
	}
	if loaded.signature != body.Signature {
		return httpx.Conflict("models.json 已被其他程序修改，请刷新后重试")
	}
	if _, exists := loaded.providers[providerID]; !exists {
		return httpx.NotFound("provider 不存在")
	}
	providers := make(map[string]map[string]any, len(loaded.providers)-1)
	for k, v := range loaded.providers {
		if k != providerID {
			providers[k] = v
		}
	}
	return s.writeModelsDocument(loaded, providers, providerID, "")
}

func (s *Service) ReadProviderAPIKey(providerID string) (ProviderAPIKeyResponse, error) {
	if err := validateProviderID(providerID); err != nil {
		return ProviderAPIKeyResponse{}, err
	}
	loaded, err := s.readModelsDocument()
	if err != nil {
		return ProviderAPIKeyResponse{}, err
	}
	prov, exists := loaded.providers[providerID]
	if !exists {
		return ProviderAPIKeyResponse{}, httpx.NotFound("provider 不存在")
	}
	if key, ok := prov["apiKey"].(string); ok {
		return ProviderAPIKeyResponse{APIKey: &key}, nil
	}
	return ProviderAPIKeyResponse{APIKey: nil}, nil
}

func (s *Service) loadSettingsDocument() (*loadedSettingsDoc, error) {
	file := s.settingsPath()
	info, err := os.Lstat(file)
	if err != nil {
		if os.IsNotExist(err) {
			return &loadedSettingsDoc{
				raw:       "",
				signature: sha256Hex(""),
				mode:      0o600,
				settings:  map[string]any{},
				exists:    false,
			}, nil
		}
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() || info.Size() > 1024*1024 {
		return nil, httpx.Forbidden("拒绝访问非普通或过大的 settings.json：" + file)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	raw := string(data)
	var parsed any
	if err := json.Unmarshal(data, &parsed); err != nil {
		return nil, httpx.BadRequest("settings.json 不是合法 JSON，未修改文件：" + file)
	}
	m, ok := parsed.(map[string]any)
	if !ok {
		return nil, httpx.BadRequest("settings.json 必须是 JSON 对象：" + file)
	}
	return &loadedSettingsDoc{
		raw:       raw,
		signature: sha256Hex(raw),
		mode:      info.Mode().Perm(),
		settings:  m,
		exists:    true,
	}, nil
}

func publicSettingsResponse(settings map[string]any, signature string) SettingsResponse {
	redacted, _ := redactHeaders(settings).(map[string]any)
	if redacted == nil {
		redacted = map[string]any{}
	}
	return SettingsResponse{
		Settings:  redacted,
		Signature: signature,
		UpdatedAt: time.Now().UnixMilli(),
		Defaults:  defaultSettingsValues,
	}
}

func (s *Service) GetSettings() (SettingsResponse, error) {
	loaded, err := s.loadSettingsDocument()
	if err != nil {
		return SettingsResponse{}, err
	}
	return publicSettingsResponse(loaded.settings, loaded.signature), nil
}

func (s *Service) SaveSettings(mut SettingsMutation) (SettingsResponse, error) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()

	if len(mut.Signature) != 64 || len(mut.ModelsSignature) != 64 || mut.Settings == nil {
		return SettingsResponse{}, httpx.BadRequest("Pi 设置未通过校验")
	}
	if tl, ok := mut.Settings["defaultThinkingLevel"].(string); ok && tl != "" && !validThinkingLevels[tl] {
		return SettingsResponse{}, httpx.BadRequest("Pi 设置未通过校验")
	}
	for _, f := range mut.ClearFields {
		if !allowedClearFields[f] {
			return SettingsResponse{}, httpx.BadRequest("Pi 设置未通过校验")
		}
	}
	for _, f := range mut.ClearSubfields {
		if !allowedClearSubfields[f] {
			return SettingsResponse{}, httpx.BadRequest("Pi 设置未通过校验")
		}
	}

	loaded, err := s.loadSettingsDocument()
	if err != nil {
		return SettingsResponse{}, err
	}
	if loaded.signature != mut.Signature {
		return SettingsResponse{}, httpx.Conflict("settings.json 已被其他程序修改，请刷新后重试")
	}
	modelsFile, err := s.readModelsDocument()
	if err != nil {
		return SettingsResponse{}, err
	}
	if modelsFile.signature != mut.ModelsSignature {
		return SettingsResponse{}, httpx.Conflict("Pi 模型配置已变化，请重新读取设置后重试")
	}

	defProv, hasProv := mut.Settings["defaultProvider"].(string)
	defModel, hasModel := mut.Settings["defaultModel"].(string)
	if hasProv && hasModel {
		if prov, exists := modelsFile.providers[defProv]; exists {
			if models, ok := prov["models"].([]any); ok {
				found := false
				for _, m := range models {
					if mm, ok := m.(map[string]any); ok {
						if id, _ := mm["id"].(string); id == defModel {
							found = true
							break
						}
					}
				}
				if !found {
					return SettingsResponse{}, httpx.BadRequest("默认模型不属于所选 Provider")
				}
			}
		}
	}

	merged, _ := mergeSecrets(loaded.settings, mut.Settings).(map[string]any)
	if merged == nil {
		merged = map[string]any{}
	}
	for _, field := range mut.ClearFields {
		delete(merged, field)
	}
	for _, field := range mut.ClearSubfields {
		parts := strings.SplitN(field, ".", 2)
		if len(parts) == 1 {
			delete(merged, parts[0])
			continue
		}
		if group, ok := merged[parts[0]].(map[string]any); ok {
			delete(group, parts[1])
			if len(group) == 0 {
				delete(merged, parts[0])
			}
		}
	}

	current, err := s.loadSettingsDocument()
	if err != nil {
		return SettingsResponse{}, err
	}
	if current.signature != loaded.signature {
		return SettingsResponse{}, httpx.Conflict("settings.json 已被其他程序修改，请刷新后重试")
	}
	file := s.settingsPath()
	if !loaded.exists {
		if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
			return SettingsResponse{}, httpx.Internal("Pi 设置写入失败，请重新读取核实")
		}
	}
	encoded, err := json.MarshalIndent(merged, "", "  ")
	if err != nil {
		return SettingsResponse{}, httpx.Internal("Pi 设置写入失败，请重新读取核实")
	}
	raw := string(encoded) + "\n"
	if err := atomicWriteFile(file, raw, loaded.mode); err != nil {
		return SettingsResponse{}, httpx.Internal("Pi 设置写入失败，请重新读取核实")
	}
	return publicSettingsResponse(merged, sha256Hex(raw)), nil
}

// rejectCredentialCommands ensures models.json has no "!" shell-command credentials.
func rejectCredentialCommands(value any, modelsFile string) error {
	switch v := value.(type) {
	case string:
		if strings.HasPrefix(strings.TrimLeft(v, " \t\r\n"), "!") {
			return httpx.Forbidden(fmt.Sprintf("测试台不执行配置中的凭据命令：%s", modelsFile))
		}
	case []any:
		for _, item := range v {
			if err := rejectCredentialCommands(item, modelsFile); err != nil {
				return err
			}
		}
	case map[string]any:
		for _, item := range v {
			if err := rejectCredentialCommands(item, modelsFile); err != nil {
				return err
			}
		}
	}
	return nil
}
