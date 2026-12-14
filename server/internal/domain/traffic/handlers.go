package traffic

import (
	"net/http"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service, runner *tasks.Runner) {
	mux.HandleFunc("GET /api/traffic/status", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, svc.Status())
	})

	mux.HandleFunc("GET /api/traffic/snapshots", func(w http.ResponseWriter, r *http.Request) {
		snaps, err := svc.ListSnapshots(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, TrafficSnapshotsResponse{Snapshots: snaps})
	})

	mux.HandleFunc("GET /api/traffic/groups", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		var (
			res TrafficGroupsResponse
			err error
		)
		if q.Get("realtime") == "1" {
			res, err = svc.RealtimeGroups(r.Context())
		} else {
			res, err = svc.GroupsForSnapshots(r.Context(), q["ids"])
		}
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/traffic/snapshots", func(w http.ResponseWriter, r *http.Request) {
		reqID := validateTaskRequestID(r.Header.Get(TaskRequestIDHeader))
		if reqID == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少或非法的 x-task-request-id"))
			return
		}
		res := runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindSave,
			Target:    TaskTarget,
			Payload:   map[string]any{"savedBy": "manual"},
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusCreated, nil)
	})

	mux.HandleFunc("PUT /api/traffic/snapshots/merge", func(w http.ResponseWriter, r *http.Request) {
		reqID := validateTaskRequestID(r.Header.Get(TaskRequestIDHeader))
		if reqID == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少或非法的 x-task-request-id"))
			return
		}
		var body struct {
			IDs []string `json:"ids"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.IDs) < 2 {
			httpx.WriteError(w, httpx.BadRequest("合并快照至少需要选择 2 份快照"))
			return
		}
		res := runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindMerge,
			Target:    TaskTarget,
			Payload:   map[string]any{"ids": body.IDs},
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("DELETE /api/traffic/snapshots", func(w http.ResponseWriter, r *http.Request) {
		reqID := validateTaskRequestID(r.Header.Get(TaskRequestIDHeader))
		if reqID == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少或非法的 x-task-request-id"))
			return
		}
		ids := r.URL.Query()["ids"]
		if len(ids) == 0 {
			httpx.WriteError(w, httpx.BadRequest("缺少要删除的快照 ids"))
			return
		}
		res := runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDelete,
			Target:    TaskTarget,
			Payload:   map[string]any{"ids": ids},
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("POST /api/traffic/processes/kill", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			PIDs  []int `json:"pids"`
			Force bool  `json:"force"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.PIDs) < 1 || len(body.PIDs) > 64 {
			httpx.WriteError(w, httpx.BadRequest("pids 数量必须在 1 到 64 之间"))
			return
		}
		for _, pid := range body.PIDs {
			if pid <= 0 || pid > 999999 {
				httpx.WriteError(w, httpx.BadRequest("包含非法的进程 PID"))
				return
			}
		}
		httpx.WriteJSON(w, http.StatusOK, cli.KillProcesses(body.PIDs, body.Force))
	})
}
