package aiassistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const settingsSchema = `
CREATE TABLE IF NOT EXISTS ai_assistant_settings (
	id INTEGER PRIMARY KEY CHECK(id=1),
	settings TEXT NOT NULL,
	signature TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_topic_settings (
	id INTEGER PRIMARY KEY CHECK(id=1),
	settings TEXT NOT NULL,
	signature TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
`

func initSettingsTables(conn *sql.DB) error {
	_, err := conn.Exec(settingsSchema)
	return err
}

// --- AI Assistant Settings ---

func (s *Service) GetSettings() (AssistantSettingsResponse, error) {
	row := s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_assistant_settings WHERE id=1`)
	var raw, sig string
	var updatedAt int64
	err := row.Scan(&raw, &sig, &updatedAt)
	if err == sql.ErrNoRows {
		raw = "{}"
		sig = sha256Hex(raw)
		updatedAt = time.Now().UnixMilli()
		_, _ = s.db.Exec(
			`INSERT INTO ai_assistant_settings(id, settings, signature, updated_at) VALUES(1, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
			raw, sig, updatedAt,
		)
		_ = s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_assistant_settings WHERE id=1`).Scan(&raw, &sig, &updatedAt)
	} else if err != nil {
		return AssistantSettingsResponse{}, err
	}
	return parseAssistantSettingsResponse(raw, sig, updatedAt)
}

func parseAssistantSettingsResponse(raw, sig string, updatedAt int64) (AssistantSettingsResponse, error) {
	var settings AssistantSettings
	if err := json.Unmarshal([]byte(raw), &settings); err != nil {
		return AssistantSettingsResponse{}, httpx.Internal("AI 助手设置解析失败")
	}
	toolsCopy := make([]string, len(DefaultTools))
	copy(toolsCopy, DefaultTools)
	return AssistantSettingsResponse{
		Settings:  settings,
		Signature: sig,
		UpdatedAt: updatedAt,
		Defaults: AssistantSettingsDefaults{
			SystemPrompt: DefaultAssistantSystemPrompt,
			EnabledTools: toolsCopy,
		},
	}, nil
}

func (s *Service) SaveSettings(mut AssistantSettingsMutation) (AssistantSettingsResponse, error) {
	if len(mut.Signature) != 64 {
		return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
	}
	if mut.Settings.ProviderID != nil {
		if strings.TrimSpace(*mut.Settings.ProviderID) == "" {
			return AssistantSettingsResponse{}, httpx.BadRequest("providerId 不能为空白")
		}
		if len(*mut.Settings.ProviderID) > 256 {
			return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
		}
	}
	if mut.Settings.ModelID != nil {
		if strings.TrimSpace(*mut.Settings.ModelID) == "" {
			return AssistantSettingsResponse{}, httpx.BadRequest("modelId 不能为空白")
		}
		if len(*mut.Settings.ModelID) > 256 {
			return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
		}
	}
	if mut.Settings.ThinkingLevel != nil && !ValidThinkingLevels[*mut.Settings.ThinkingLevel] {
		return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
	}
	if mut.Settings.SystemPrompt != nil && len(*mut.Settings.SystemPrompt) > 8000 {
		return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
	}
	if mut.Settings.EnabledTools != nil {
		for _, t := range mut.Settings.EnabledTools {
			if len(t) == 0 || len(t) > 64 {
				return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
			}
		}
	}

	var curRaw, curSig string
	var curUpdated int64
	err := s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_assistant_settings WHERE id=1`).Scan(&curRaw, &curSig, &curUpdated)
	if err == sql.ErrNoRows {
		return AssistantSettingsResponse{}, httpx.NotFound("AI 助手设置记录不存在，请先读取")
	}
	if err != nil {
		return AssistantSettingsResponse{}, err
	}
	if curSig != mut.Signature {
		return AssistantSettingsResponse{}, httpx.Conflict("AI 助手设置已被其他程序修改，请刷新后重试")
	}

	merged := make(map[string]any)
	_ = json.Unmarshal([]byte(curRaw), &merged)
	if mut.Settings.ProviderID != nil {
		merged["providerId"] = *mut.Settings.ProviderID
	}
	if mut.Settings.ModelID != nil {
		merged["modelId"] = *mut.Settings.ModelID
	}
	if mut.Settings.ThinkingLevel != nil {
		merged["thinkingLevel"] = *mut.Settings.ThinkingLevel
	}
	if mut.Settings.SystemPrompt != nil {
		merged["systemPrompt"] = *mut.Settings.SystemPrompt
	}
	if mut.Settings.EnabledTools != nil {
		merged["enabledTools"] = mut.Settings.EnabledTools
	}
	for _, field := range mut.ClearFields {
		switch field {
		case "providerId", "modelId", "thinkingLevel", "systemPrompt", "enabledTools":
			delete(merged, field)
		default:
			return AssistantSettingsResponse{}, httpx.BadRequest("AI 助手设置未通过校验")
		}
	}

	raw, err := serializeSortedMap(merged)
	if err != nil {
		return AssistantSettingsResponse{}, err
	}
	sig := sha256Hex(raw)
	updatedAt := time.Now().UnixMilli()

	err = db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		_, execErr := tx.Exec(
			`UPDATE ai_assistant_settings SET settings=?, signature=?, updated_at=? WHERE id=1 AND signature=?`,
			raw, sig, updatedAt, curSig,
		)
		return execErr
	})
	if err != nil {
		return AssistantSettingsResponse{}, err
	}
	var savedRaw, savedSig string
	var savedUpdated int64
	if err := s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_assistant_settings WHERE id=1`).Scan(&savedRaw, &savedSig, &savedUpdated); err != nil {
		return AssistantSettingsResponse{}, httpx.Internal("AI 助手设置写入失败")
	}
	return parseAssistantSettingsResponse(savedRaw, savedSig, savedUpdated)
}

// --- AI Topic Settings ---

func (s *Service) GetTopicSettings() (TopicSettingsResponse, error) {
	row := s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_topic_settings WHERE id=1`)
	var raw, sig string
	var updatedAt int64
	err := row.Scan(&raw, &sig, &updatedAt)
	if err == sql.ErrNoRows {
		raw = "{}"
		sig = sha256Hex(raw)
		updatedAt = time.Now().UnixMilli()
		_, _ = s.db.Exec(
			`INSERT INTO ai_topic_settings(id, settings, signature, updated_at) VALUES(1, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
			raw, sig, updatedAt,
		)
		_ = s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_topic_settings WHERE id=1`).Scan(&raw, &sig, &updatedAt)
	} else if err != nil {
		return TopicSettingsResponse{}, err
	}
	return parseTopicSettingsResponse(raw, sig, updatedAt)
}

func parseTopicSettingsResponse(raw, sig string, updatedAt int64) (TopicSettingsResponse, error) {
	var settings TopicSettings
	if err := json.Unmarshal([]byte(raw), &settings); err != nil {
		return TopicSettingsResponse{}, httpx.Internal("话题设置解析失败")
	}
	return TopicSettingsResponse{
		Settings:  settings,
		Signature: sig,
		UpdatedAt: updatedAt,
		Defaults: TopicSettingsDefaults{
			SystemPrompt: DefaultTopicSystemPrompt,
		},
	}, nil
}

func (s *Service) SaveTopicSettings(mut TopicSettingsMutation) (TopicSettingsResponse, error) {
	if len(mut.Signature) != 64 {
		return TopicSettingsResponse{}, httpx.BadRequest("话题设置未通过校验")
	}
	if mut.Settings.ProviderID != nil {
		if strings.TrimSpace(*mut.Settings.ProviderID) == "" {
			return TopicSettingsResponse{}, httpx.BadRequest("providerId 不能为空白")
		}
		if len(*mut.Settings.ProviderID) > 256 {
			return TopicSettingsResponse{}, httpx.BadRequest("话题设置未通过校验")
		}
	}
	if mut.Settings.ModelID != nil {
		if strings.TrimSpace(*mut.Settings.ModelID) == "" {
			return TopicSettingsResponse{}, httpx.BadRequest("modelId 不能为空白")
		}
		if len(*mut.Settings.ModelID) > 256 {
			return TopicSettingsResponse{}, httpx.BadRequest("话题设置未通过校验")
		}
	}
	if mut.Settings.ThinkingLevel != nil && !ValidThinkingLevels[*mut.Settings.ThinkingLevel] {
		return TopicSettingsResponse{}, httpx.BadRequest("话题设置未通过校验")
	}
	if mut.Settings.SystemPrompt != nil && len(*mut.Settings.SystemPrompt) > 8000 {
		return TopicSettingsResponse{}, httpx.BadRequest("话题设置未通过校验")
	}

	var curRaw, curSig string
	var curUpdated int64
	err := s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_topic_settings WHERE id=1`).Scan(&curRaw, &curSig, &curUpdated)
	if err == sql.ErrNoRows {
		return TopicSettingsResponse{}, httpx.NotFound("话题设置记录不存在，请先读取")
	}
	if err != nil {
		return TopicSettingsResponse{}, err
	}
	if curSig != mut.Signature {
		return TopicSettingsResponse{}, httpx.Conflict("话题设置已被其他程序修改，请刷新后重试")
	}

	merged := make(map[string]any)
	_ = json.Unmarshal([]byte(curRaw), &merged)
	if mut.Settings.ProviderID != nil {
		merged["providerId"] = *mut.Settings.ProviderID
	}
	if mut.Settings.ModelID != nil {
		merged["modelId"] = *mut.Settings.ModelID
	}
	if mut.Settings.ThinkingLevel != nil {
		merged["thinkingLevel"] = *mut.Settings.ThinkingLevel
	}
	if mut.Settings.SystemPrompt != nil {
		merged["systemPrompt"] = *mut.Settings.SystemPrompt
	}
	for _, field := range mut.ClearFields {
		switch field {
		case "providerId", "modelId", "thinkingLevel", "systemPrompt":
			delete(merged, field)
		default:
			return TopicSettingsResponse{}, httpx.BadRequest("话题设置未通过校验")
		}
	}

	raw, err := serializeSortedMap(merged)
	if err != nil {
		return TopicSettingsResponse{}, err
	}
	sig := sha256Hex(raw)
	updatedAt := time.Now().UnixMilli()

	err = db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		_, execErr := tx.Exec(
			`UPDATE ai_topic_settings SET settings=?, signature=?, updated_at=? WHERE id=1 AND signature=?`,
			raw, sig, updatedAt, curSig,
		)
		return execErr
	})
	if err != nil {
		return TopicSettingsResponse{}, err
	}
	var savedRaw, savedSig string
	var savedUpdated int64
	if err := s.db.QueryRow(`SELECT settings, signature, updated_at FROM ai_topic_settings WHERE id=1`).Scan(&savedRaw, &savedSig, &savedUpdated); err != nil {
		return TopicSettingsResponse{}, httpx.Internal("话题设置写入失败")
	}
	return parseTopicSettingsResponse(savedRaw, savedSig, savedUpdated)
}
