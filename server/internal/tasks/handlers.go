package tasks

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strings"

	"hostdeck/server/internal/httpx"
)

var (
	allStatuses = []Status{StatusRunning, StatusDone, StatusPartial, StatusFailed, StatusCancelled, StatusUnknown}
	kindPattern = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)
)

// Record matches TaskRecordSchema.
type Record struct {
	ID         string   `json:"id"`
	RequestID  *string  `json:"requestId"`
	Target     string   `json:"target"`
	Kind       string   `json:"kind"`
	Status     Status   `json:"status"`
	Progress   any      `json:"progress"`
	Message    *string  `json:"message"`
	Error      *string  `json:"error"`
	Result     any      `json:"result"`
	StartedAt  float64  `json:"startedAt"`
	FinishedAt *float64 `json:"finishedAt"`
	UpdatedAt  float64  `json:"updatedAt"`
}

func toRecord(row StoredRow) Record {
	var prog, res any
	if row.Progress != nil {
		_ = json.Unmarshal([]byte(*row.Progress), &prog)
	}
	if row.Result != nil {
		_ = json.Unmarshal([]byte(*row.Result), &res)
	}
	return Record{
		ID:         row.ID,
		RequestID:  row.RequestID,
		Target:     row.Target,
		Kind:       row.Kind,
		Status:     row.Status,
		Progress:   prog,
		Message:    row.Message,
		Error:      row.Error,
		Result:     res,
		StartedAt:  row.StartedAt,
		FinishedAt: row.FinishedAt,
		UpdatedAt:  row.UpdatedAt,
	}
}

func RegisterRoutes(mux *http.ServeMux, runner *Runner) {
	mux.HandleFunc("GET /api/tasks", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		statusParam := q.Get("status")
		if statusParam == "" {
			statusParam = "all"
		}
		page := httpx.QueryInt(r, "page", 1)
		if page < 1 {
			page = 1
		}
		pageSize := httpx.QueryInt(r, "pageSize", 20)
		if pageSize < 1 {
			pageSize = 20
		}
		if pageSize > 100 {
			pageSize = 100
		}
		var kinds []string
		if rawKinds := strings.TrimSpace(q.Get("kinds")); rawKinds != "" {
			for _, part := range strings.Split(rawKinds, ",") {
				k := strings.TrimSpace(part)
				if kindPattern.MatchString(k) {
					kinds = append(kinds, k)
				}
			}
			if len(kinds) == 0 {
				httpx.WriteJSON(w, http.StatusOK, map[string]any{
					"tasks":    []Record{},
					"page":     page,
					"pageSize": pageSize,
					"total":    0,
				})
				return
			}
		}

		statuses := []Status{StatusRunning}
		if statusParam == "all" {
			statuses = allStatuses
		}
		rows, total, err := runner.Store().List(ListFilter{
			Statuses:  statuses,
			Kinds:     kinds,
			RequestID: strings.TrimSpace(q.Get("requestId")),
			Limit:     pageSize,
			Offset:    (page - 1) * pageSize,
		})
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		records := make([]Record, 0, len(rows))
		for _, row := range rows {
			records = append(records, toRecord(row))
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"tasks":    records,
			"page":     page,
			"pageSize": pageSize,
			"total":    total,
		})
	})

	mux.HandleFunc("GET /api/tasks/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		row, err := runner.Store().Get(id)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		if row == nil {
			httpx.WriteError(w, httpx.NotFound("没有找到该任务记录"))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, toRecord(*row))
	})

	mux.HandleFunc("POST /api/tasks/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		kind, msg := runner.Cancel(id)
		switch kind {
		case "not_found":
			httpx.WriteError(w, httpx.NotFound(msg))
		case "not_running":
			httpx.WriteError(w, httpx.Conflict(msg))
		default:
			httpx.WriteAction(w, http.StatusOK, msg)
		}
	})
}
