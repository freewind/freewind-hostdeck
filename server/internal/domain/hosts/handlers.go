package hosts

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
)

type Service struct {
	store      *Store
	lanScanner *LanScanner
}

// NewService opens settings.sqlite3 for host records and initializes the LAN scanner.
// If runtimePort <= 0, it resolves the configured port from cfg.ProjectRoot.
func NewService(cfg *config.Config, runtimePort int) (*Service, error) {
	store, err := NewStore(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	port := runtimePort
	if port <= 0 {
		mode := "dev"
		if os.Getenv("NODE_ENV") == "production" || os.Getenv("APP_PORT") != "" {
			mode = "prod"
		}
		if p, err := config.ResolveServerPort(cfg.ProjectRoot, mode); err == nil && p > 0 {
			port = p
		} else {
			port = 51510
		}
	}
	return &Service{
		store:      store,
		lanScanner: NewLanScanner(cfg.ProjectRoot, port),
	}, nil
}

func (s *Service) Close() error {
	return s.store.Close()
}

func (s *Service) Store() *Store {
	return s.store
}

func writeHostError(w http.ResponseWriter, err error) {
	var pub *httpx.PublicError
	if errors.As(err, &pub) {
		status := pub.Status
		if status != http.StatusBadRequest && status != http.StatusNotFound && status != http.StatusConflict {
			status = http.StatusInternalServerError
		}
		httpx.WriteJSON(w, status, httpx.ErrorBody{Message: pub.Message})
		return
	}
	status, body := httpx.MapSystemError(err)
	if status == http.StatusForbidden {
		status = http.StatusInternalServerError
	}
	httpx.WriteJSON(w, status, body)
}

type updateLocalHostBody struct {
	DisplayName string `json:"displayName"`
}

type createHostBody struct {
	Name       string  `json:"name"`
	Host       string  `json:"host"`
	Port       int     `json:"port"`
	Source     string  `json:"source"`
	InstanceID *string `json:"instanceId"`
	Enabled    *bool   `json:"enabled"`
}

type updateHostBody struct {
	Name     *string `json:"name"`
	Host     *string `json:"host"`
	Port     *int    `json:"port"`
	Enabled  *bool   `json:"enabled"`
	Position *int    `json:"position"`
}

type testHostBody struct {
	HostID string `json:"hostId"`
	Host   string `json:"host"`
	Port   int    `json:"port"`
}

// RegisterRoutes mounts all /api/hosts endpoints including the reverse proxy.
func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /api/hosts", func(w http.ResponseWriter, r *http.Request) {
		local, err := BuildLocalHostInfo(svc.store, svc.lanScanner.Port())
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		remotes, err := svc.store.ListRemoteHosts()
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		discovered, scannedSubnets, lastScannedAt := svc.lanScanner.GetOverviewDiscovery(remotes)
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"local":          local,
			"hosts":          remotes,
			"discovered":     discovered,
			"scannedSubnets": scannedSubnets,
			"lastScannedAt":  lastScannedAt,
		})
	})

	mux.HandleFunc("PATCH /api/hosts/local", func(w http.ResponseWriter, r *http.Request) {
		var body updateLocalHostBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			writeHostError(w, err)
			return
		}
		name := strings.TrimSpace(body.DisplayName)
		if name == "" {
			writeHostError(w, httpx.BadRequest("主机名称不能为空"))
			return
		}
		if len([]rune(name)) > MaxNameLength {
			writeHostError(w, httpx.BadRequest(fmt.Sprintf("主机名称不能超过 %d 个字符", MaxNameLength)))
			return
		}
		if _, err := svc.store.UpdateLocalSettings(name); err != nil {
			writeHostError(w, err)
			return
		}
		local, err := BuildLocalHostInfo(svc.store, svc.lanScanner.Port())
		if err != nil {
			writeHostError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, local)
	})

	mux.HandleFunc("POST /api/hosts/discover", func(w http.ResponseWriter, r *http.Request) {
		remotes, err := svc.store.ListRemoteHosts()
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		discovered, scannedSubnets, scannedAt := svc.lanScanner.ScanLan(r.Context(), remotes)
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"discovered":     discovered,
			"scannedSubnets": scannedSubnets,
			"scannedAt":      scannedAt,
		})
	})

	mux.HandleFunc("GET /api/hosts/beacon", func(w http.ResponseWriter, r *http.Request) {
		local, err := svc.store.GetLocalSettings()
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, HostBeaconResponse{
			App:          HostBeaconApp,
			InstanceID:   local.InstanceID,
			DisplayName:  local.DisplayName,
			Platform:     currentPlatform(),
			RuntimeToken: svc.lanScanner.RuntimeToken(),
		})
	})

	mux.HandleFunc("GET /api/hosts/self", func(w http.ResponseWriter, r *http.Request) {
		local, err := BuildLocalHostInfo(svc.store, svc.lanScanner.Port())
		if err != nil {
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		httpx.WriteJSON(w, http.StatusOK, HostIdentityResponse{
			InstanceID:  local.InstanceID,
			DisplayName: local.DisplayName,
			Platform:    currentPlatform(),
			Port:        local.Port,
			LanIP:       local.PrimaryIP,
		})
	})

	mux.HandleFunc("POST /api/hosts", func(w http.ResponseWriter, r *http.Request) {
		var body createHostBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			writeHostError(w, err)
			return
		}
		name := strings.TrimSpace(body.Name)
		if name == "" {
			writeHostError(w, httpx.BadRequest("请输入主机名称"))
			return
		}
		if len([]rune(name)) > MaxNameLength {
			writeHostError(w, httpx.BadRequest(fmt.Sprintf("主机名称不能超过 %d 个字符", MaxNameLength)))
			return
		}
		validHost, errMsg := ValidateHostAddress(body.Host)
		if errMsg != "" {
			writeHostError(w, httpx.BadRequest(errMsg))
			return
		}
		if body.Port < MinPort || body.Port > MaxPort {
			writeHostError(w, httpx.BadRequest(fmt.Sprintf("端口必须在 %d 到 %d 之间", MinPort, MaxPort)))
			return
		}
		source := body.Source
		if source == "" {
			source = "manual"
		}
		if source != "manual" && source != "lan" {
			writeHostError(w, httpx.BadRequest("无效的主机来源"))
			return
		}
		dup, err := svc.store.FindDuplicateRemoteHost(validHost, body.Port, "")
		if err != nil {
			writeHostError(w, err)
			return
		}
		if dup != nil {
			writeHostError(w, httpx.Conflict(fmt.Sprintf("主机 %s:%d 已存在（%s）", validHost, body.Port, dup.Name)))
			return
		}
		count, err := svc.store.CountRemoteHosts()
		if err != nil {
			writeHostError(w, err)
			return
		}
		if count >= MaxRemoteHosts {
			writeHostError(w, httpx.BadRequest(fmt.Sprintf("最多只能配置 %d 台远程主机", MaxRemoteHosts)))
			return
		}
		enabled := true
		if body.Enabled != nil {
			enabled = *body.Enabled
		}
		created, err := svc.store.CreateRemoteHost(CreateRemoteHostInput{
			Name:       name,
			Host:       validHost,
			Port:       body.Port,
			Source:     source,
			InstanceID: body.InstanceID,
			Enabled:    enabled,
		})
		if err != nil {
			writeHostError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusCreated, created)
	})

	mux.HandleFunc("PATCH /api/hosts/{hostId}", func(w http.ResponseWriter, r *http.Request) {
		hostID := strings.TrimSpace(r.PathValue("hostId"))
		if hostID == "" {
			writeHostError(w, httpx.BadRequest("缺少主机 ID"))
			return
		}
		var body updateHostBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			writeHostError(w, err)
			return
		}
		current, err := svc.store.GetRemoteHostByID(hostID)
		if err != nil {
			writeHostError(w, err)
			return
		}
		if current == nil {
			writeHostError(w, httpx.NotFound("目标主机不存在"))
			return
		}

		var nextName *string
		if body.Name != nil {
			trimmed := strings.TrimSpace(*body.Name)
			if trimmed == "" {
				writeHostError(w, httpx.BadRequest("请输入主机名称"))
				return
			}
			if len([]rune(trimmed)) > MaxNameLength {
				writeHostError(w, httpx.BadRequest(fmt.Sprintf("主机名称不能超过 %d 个字符", MaxNameLength)))
				return
			}
			nextName = &trimmed
		}
		nextHost := current.Host
		if body.Host != nil {
			validHost, errMsg := ValidateHostAddress(*body.Host)
			if errMsg != "" {
				writeHostError(w, httpx.BadRequest(errMsg))
				return
			}
			nextHost = validHost
		}
		nextPort := current.Port
		if body.Port != nil {
			if *body.Port < MinPort || *body.Port > MaxPort {
				writeHostError(w, httpx.BadRequest(fmt.Sprintf("端口必须在 %d 到 %d 之间", MinPort, MaxPort)))
				return
			}
			nextPort = *body.Port
		}
		if body.Position != nil && *body.Position < 0 {
			writeHostError(w, httpx.BadRequest("position 不能为负数"))
			return
		}

		dup, err := svc.store.FindDuplicateRemoteHost(nextHost, nextPort, current.ID)
		if err != nil {
			writeHostError(w, err)
			return
		}
		if dup != nil {
			writeHostError(w, httpx.Conflict(fmt.Sprintf("主机 %s:%d 已被「%s」占用", nextHost, nextPort, dup.Name)))
			return
		}

		updated, err := svc.store.UpdateRemoteHost(hostID, UpdateRemoteHostPatch{
			Name:     nextName,
			Host:     nextHost,
			Port:     nextPort,
			Enabled:  body.Enabled,
			Position: body.Position,
		})
		if err != nil {
			writeHostError(w, err)
			return
		}
		if updated == nil {
			writeHostError(w, httpx.NotFound("目标主机不存在"))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, updated)
	})

	mux.HandleFunc("DELETE /api/hosts/{hostId}", func(w http.ResponseWriter, r *http.Request) {
		hostID := strings.TrimSpace(r.PathValue("hostId"))
		if hostID == "" {
			writeHostError(w, httpx.BadRequest("缺少主机 ID"))
			return
		}
		removed, err := svc.store.DeleteRemoteHost(hostID)
		if err != nil {
			writeHostError(w, err)
			return
		}
		if !removed {
			writeHostError(w, httpx.NotFound("目标主机不存在"))
			return
		}
		httpx.WriteAction(w, http.StatusOK, "已删除远程主机")
	})

	mux.HandleFunc("POST /api/hosts/test", func(w http.ResponseWriter, r *http.Request) {
		var body testHostBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			writeHostError(w, err)
			return
		}
		if strings.TrimSpace(body.HostID) != "" {
			existing, err := svc.store.GetRemoteHostByID(strings.TrimSpace(body.HostID))
			if err != nil {
				writeHostError(w, err)
				return
			}
			if existing == nil {
				writeHostError(w, httpx.NotFound("目标主机不存在"))
				return
			}
			res := ProbeRemoteHost(r.Context(), existing.Host, existing.Port)
			httpx.WriteJSON(w, http.StatusOK, res)
			return
		}

		validHost, errMsg := ValidateHostAddress(body.Host)
		if errMsg != "" {
			writeHostError(w, httpx.BadRequest(errMsg))
			return
		}
		if body.Port < MinPort || body.Port > MaxPort {
			writeHostError(w, httpx.BadRequest(fmt.Sprintf("端口必须在 %d 到 %d 之间", MinPort, MaxPort)))
			return
		}
		res := ProbeRemoteHost(r.Context(), validHost, body.Port)
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	// Reverse proxy for all HTTP methods: both /api/hosts/{hostId}/proxy and /api/hosts/{hostId}/proxy/...
	proxyHandler := func(w http.ResponseWriter, r *http.Request) {
		handleProxy(w, r, svc.store)
	}
	mux.HandleFunc("/api/hosts/{hostId}/proxy", proxyHandler)
	mux.HandleFunc("/api/hosts/{hostId}/proxy/{rest...}", proxyHandler)
}
