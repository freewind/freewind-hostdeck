package database

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

const (
	TextMaxLength       = 64 * 1024
	BlobMaxBytes        = 64 * 1024
	PageSizeMax         = 100
	FilterMax           = 8
	SortMax             = 4
	DeleteMax           = 100
	ColumnMax           = 512
	IdentifierMaxLength = 128

	QueryPageMax          = 100_000
	QueryResponseMaxBytes = 2 * 1024 * 1024
	QueryCountRowLimit    = 10_000
	QueryCountBudgetMs    = 1000

	BackupPageSizeMax        = 100
	BackupDeleteMax          = 100
	BackupUploadMaxBytes     = 8 * 1024 * 1024 * 1024
	BackupSignatureMaxLength = 128
)

var (
	intDecimalPattern  = regexp.MustCompile(`^-?\d{1,19}$`)
	realDecimalPattern = regexp.MustCompile(`^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$`)
	base64Pattern      = regexp.MustCompile(`^[A-Za-z0-9+/]*={0,2}$`)
	backupIDPattern    = regexp.MustCompile(`^[A-Za-z0-9_-]{6,32}$`)
	blobBase64MaxLen   = ((BlobMaxBytes + 2) / 3) * 4
)

// QueryError represents a database query error with an HTTP status code.
type QueryError struct {
	HTTPStatus int
	Message    string
}

func (e *QueryError) Error() string { return e.Message }

// MutationError represents a database mutation error with HTTP status & executionStatus.
type MutationError struct {
	HTTPStatus      int
	Message         string
	ExecutionStatus string // "not_started" | "failed" | "unknown"
}

func (e *MutationError) Error() string { return e.Message }

func newMutationError(status int, message string, execStatus ...string) *MutationError {
	es := "failed"
	if len(execStatus) > 0 && execStatus[0] != "" {
		es = execStatus[0]
	}
	return &MutationError{
		HTTPStatus:      status,
		Message:         message,
		ExecutionStatus: es,
	}
}

// SqliteValue matches SqliteValueSchema discriminated union:
// { type: "null" }
// { type: "text", value: string }
// { type: "integer", value: string }
// { type: "real", value: number }
// { type: "blob", base64: string }
type SqliteValue struct {
	Type   string
	Text   string
	IntStr string
	Real   float64
	Base64 string
}

func NullValue() SqliteValue             { return SqliteValue{Type: "null"} }
func TextValue(v string) SqliteValue     { return SqliteValue{Type: "text", Text: v} }
func IntegerValue(v string) SqliteValue  { return SqliteValue{Type: "integer", IntStr: v} }
func RealValue(v float64) SqliteValue    { return SqliteValue{Type: "real", Real: v} }
func BlobValue(b64 string) SqliteValue   { return SqliteValue{Type: "blob", Base64: b64} }

func (v SqliteValue) MarshalJSON() ([]byte, error) {
	switch v.Type {
	case "null":
		return []byte(`{"type":"null"}`), nil
	case "text":
		return json.Marshal(struct {
			Type  string `json:"type"`
			Value string `json:"value"`
		}{Type: "text", Value: v.Text})
	case "integer":
		return json.Marshal(struct {
			Type  string `json:"type"`
			Value string `json:"value"`
		}{Type: "integer", Value: v.IntStr})
	case "real":
		return json.Marshal(struct {
			Type  string  `json:"type"`
			Value float64 `json:"value"`
		}{Type: "real", Value: v.Real})
	case "blob":
		return json.Marshal(struct {
			Type   string `json:"type"`
			Base64 string `json:"base64"`
		}{Type: "blob", Base64: v.Base64})
	default:
		return nil, fmt.Errorf("未知的 SqliteValue 类型：%s", v.Type)
	}
}

func (v *SqliteValue) UnmarshalJSON(data []byte) error {
	var raw struct {
		Type   string          `json:"type"`
		Value  json.RawMessage `json:"value"`
		Base64 *string         `json:"base64"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	switch raw.Type {
	case "null":
		*v = NullValue()
		return nil
	case "text":
		var s string
		if len(raw.Value) == 0 || json.Unmarshal(raw.Value, &s) != nil {
			return fmt.Errorf("text 值必须是字符串")
		}
		if len(s) > TextMaxLength {
			return fmt.Errorf("文本超过 %dKiB", TextMaxLength/1024)
		}
		*v = TextValue(s)
		return nil
	case "integer":
		var s string
		if len(raw.Value) == 0 || json.Unmarshal(raw.Value, &s) != nil {
			return fmt.Errorf("整数必须是十进制字符串")
		}
		if !intDecimalPattern.MatchString(s) {
			return fmt.Errorf("整数必须是十进制字符串")
		}
		if _, err := strconv.ParseInt(s, 10, 64); err != nil {
			return fmt.Errorf("整数超出 SQLite 的 int64 范围")
		}
		*v = IntegerValue(s)
		return nil
	case "real":
		if len(raw.Value) == 0 {
			return fmt.Errorf("实数缺少 value")
		}
		var f float64
		if err := json.Unmarshal(raw.Value, &f); err == nil {
			if math.IsNaN(f) || math.IsInf(f, 0) {
				return fmt.Errorf("实数超出可表示范围")
			}
			*v = RealValue(f)
			return nil
		}
		var s string
		if err := json.Unmarshal(raw.Value, &s); err == nil {
			if !realDecimalPattern.MatchString(s) {
				return fmt.Errorf("实数格式不正确")
			}
			parsed, perr := strconv.ParseFloat(s, 64)
			if perr != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
				return fmt.Errorf("实数超出可表示范围")
			}
			*v = RealValue(parsed)
			return nil
		}
		return fmt.Errorf("实数格式不正确")
	case "blob":
		if raw.Base64 == nil {
			return fmt.Errorf("BLOB 缺少 base64")
		}
		if len(*raw.Base64) > blobBase64MaxLen || !base64Pattern.MatchString(*raw.Base64) {
			return fmt.Errorf("BLOB 必须是标准 base64")
		}
		decoded, err := base64.StdEncoding.DecodeString(*raw.Base64)
		if err != nil || len(decoded) > BlobMaxBytes {
			return fmt.Errorf("BLOB 必须是标准 base64 且不超过 %d 字节", BlobMaxBytes)
		}
		*v = BlobValue(*raw.Base64)
		return nil
	default:
		return fmt.Errorf("不支持的值类型：%s", raw.Type)
	}
}

type Capability struct {
	Operation string `json:"operation"`
	Allowed   bool   `json:"allowed"`
	Reason    string `json:"reason,omitempty"`
	Message   string `json:"message,omitempty"`
}

type ColumnWrite struct {
	Allowed bool   `json:"allowed"`
	Reason  string `json:"reason,omitempty"`
	Message string `json:"message,omitempty"`
}

type Column struct {
	Name               string       `json:"name"`
	DeclaredType       string       `json:"declaredType"`
	Affinity           string       `json:"affinity"`
	NotNull            bool         `json:"notNull"`
	DefaultValue       *SqliteValue `json:"defaultValue,omitempty"`
	PrimaryKeyPosition int          `json:"primaryKeyPosition"`
	Generated          bool         `json:"generated"`
	Hidden             bool         `json:"hidden"`
	Write              ColumnWrite  `json:"write"`
}

type UniqueConstraint struct {
	Name    string   `json:"name"`
	Columns []string `json:"columns"`
}

type ForeignKey struct {
	ID                int      `json:"id"`
	Columns           []string `json:"columns"`
	ReferencedTable   string   `json:"referencedTable"`
	ReferencedColumns []string `json:"referencedColumns"`
	OnDelete          string   `json:"onDelete"`
	OnUpdate          string   `json:"onUpdate"`
}

type IncomingForeignKey struct {
	Table             string   `json:"table"`
	Columns           []string `json:"columns"`
	ReferencedColumns []string `json:"referencedColumns"`
	OnDelete          string   `json:"onDelete"`
	OnUpdate          string   `json:"onUpdate"`
}

type Constraints struct {
	PrimaryKey  []string           `json:"primaryKey"`
	Unique      []UniqueConstraint `json:"unique"`
	ForeignKeys []ForeignKey       `json:"foreignKeys"`
	Checks      []string           `json:"checks"`
}

type TableSummary struct {
	Name         string       `json:"name"`
	Kind         string       `json:"kind"`
	RowCount     *int         `json:"rowCount"`
	Capabilities []Capability `json:"capabilities"`
}

type Table struct {
	Name         string               `json:"name"`
	Kind         string               `json:"kind"`
	RowCount     *int                 `json:"rowCount"`
	Capabilities []Capability         `json:"capabilities"`
	Columns      []Column             `json:"columns"`
	Constraints  Constraints          `json:"constraints"`
	Signature    string               `json:"signature"`
	WithoutRowID bool                 `json:"withoutRowId"`
	Triggers     []string             `json:"triggers"`
	ReferencedBy []IncomingForeignKey `json:"referencedBy"`
}

type TablesResponse struct {
	Tables []TableSummary `json:"tables"`
}

type RecordKeyPart struct {
	Column string      `json:"column"`
	Value  SqliteValue `json:"value"`
}

type Record struct {
	Key       []RecordKeyPart        `json:"key"`
	Values    map[string]SqliteValue `json:"values"`
	Signature string                 `json:"signature"`
}

type RecordResponse struct {
	Table  string `json:"table"`
	Record Record `json:"record"`
}

type RecordsResponse struct {
	Table     string   `json:"table"`
	Records   []Record `json:"records"`
	Page      int      `json:"page"`
	PageSize  int      `json:"pageSize"`
	Total     *int     `json:"total"`
	Signature string   `json:"signature"`
}

type Filter struct {
	Column   string       `json:"column"`
	Operator string       `json:"operator"`
	Value    *SqliteValue `json:"value,omitempty"`
}

type Sort struct {
	Column    string `json:"column"`
	Direction string `json:"direction"`
}

type DeleteItem struct {
	Key               []RecordKeyPart `json:"key"`
	ExpectedSignature string          `json:"expectedSignature"`
}

type DeleteFailure struct {
	Key     []RecordKeyPart `json:"key"`
	Message string          `json:"message"`
}

type DeleteResult struct {
	Deleted   [][]RecordKeyPart `json:"deleted"`
	Conflicts [][]RecordKeyPart `json:"conflicts"`
	Failed    []DeleteFailure   `json:"failed"`
}

// Backup & Restore contract types

type BackupIntegrity struct {
	OK     bool   `json:"ok"`
	Reason string `json:"reason,omitempty"`
}

type Backup struct {
	ID                   string          `json:"id"`
	FileName             string          `json:"fileName"`
	CreatedAt            int64           `json:"createdAt"`
	SizeBytes            int64           `json:"sizeBytes"`
	Source               string          `json:"source"`
	Integrity            BackupIntegrity `json:"integrity"`
	ContentSignature     string          `json:"contentSignature"`
	TableCount           *int            `json:"tableCount"`
	RowCount             *int            `json:"rowCount"`
	OriginalFileName     *string         `json:"originalFileName"`
	RestoreBlockedReason *string         `json:"restoreBlockedReason"`
}

type BackupsResponse struct {
	Backups    []Backup `json:"backups"`
	Page       int      `json:"page"`
	PageSize   int      `json:"pageSize"`
	Total      int      `json:"total"`
	Directory  string   `json:"directory"`
	TotalBytes int64    `json:"totalBytes"`
}

type BackupCreated struct {
	Backup  Backup `json:"backup"`
	Message string `json:"message"`
}

type BackupDeleteItem struct {
	ID                string `json:"id"`
	ExpectedSignature string `json:"expectedSignature"`
}

type BackupDeleteFailure struct {
	ID      string `json:"id"`
	Message string `json:"message"`
}

type BackupDeleteResult struct {
	Deleted []string              `json:"deleted"`
	Failed  []BackupDeleteFailure `json:"failed"`
}

type RestorePlan struct {
	ID             string  `json:"id"`
	BackupID       string  `json:"backupId"`
	BackupFileName string  `json:"backupFileName"`
	Status         string  `json:"status"`
	CreatedAt      int64   `json:"createdAt"`
	UpdatedAt      int64   `json:"updatedAt"`
	Message        string  `json:"message"`
	UnknownReason  *string `json:"unknownReason"`
}

type RestoreState struct {
	Plan     *RestorePlan `json:"plan"`
	Verified bool         `json:"verified"`
}

func validateIdentifier(name string) error {
	if len(name) == 0 || len([]rune(name)) > IdentifierMaxLength {
		return &QueryError{HTTPStatus: 400, Message: "标识符长度非法"}
	}
	for _, r := range name {
		if r <= 0x1f || (r >= 0x7f && r <= 0x9f) {
			return &QueryError{HTTPStatus: 400, Message: "标识符不能包含控制字符"}
		}
	}
	return nil
}

func normalizeScope(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" || s == "settings" {
		return "settings", nil
	}
	if s == "cache" {
		return "cache", nil
	}
	return "", &QueryError{HTTPStatus: 400, Message: "不支持的数据库范围：" + s}
}
