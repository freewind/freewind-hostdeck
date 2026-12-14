package systemservices

import (
	"path/filepath"
	"regexp"
	"strings"
)

const (
	TaskKindServiceAction = "service_action"
	TaskRequestIDHeader   = "x-task-request-id"
)

var (
	reLabel         = regexp.MustCompile(`^[A-Za-z0-9._@-]{1,255}$`)
	reTaskRequestID = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
)

func validateTaskRequestID(id string) string {
	trimmed := strings.TrimSpace(id)
	if !reTaskRequestID.MatchString(trimmed) {
		return ""
	}
	return trimmed
}

func isValidDomain(d string) bool {
	return d == "user" || d == "global" || d == "system"
}

func isValidPlistFileName(fileName string) bool {
	return len(fileName) >= 6 &&
		len(fileName) <= 255 &&
		strings.HasSuffix(fileName, ".plist") &&
		fileName != ".plist" &&
		fileName != "." &&
		fileName != ".." &&
		!strings.Contains(fileName, "/") &&
		!strings.Contains(fileName, "\\") &&
		!strings.ContainsRune(fileName, 0) &&
		filepath.Base(fileName) == fileName
}

// SystemService matches SystemServiceSchema.
type SystemService struct {
	Label            string            `json:"label"`
	Domain           string            `json:"domain"`
	FilePath         string            `json:"filePath"`
	Exists           bool              `json:"exists"`
	Loaded           bool              `json:"loaded"`
	Disabled         bool              `json:"disabled"`
	State            string            `json:"state"`
	PID              *int              `json:"pid"`
	LastExitCode     *int              `json:"lastExitCode"`
	StartedAt        *int64            `json:"startedAt"`
	Program          string            `json:"program"`
	Args             []string          `json:"args"`
	RunAtLoad        bool              `json:"runAtLoad"`
	KeepAlive        bool              `json:"keepAlive"`
	StartInterval    *float64          `json:"startInterval"`
	WorkingDirectory *string           `json:"workingDirectory"`
	StdoutPath       *string           `json:"stdoutPath"`
	StderrPath       *string           `json:"stderrPath"`
	Environment      map[string]string `json:"environment"`
	ProcessType      *string           `json:"processType"`
	ThrottleInterval *float64          `json:"throttleInterval"`
	RequiresRoot     bool              `json:"requiresRoot"`
	ListeningPorts   []int             `json:"listeningPorts"`
	Plist            string            `json:"plist"`
}

type SkippedPlist struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

// ServicesResponse matches ServicesResponseSchema.
type ServicesResponse struct {
	Services []SystemService `json:"services"`
	Skipped  []SkippedPlist  `json:"skipped"`
}

// ServiceLogsResponse matches ServiceLogsResponseSchema.
type ServiceLogsResponse struct {
	Label     string  `json:"label"`
	Domain    string  `json:"domain"`
	Stream    string  `json:"stream"`
	Path      *string `json:"path"`
	Exists    bool    `json:"exists"`
	Size      int64   `json:"size"`
	Modified  *int64  `json:"modified"`
	Truncated bool    `json:"truncated"`
	Content   string  `json:"content"`
}

type ServiceTarget struct {
	Label    string `json:"label"`
	Domain   string `json:"domain"`
	FileName string `json:"fileName,omitempty"`
}

type PlistFields struct {
	Label            *string
	Program          string
	Args             []string
	RunAtLoad        bool
	KeepAlive        bool
	StartInterval    *float64
	WorkingDirectory *string
	StdoutPath       *string
	StderrPath       *string
	Environment      map[string]string
	ProcessType      *string
	ThrottleInterval *float64
}
