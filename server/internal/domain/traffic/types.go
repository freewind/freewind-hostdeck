package traffic

import (
	"regexp"
	"strings"
)

const (
	SampleIntervalSeconds = 1
	TaskKindSave          = "traffic_snapshot_save"
	TaskKindMerge         = "traffic_snapshot_merge"
	TaskKindDelete        = "traffic_snapshot_delete"
	TaskTarget            = "traffic:snapshots"
	TaskRequestIDHeader   = "x-task-request-id"
)

var taskRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

func validateTaskRequestID(id string) string {
	trimmed := strings.TrimSpace(id)
	if !taskRequestIDPattern.MatchString(trimmed) {
		return ""
	}
	return trimmed
}

// TrafficChild matches TrafficChildSchema.
type TrafficChild struct {
	Label      string `json:"label"`
	ScriptName string `json:"scriptName"`
	Parent     string `json:"parent"`
	PIDs       []int  `json:"pids"`
	Ports      []int  `json:"ports"`
	Running    *bool  `json:"running"`
	BytesIn    int64  `json:"bytesIn"`
	BytesOut   int64  `json:"bytesOut"`
	Command    string `json:"command"`
}

// TrafficGroup matches TrafficGroupSchema.
type TrafficGroup struct {
	Name     string         `json:"name"`
	BytesIn  int64          `json:"bytesIn"`
	BytesOut int64          `json:"bytesOut"`
	Children []TrafficChild `json:"children"`
}

// TrafficSnapshot matches TrafficSnapshotSchema.
type TrafficSnapshot struct {
	ID        string         `json:"id"`
	SavedAt   int64          `json:"savedAt"`
	FromAt    int64          `json:"fromAt"`
	ToAt      int64          `json:"toAt"`
	RangeText string         `json:"rangeText"`
	SavedBy   string         `json:"savedBy"`
	BytesIn   int64          `json:"bytesIn"`
	BytesOut  int64          `json:"bytesOut"`
	Groups    []TrafficGroup `json:"groups"`
}

// TrafficStatus matches TrafficStatusSchema.
type TrafficStatus struct {
	Running         bool    `json:"running"`
	IntervalSeconds int     `json:"intervalSeconds"`
	SampledAt       *int64  `json:"sampledAt"`
	DownloadRate    float64 `json:"downloadRate"`
	UploadRate      float64 `json:"uploadRate"`
}

// TrafficSnapshotsResponse matches TrafficSnapshotsResponseSchema.
type TrafficSnapshotsResponse struct {
	Snapshots []TrafficSnapshot `json:"snapshots"`
}

// TrafficGroupsResponse matches TrafficGroupsResponseSchema.
type TrafficGroupsResponse struct {
	Scope  string         `json:"scope"`
	Groups []TrafficGroup `json:"groups"`
}

// SnapshotSaveResult matches SnapshotSaveResultSchema.
type SnapshotSaveResult struct {
	SnapshotID string `json:"snapshotId"`
	RangeText  string `json:"rangeText"`
}

// SnapshotMutationResult matches SnapshotMutationResultSchema.
type SnapshotMutationResult struct {
	SnapshotIDs []string `json:"snapshotIds"`
}

type SampleRow struct {
	TS       int64
	Name     string
	Label    string
	Parent   string
	Command  string
	PID      int
	BytesIn  int64
	BytesOut int64
}

type SnapshotRow struct {
	ID       string
	SavedAt  int64
	FromAt   int64
	ToAt     int64
	SavedBy  string
	BytesIn  int64
	BytesOut int64
}

type SnapshotEntryRow struct {
	SnapshotID string
	Name       string
	Label      string
	Parent     string
	Command    string
	Ports      []int
	PIDs       []int
	BytesIn    int64
	BytesOut   int64
}
