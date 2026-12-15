package mihomotraffic

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/domain/serverconfig"
	"hostdeck/server/internal/httpx"
)

const (
	requestTimeout    = 5 * time.Second
	maxUpstreamBytes  = 8 * 1024 * 1024
	maxErrorBodyBytes = 4096
)

type HealthPayload struct {
	Version           string `json:"version"`
	MihomoURL         string `json:"mihomoUrl"`
	Collecting        bool   `json:"collecting"`
	Paused            bool   `json:"paused"`
	MihomoReachable   bool   `json:"mihomoReachable"`
	MihomoVersion     string `json:"mihomoVersion"`
	ActiveConnections int    `json:"activeConnections"`
	LastPollAt        int64  `json:"lastPollAt"`
	LastFlushAt       int64  `json:"lastFlushAt"`
	LastError         string `json:"lastError"`
	UptimeSeconds     int64  `json:"uptimeSeconds"`
	PollIntervalMs    int64  `json:"pollIntervalMs"`
	RetentionDays     int    `json:"retentionDays"`
	DBSizeBytes       int64  `json:"dbSizeBytes"`
}

type StatusResponse struct {
	ServiceURL string         `json:"serviceUrl"`
	Configured bool           `json:"configured"`
	Reachable  bool           `json:"reachable"`
	Error      *string        `json:"error"`
	Health     *HealthPayload `json:"health"`
}

type Service struct {
	cfg        *config.Config
	serverCfg  *serverconfig.Service
	httpClient *http.Client
}

func New(cfg *config.Config, serverCfg *serverconfig.Service) *Service {
	return &Service{
		cfg:        cfg,
		serverCfg:  serverCfg,
		httpClient: &http.Client{Timeout: requestTimeout},
	}
}

func (s *Service) resolveServiceURL() (string, bool) {
	if s.serverCfg != nil {
		return s.serverCfg.ResolveMihomoTrafficURL(s.serverCfg.GetConfig())
	}
	if s.cfg != nil && strings.TrimSpace(s.cfg.MihomoTrafficURL) != "" {
		return strings.TrimRight(strings.TrimSpace(s.cfg.MihomoTrafficURL), "/"), true
	}
	return "http://127.0.0.1:9091", false
}

func (s *Service) GetStatus(ctx context.Context) StatusResponse {
	serviceURL, configured := s.resolveServiceURL()
	out := StatusResponse{
		ServiceURL: serviceURL,
		Configured: configured,
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, serviceURL+"/health", nil)
	if err != nil {
		msg := fmt.Sprintf("服务地址无效：%v", err)
		out.Error = &msg
		return out
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		msg := fmt.Sprintf("无法连接 Mihomo 流量服务（%s）：%v", serviceURL, err)
		out.Error = &msg
		return out
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyBytes))
		msg := fmt.Sprintf("Mihomo 流量服务返回 HTTP %d：%s", resp.StatusCode, strings.TrimSpace(string(body)))
		out.Error = &msg
		return out
	}

	var h HealthPayload
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64*1024)).Decode(&h); err != nil {
		msg := fmt.Sprintf("解析服务健康响应失败：%v", err)
		out.Error = &msg
		return out
	}
	out.Reachable = true
	out.Health = &h
	return out
}

func (s *Service) UpdateServiceURL(ctx context.Context, rawURL string) (StatusResponse, error) {
	trimmed := strings.TrimRight(strings.TrimSpace(rawURL), "/")
	if trimmed != "" {
		parsed, err := url.Parse(trimmed)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			return StatusResponse{}, httpx.BadRequest("服务地址必须是以 http:// 或 https:// 开头的完整地址（例如 http://192.168.1.2:9091）")
		}
	}
	if s.serverCfg != nil {
		cur := s.serverCfg.GetConfig()
		cur.MihomoTraffic.ServiceURL = trimmed
		if _, err := s.serverCfg.UpdateConfig(cur); err != nil {
			return StatusResponse{}, err
		}
	}
	return s.GetStatus(ctx), nil
}

func (s *Service) proxyJSON(w http.ResponseWriter, r *http.Request, method, upstreamPath string, withBody bool) {
	serviceURL, _ := s.resolveServiceURL()
	targetURL := serviceURL + upstreamPath
	if r.URL.RawQuery != "" {
		targetURL += "?" + r.URL.RawQuery
	}

	var bodyReader io.Reader
	if withBody && r.Body != nil {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 64*1024))
		if err != nil {
			httpx.WriteError(w, httpx.BadRequest("读取请求体失败"))
			return
		}
		bodyReader = bytes.NewReader(raw)
	}

	req, err := http.NewRequestWithContext(r.Context(), method, targetURL, bodyReader)
	if err != nil {
		httpx.WriteError(w, httpx.BadRequest(fmt.Sprintf("服务地址无效：%v", err)))
		return
	}
	if withBody {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{
			Message: fmt.Sprintf("连接 Mihomo 流量服务失败（%s）：%v", serviceURL, err),
		})
		return
	}
	defer resp.Body.Close()

	payload, err := io.ReadAll(io.LimitReader(resp.Body, maxUpstreamBytes))
	if err != nil {
		httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{
			Message: fmt.Sprintf("读取 Mihomo 流量服务响应失败：%v", err),
		})
		return
	}

	status := resp.StatusCode
	if status >= 500 {
		status = http.StatusInternalServerError
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(payload)
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/mihomo-traffic/status", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, s.GetStatus(r.Context()))
	})

	mux.HandleFunc("PUT /api/mihomo-traffic/service-url", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ServiceURL string `json:"serviceUrl"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := s.UpdateServiceURL(r.Context(), body.ServiceURL)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/mihomo-traffic/overview", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodGet, "/api/overview", false)
	})
	mux.HandleFunc("GET /api/mihomo-traffic/targets", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodGet, "/api/targets", false)
	})
	mux.HandleFunc("GET /api/mihomo-traffic/target-detail", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodGet, "/api/target-detail", false)
	})
	mux.HandleFunc("GET /api/mihomo-traffic/records", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodGet, "/api/records", false)
	})
	mux.HandleFunc("GET /api/mihomo-traffic/filters", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodGet, "/api/filters", false)
	})
	mux.HandleFunc("PATCH /api/mihomo-traffic/settings", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodPatch, "/api/settings", true)
	})
	mux.HandleFunc("POST /api/mihomo-traffic/flush", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodPost, "/api/flush", false)
	})
	mux.HandleFunc("POST /api/mihomo-traffic/purge", func(w http.ResponseWriter, r *http.Request) {
		s.proxyJSON(w, r, http.MethodPost, "/api/purge", true)
	})
}
