package systemservices

import (
	"fmt"
	"net/http"
	"strings"

	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

func parseTargetQuery(r *http.Request) (ServiceTarget, error) {
	q := r.URL.Query()
	t := ServiceTarget{
		Label:    strings.TrimSpace(q.Get("label")),
		Domain:   strings.TrimSpace(q.Get("domain")),
		FileName: strings.TrimSpace(q.Get("fileName")),
	}
	if err := validateTarget(t); err != nil {
		return ServiceTarget{}, err
	}
	return t, nil
}

func validateTarget(t ServiceTarget) error {
	if !reLabel.MatchString(t.Label) {
		return httpx.BadRequest("服务标识包含非法字符")
	}
	if !isValidDomain(t.Domain) {
		return httpx.BadRequest("非法的服务域：" + t.Domain)
	}
	if t.FileName != "" && !isValidPlistFileName(t.FileName) {
		return httpx.BadRequest("plist 文件名非法")
	}
	return nil
}

func submitAction(w http.ResponseWriter, r *http.Request, runner *tasks.Runner, action string, target ServiceTarget) {
	reqID := validateTaskRequestID(r.Header.Get(TaskRequestIDHeader))
	if reqID == "" {
		httpx.WriteError(w, httpx.BadRequest("缺少或非法的 x-task-request-id"))
		return
	}
	payload := map[string]any{
		"action": action,
		"label":  target.Label,
		"domain": target.Domain,
	}
	if target.FileName != "" {
		payload["fileName"] = target.FileName
	}
	res := runner.Submit(tasks.SubmitRequest{
		Kind:      TaskKindServiceAction,
		Target:    fmt.Sprintf("service:%s/%s", target.Domain, target.Label),
		Payload:   payload,
		RequestID: reqID,
	})
	tasks.RespondOutcome(w, res, http.StatusOK, nil)
}

func RegisterRoutes(mux *http.ServeMux, svc *Service, runner *tasks.Runner) {
	mux.HandleFunc("GET /api/system-services/services", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.List(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/system-services/logs", func(w http.ResponseWriter, r *http.Request) {
		target, err := parseTargetQuery(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		stream := strings.TrimSpace(r.URL.Query().Get("stream"))
		if stream == "" {
			stream = "stderr"
		}
		if stream != "stderr" && stream != "stdout" {
			httpx.WriteError(w, httpx.BadRequest("stream 只能为 stderr 或 stdout"))
			return
		}
		lines := httpx.QueryInt(r, "lines", 200)
		if lines < 10 || lines > 1000 {
			httpx.WriteError(w, httpx.BadRequest("lines 必须在 10 到 1000 之间"))
			return
		}
		res, err := svc.ReadLogs(r.Context(), target, stream, lines)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("PUT /api/system-services/run", func(w http.ResponseWriter, r *http.Request) {
		var body ServiceTarget
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validateTarget(body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "start", body)
	})

	mux.HandleFunc("DELETE /api/system-services/run", func(w http.ResponseWriter, r *http.Request) {
		target, err := parseTargetQuery(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "stop", target)
	})

	mux.HandleFunc("POST /api/system-services/restart", func(w http.ResponseWriter, r *http.Request) {
		var body ServiceTarget
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validateTarget(body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "restart", body)
	})

	mux.HandleFunc("PUT /api/system-services/loaded", func(w http.ResponseWriter, r *http.Request) {
		var body ServiceTarget
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validateTarget(body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "load", body)
	})

	mux.HandleFunc("DELETE /api/system-services/service", func(w http.ResponseWriter, r *http.Request) {
		target, err := parseTargetQuery(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "unload", target)
	})

	mux.HandleFunc("DELETE /api/system-services/trash", func(w http.ResponseWriter, r *http.Request) {
		target, err := parseTargetQuery(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "trash", target)
	})

	mux.HandleFunc("PATCH /api/system-services/service", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ServiceTarget
			Disabled bool `json:"disabled"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validateTarget(body.ServiceTarget); err != nil {
			httpx.WriteError(w, err)
			return
		}
		action := "enable"
		if body.Disabled {
			action = "disable"
		}
		submitAction(w, r, runner, action, body.ServiceTarget)
	})

	mux.HandleFunc("POST /api/system-services/reveal", func(w http.ResponseWriter, r *http.Request) {
		var body ServiceTarget
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validateTarget(body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		submitAction(w, r, runner, "reveal", body)
	})
}
