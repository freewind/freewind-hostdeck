package permissions

import (
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"

	"hostdeck/server/internal/httpx"
)

func RegisterRoutes(mux *http.ServeMux, svc *Service) {
	mux.HandleFunc("GET /api/permissions/matrix", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.GetMatrix(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/permissions/open-panel", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Perm         string `json:"perm"`
			Path         string `json:"path"`
			DisplayPath  string `json:"displayPath"`
			Name         string `json:"name"`
			LaunchHelper *bool  `json:"launchHelper"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if _, ok := getPermDefinition(body.Perm); !ok {
			httpx.WriteError(w, httpx.BadRequest("未知权限项："+body.Perm))
			return
		}
		launchHelper := true
		if body.LaunchHelper != nil {
			launchHelper = *body.LaunchHelper
		}
		res, err := svc.OpenPanel(r.Context(), body.Perm, body.Path, body.DisplayPath, body.Name, launchHelper)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/permissions/reveal", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Path string `json:"path"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		p := strings.TrimSpace(body.Path)
		if p == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少应用路径"))
			return
		}
		msg, err := svc.RevealTarget(r.Context(), p)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/permissions/reset", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Perm     string `json:"perm"`
			BundleID string `json:"bundleId"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if _, ok := getPermDefinition(body.Perm); !ok {
			httpx.WriteError(w, httpx.BadRequest("未知权限项："+body.Perm))
			return
		}
		bundleID := strings.TrimSpace(body.BundleID)
		if bundleID == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 Bundle ID"))
			return
		}
		msg, err := svc.ResetSingle(r.Context(), body.Perm, bundleID)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/permissions/reset-all", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			BundleID string `json:"bundleId"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		bundleID := strings.TrimSpace(body.BundleID)
		if bundleID == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 Bundle ID"))
			return
		}
		msg, err := svc.ResetAll(r.Context(), bundleID)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, msg)
	})

	mux.HandleFunc("POST /api/permissions/clear-outdated", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Targets []ClearOutdatedTarget `json:"targets"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.Targets) < 1 || len(body.Targets) > 200 {
			httpx.WriteError(w, httpx.BadRequest("targets 数量必须在 1 到 200 之间"))
			return
		}
		for i := range body.Targets {
			body.Targets[i].BundleID = strings.TrimSpace(body.Targets[i].BundleID)
			if body.Targets[i].BundleID == "" {
				httpx.WriteError(w, httpx.BadRequest("targets 中存在空的 bundleId"))
				return
			}
			if _, ok := getPermDefinition(body.Targets[i].Perm); !ok {
				httpx.WriteError(w, httpx.BadRequest("未知权限项："+body.Targets[i].Perm))
				return
			}
		}
		res, err := svc.ClearOutdated(r.Context(), body.Targets)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/permissions/icon", func(w http.ResponseWriter, r *http.Request) {
		rawPath := r.URL.Query().Get("path")
		if rawPath == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 path 参数"))
			return
		}
		pngPath := svc.ResolveAppIconPngPath(r.Context(), rawPath)
		if pngPath == "" {
			httpx.WriteError(w, httpx.NotFound("未找到应用图标"))
			return
		}
		f, err := os.Open(pngPath)
		if err != nil {
			httpx.WriteError(w, httpx.NotFound("未找到应用图标"))
			return
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			httpx.WriteError(w, httpx.NotFound("未找到应用图标"))
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
		w.Header().Set("Cache-Control", "private, max-age=3600")
		w.WriteHeader(http.StatusOK)
		_, _ = io.Copy(w, f)
	})
}
