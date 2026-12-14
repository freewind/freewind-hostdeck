package mcpservers

import "time"

const (
	ConnectTimeout        = 20 * time.Second
	DefaultTimeoutSeconds = 60
	MinTimeoutSeconds     = 1
	MaxTimeoutSeconds     = 3600
	CloseTimeout          = 2 * time.Second

	MaxMessageBytes      = 8 * 1024 * 1024
	MaxStderrBytes       = 16 * 1024
	LogLinesLimit        = 60
	MaxTextBytes         = 128 * 1024
	MaxImageBytes        = 2 * 1024 * 1024
	MaxContentBlocks     = 32
	MaxRecordBytes       = 512 * 1024
	CallsKeep            = 200
	CallsDefaultLimit    = 50
	CallsMaxLimit        = 200
	MaxTools             = 500
	MaxResources         = 500
	MaxResourceTemplates = 200
	MaxPrompts           = 200
	MaxSchemaProperties  = 64
	MaxDescriptionChars  = 2000

	ClientName      = "freewind-hostdeck"
	ClientVersion   = "0.0.1"
	ProtocolVersion = "2025-03-26"
)

type KeyValue struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

type ServerConfig struct {
	ID             string     `json:"id"`
	Name           string     `json:"name"`
	Description    string     `json:"description"`
	Transport      string     `json:"transport"`
	Command        string     `json:"command"`
	Args           []string   `json:"args"`
	Cwd            *string    `json:"cwd"`
	Env            []KeyValue `json:"env"`
	URL            string     `json:"url"`
	Headers        []KeyValue `json:"headers"`
	Enabled        bool       `json:"enabled"`
	Tags           []string   `json:"tags"`
	TimeoutSeconds *int       `json:"timeoutSeconds"`
	CreatedAt      int64      `json:"createdAt"`
	UpdatedAt      int64      `json:"updatedAt"`
}

type ServerInfo struct {
	Name            string `json:"name"`
	Version         string `json:"version"`
	ProtocolVersion string `json:"protocolVersion"`
}

type ServerStatus struct {
	State       string  `json:"state"`
	ConnectedAt *int64  `json:"connectedAt"`
	LastError   *string `json:"lastError"`
}

type JsonSchemaItems struct {
	Type string `json:"type"`
}

type JsonSchemaProperty struct {
	Type        string           `json:"type"`
	Description string           `json:"description,omitempty"`
	Default     any              `json:"default,omitempty"`
	Enum        []string         `json:"enum,omitempty"`
	Items       *JsonSchemaItems `json:"items,omitempty"`
	Minimum     *float64         `json:"minimum,omitempty"`
	Maximum     *float64         `json:"maximum,omitempty"`
}

type JsonSchema struct {
	Type       string                        `json:"type"`
	Properties map[string]JsonSchemaProperty `json:"properties"`
	Required   []string                      `json:"required"`
}

type ToolAnnotations struct {
	ReadOnly    bool `json:"readOnly"`
	Destructive bool `json:"destructive"`
	Idempotent  bool `json:"idempotent"`
}

type Tool struct {
	Name        string          `json:"name"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	InputSchema JsonSchema      `json:"inputSchema"`
	Annotations ToolAnnotations `json:"annotations"`
}

type Resource struct {
	URI         string `json:"uri"`
	Name        string `json:"name"`
	Description string `json:"description"`
	MimeType    string `json:"mimeType"`
}

type ResourceTemplate struct {
	URITemplate string   `json:"uriTemplate"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	MimeType    string   `json:"mimeType"`
	Variables   []string `json:"variables"`
}

type PromptArgument struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Required    bool   `json:"required"`
}

type Prompt struct {
	Name        string           `json:"name"`
	Title       string           `json:"title"`
	Description string           `json:"description"`
	Arguments   []PromptArgument `json:"arguments"`
}

type Capabilities struct {
	Tools             []Tool             `json:"tools"`
	Resources         []Resource         `json:"resources"`
	ResourceTemplates []ResourceTemplate `json:"resourceTemplates"`
	Prompts           []Prompt           `json:"prompts"`
	FetchedAt         int64              `json:"fetchedAt"`
}

type Server struct {
	Config       ServerConfig  `json:"config"`
	Status       ServerStatus  `json:"status"`
	ServerInfo   *ServerInfo   `json:"serverInfo"`
	Capabilities *Capabilities `json:"capabilities"`
}

type ContentBlock struct {
	Type           string `json:"type"`
	Text           string `json:"text,omitempty"`
	Value          any    `json:"value,omitempty"`
	MimeType       string `json:"mimeType,omitempty"`
	Bytes          *int   `json:"bytes,omitempty"`
	PreviewDataURL string `json:"previewDataUrl,omitempty"`
	URI            string `json:"uri,omitempty"`
}

type CallRecord struct {
	ID         string         `json:"id"`
	ServerID   string         `json:"serverId"`
	ServerName string         `json:"serverName"`
	Kind       string         `json:"kind"`
	Name       string         `json:"name"`
	Status     string         `json:"status"`
	StartedAt  int64          `json:"startedAt"`
	DurationMs int64          `json:"durationMs"`
	Request    any            `json:"request"`
	Content    []ContentBlock `json:"content"`
	Error      *string        `json:"error"`
}

type ServersResponse struct {
	Servers []Server `json:"servers"`
	ReadAt  int64    `json:"readAt"`
}

type CapabilitiesResponse struct {
	Capabilities *Capabilities `json:"capabilities"`
	Stale        bool          `json:"stale"`
	Connected    bool          `json:"connected"`
}

type CallsResponse struct {
	Calls []CallRecord `json:"calls"`
	Limit int          `json:"limit"`
}

type LogsResponse struct {
	Lines     []string `json:"lines"`
	Truncated bool     `json:"truncated"`
}

type ServerInputRaw struct {
	Name           string     `json:"name"`
	Description    string     `json:"description"`
	Transport      string     `json:"transport"`
	Command        string     `json:"command"`
	Args           []string   `json:"args"`
	Cwd            *string    `json:"cwd"`
	Env            []KeyValue `json:"env"`
	URL            string     `json:"url"`
	Headers        []KeyValue `json:"headers"`
	Enabled        *bool      `json:"enabled"`
	Tags           []string   `json:"tags"`
	TimeoutSeconds *int       `json:"timeoutSeconds"`
}

type ServerInput struct {
	Name           string
	Description    string
	Transport      string
	Command        string
	Args           []string
	Cwd            *string
	Env            []KeyValue
	URL            string
	Headers        []KeyValue
	Enabled        bool
	Tags           []string
	TimeoutSeconds *int
}

type ToolCallInput struct {
	ToolName         string         `json:"toolName"`
	Args             map[string]any `json:"args"`
	AcknowledgedRisk bool           `json:"acknowledgedRisk"`
}

type ResourceReadInput struct {
	URI string `json:"uri"`
}

type PromptGetInput struct {
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
}
