package pi

const (
	TaskKindBenchmark = "pi_benchmark"
	TaskKindLab       = "pi_lab"

	TaskRequestIDHeader = "x-task-request-id"

	MaxConfigBytes            = 8 * 1024 * 1024
	BenchmarkHistoryLimit     = 100
	BenchmarkOutputLimitBytes = 64 * 1024
	MaxBenchmarkTimeoutMs     = 60_000
	BenchmarkStaleGraceMs     = 5_000

	LabMaxBytes    = 64 * 1024
	LabRetentionMs = 24 * 60 * 60 * 1000
)

var validThinkingLevels = map[string]bool{
	"off":     true,
	"minimal": true,
	"low":     true,
	"medium":  true,
	"high":    true,
	"xhigh":   true,
	"max":     true,
}

type ProviderEntry struct {
	ID            string         `json:"id"`
	Provider      map[string]any `json:"provider"`
	HasAPIKey     bool           `json:"hasApiKey"`
	APIKeyPreview string         `json:"apiKeyPreview,omitempty"`
	ModelCount    int            `json:"modelCount"`
}

type ModelsResponse struct {
	Providers []ProviderEntry `json:"providers"`
	Signature string          `json:"signature"`
	UpdatedAt int64           `json:"updatedAt"`
}

type ProviderMutation struct {
	ProviderID  string         `json:"providerId"`
	Signature   string         `json:"signature"`
	ClearAPIKey bool           `json:"clearApiKey,omitempty"`
	Provider    map[string]any `json:"provider"`
}

type ProviderDeleteBody struct {
	Signature string `json:"signature"`
}

type ProviderWriteResult struct {
	ProviderID string `json:"providerId"`
	HasAPIKey  bool   `json:"hasApiKey"`
}

type ProviderAPIKeyResponse struct {
	APIKey *string `json:"apiKey"`
}

type SettingsRetryDefaults struct {
	Enabled     bool `json:"enabled"`
	MaxRetries  int  `json:"maxRetries"`
	BaseDelayMs int  `json:"baseDelayMs"`
}

type SettingsCompactionDefaults struct {
	Enabled          bool `json:"enabled"`
	ReserveTokens    int  `json:"reserveTokens"`
	KeepRecentTokens int  `json:"keepRecentTokens"`
}

type SettingsDefaults struct {
	DefaultThinkingLevel string                     `json:"defaultThinkingLevel"`
	Theme                string                     `json:"theme"`
	Retry                SettingsRetryDefaults      `json:"retry"`
	Compaction           SettingsCompactionDefaults `json:"compaction"`
}

type SettingsResponse struct {
	Settings  map[string]any   `json:"settings"`
	Signature string           `json:"signature"`
	UpdatedAt int64            `json:"updatedAt"`
	Defaults  SettingsDefaults `json:"defaults"`
}

type SettingsMutation struct {
	Signature       string         `json:"signature"`
	ModelsSignature string         `json:"modelsSignature"`
	Settings        map[string]any `json:"settings"`
	ClearFields     []string       `json:"clearFields"`
	ClearSubfields  []string       `json:"clearSubfields"`
}

type BenchmarkRequest struct {
	ProviderID    string `json:"providerId"`
	ModelID       string `json:"modelId"`
	ThinkingLevel string `json:"thinkingLevel"`
	TimeoutMs     int    `json:"timeoutMs"`
	Prompt        string `json:"prompt"`
}

type BenchmarkTaskPayload struct {
	ProviderID    string `json:"providerId"`
	ModelID       string `json:"modelId"`
	ThinkingLevel string `json:"thinkingLevel"`
	TimeoutMs     int    `json:"timeoutMs"`
	Prompt        string `json:"prompt"`
	RequestID     string `json:"requestId"`
	MaxTokens     int    `json:"maxTokens"`
}

type BenchmarkMetrics struct {
	FirstEventMs          *float64 `json:"firstEventMs"`
	FirstTextMs           *float64 `json:"firstTextMs"`
	DurationMs            *float64 `json:"durationMs"`
	InputTokens           *int     `json:"inputTokens"`
	OutputTokens          *int     `json:"outputTokens"`
	TextOutputTokens      *int     `json:"textOutputTokens"`
	CacheReadTokens       *int     `json:"cacheReadTokens"`
	CacheWriteTokens      *int     `json:"cacheWriteTokens"`
	TotalTokens           *int     `json:"totalTokens"`
	OutputTokensPerSecond *float64 `json:"outputTokensPerSecond"`
	ThinkingTokens        *int     `json:"thinkingTokens"`
}

type BenchmarkResult struct {
	Message             string           `json:"message"`
	ID                  string           `json:"id"`
	RequestID           string           `json:"requestId"`
	ProviderID          string           `json:"providerId"`
	ModelID             string           `json:"modelId"`
	ThinkingLevel       string           `json:"thinkingLevel"`
	ConfiguredMaxTokens int              `json:"configuredMaxTokens"`
	Status              string           `json:"status"`
	Metrics             BenchmarkMetrics `json:"metrics"`
	StopReason          *string          `json:"stopReason"`
	ErrorMessage        *string          `json:"errorMessage"`
	Error               *string          `json:"error"`
	StartedAt           int64            `json:"startedAt"`
	FinishedAt          *int64           `json:"finishedAt"`
	Source              string           `json:"source"`
}

type BenchmarkListResponse struct {
	Benchmarks []BenchmarkResult `json:"benchmarks"`
}

type BenchmarkDeleteBody struct {
	IDs []string `json:"ids"`
}

type LabRequest struct {
	ProviderID         string   `json:"providerId"`
	ModelID            string   `json:"modelId"`
	Mode               string   `json:"mode"`
	SessionID          *string  `json:"sessionId,omitempty"`
	Prompt             string   `json:"prompt"`
	SystemPrompt       *string  `json:"systemPrompt,omitempty"`
	Thinking           string   `json:"thinking,omitempty"`
	MaxTokens          int      `json:"maxTokens,omitempty"`
	TokenCandidates    []int    `json:"tokenCandidates,omitempty"`
	ThinkingCandidates []string `json:"thinkingCandidates,omitempty"`
}

type LabPayload struct {
	ProviderID         string   `json:"providerId"`
	ModelID            string   `json:"modelId"`
	Mode               string   `json:"mode"`
	SessionID          *string  `json:"sessionId,omitempty"`
	Prompt             string   `json:"prompt"`
	SystemPrompt       string   `json:"systemPrompt"`
	Thinking           string   `json:"thinking"`
	MaxTokens          int      `json:"maxTokens"`
	TokenCandidates    []int    `json:"tokenCandidates"`
	ThinkingCandidates []string `json:"thinkingCandidates"`
	RequestID          string   `json:"requestId"`
}

type LabSample struct {
	RequestedThinking  string  `json:"requestedThinking"`
	RequestedMaxTokens int     `json:"requestedMaxTokens"`
	SentParameters     *string `json:"sentParameters"`
	Status             string  `json:"status"`
	StopReason         *string `json:"stopReason"`
	OutputTokens       *int    `json:"outputTokens"`
}

type LabResult struct {
	ID         string      `json:"id"`
	SessionID  *string     `json:"sessionId"`
	ProviderID string      `json:"providerId"`
	ModelID    string      `json:"modelId"`
	Mode       string      `json:"mode"`
	Status     string      `json:"status"`
	Message    string      `json:"message"`
	Text       string      `json:"text"`
	Thinking   string      `json:"thinking"`
	Input      string      `json:"input"`
	Payload    *string     `json:"payload"`
	Samples    []LabSample `json:"samples"`
	UpdatedAt  int64       `json:"updatedAt"`
}

type LabListResponse struct {
	Runs []LabResult `json:"runs"`
}

type LabClearBody struct {
	SessionID string `json:"sessionId"`
}
