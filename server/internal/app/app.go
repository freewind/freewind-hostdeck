package app

import (
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime/debug"
	"strings"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/domain/aiassistant"
	"hostdeck/server/internal/domain/aicall"
	"hostdeck/server/internal/domain/caddy"
	"hostdeck/server/internal/domain/certificates"
	"hostdeck/server/internal/domain/collaboration"
	"hostdeck/server/internal/domain/dashboard"
	"hostdeck/server/internal/domain/database"
	"hostdeck/server/internal/domain/docker"
	"hostdeck/server/internal/domain/files"
	"hostdeck/server/internal/domain/flclash"
	"hostdeck/server/internal/domain/frp"
	"hostdeck/server/internal/domain/fsindex"
	"hostdeck/server/internal/domain/gemini"
	"hostdeck/server/internal/domain/hardware"
	"hostdeck/server/internal/domain/health"
	"hostdeck/server/internal/domain/hosts"
	"hostdeck/server/internal/domain/mcpbridge"
	"hostdeck/server/internal/domain/mcpservers"
	"hostdeck/server/internal/domain/media"
	"hostdeck/server/internal/domain/mihomotraffic"
	"hostdeck/server/internal/domain/permissions"
	"hostdeck/server/internal/domain/pi"
	"hostdeck/server/internal/domain/ports"
	"hostdeck/server/internal/domain/processes"
	"hostdeck/server/internal/domain/serverconfig"
	"hostdeck/server/internal/domain/systemservices"
	"hostdeck/server/internal/domain/traffic"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
	"hostdeck/server/internal/webdist"
)

// Options controls App initialization.
type Options struct {
	Config             *config.Config
	RuntimePort        int
	InitializeBusiness bool // When true, reconciles backups, recovers interrupted tasks, and enables traffic sampler.
	ServeStatic        bool // When true, serves SPA static files from Config.WebDistDir for non-/api requests.
}

// App bundles the HTTP handler, task runner, and all domain services with deterministic shutdown.
type App struct {
	cfg     *config.Config
	handler http.Handler
	runner  *tasks.Runner
	traffic *traffic.Service
	closers []func() error
}

// New initializes all 29 backend domains and registers their HTTP routes on a single ServeMux.
func New(opts Options) (*App, error) {
	cfg := opts.Config
	if cfg == nil {
		var err error
		cfg, err = config.Load()
		if err != nil {
			return nil, err
		}
	}

	taskStore, err := tasks.NewStore(cfg.CacheDatabaseFile)
	if err != nil {
		return nil, fmt.Errorf("init task store: %w", err)
	}
	runner := tasks.NewRunner(taskStore, tasks.ResponseThreshold)
	if opts.InitializeBusiness {
		if n := runner.RecoverInterrupted(); n > 0 {
			log.Printf("[hostdeck] %d 个任务在上次服务中断，已标记为结果未知", n)
		}
	}

	a := &App{
		cfg:    cfg,
		runner: runner,
	}
	addCloser := func(fn func() error) {
		if fn != nil {
			a.closers = append(a.closers, fn)
		}
	}
	// Close task store last.
	addCloser(func() error {
		runner.Shutdown()
		return taskStore.Close()
	})

	cleanupOnErr := func(err error) (*App, error) {
		_ = a.Close()
		return nil, err
	}

	// Instantiate stateful domain services.
	hostsSvc, err := hosts.NewService(cfg, opts.RuntimePort)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init hosts: %w", err))
	}
	addCloser(hostsSvc.Close)

	serverCfgSvc, err := serverconfig.NewService(cfg)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init serverconfig: %w", err))
	}
	addCloser(serverCfgSvc.Close)

	mcpBridgeSvc := mcpbridge.NewService("", "")
	addCloser(mcpBridgeSvc.Close)

	mcpServersSvc, err := mcpservers.NewService(cfg)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init mcpservers: %w", err))
	}
	addCloser(mcpServersSvc.Close)

	flclashSvc, err := flclash.New(cfg)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init flclash: %w", err))
	}
	addCloser(flclashSvc.Close)

	mihomoTrafficSvc := mihomotraffic.New(cfg, serverCfgSvc)

	fsIndexClient := fsindex.NewClient("", "")
	filesSvc := files.NewService(cfg, fsIndexClient)

	databaseSvc := database.New(cfg, runner)
	addCloser(databaseSvc.Close)

	dockerSvc := docker.New(runner)
	addCloser(dockerSvc.Close)

	frpSvc := frp.New(cfg, runner)
	addCloser(frpSvc.Close)

	caddySvc, err := caddy.New(cfg, runner)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init caddy: %w", err))
	}
	addCloser(caddySvc.Close)

	piSvc, err := pi.NewService(cfg, runner)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init pi: %w", err))
	}
	addCloser(piSvc.Close)

	geminiSvc := gemini.NewService("")
	addCloser(geminiSvc.Close)

	aiAssistantSvc, err := aiassistant.NewService(cfg)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init aiassistant: %w", err))
	}
	if opts.RuntimePort > 0 {
		aiAssistantSvc.SetPort(opts.RuntimePort)
	}
	addCloser(aiAssistantSvc.Close)

	aiCallSvc, err := aicall.NewService(cfg, aiAssistantSvc)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init aicall: %w", err))
	}
	addCloser(aiCallSvc.Close)

	sysServicesSvc := systemservices.NewService(runner)
	addCloser(sysServicesSvc.Close)

	permissionsSvc := permissions.NewService(cfg)
	addCloser(permissionsSvc.Close)

	certificatesSvc := certificates.NewService()
	addCloser(certificatesSvc.Close)

	mediaSvc, err := media.NewService(cfg, runner)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init media: %w", err))
	}
	addCloser(mediaSvc.Close)

	trafficSvc, err := traffic.NewService(cfg, runner)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init traffic: %w", err))
	}
	a.traffic = trafficSvc
	addCloser(trafficSvc.Close)

	collabSvc, err := collaboration.New(cfg)
	if err != nil {
		return cleanupOnErr(fmt.Errorf("init collaboration: %w", err))
	}
	addCloser(collabSvc.Close)

	// Register all API routes on apiMux.
	apiMux := http.NewServeMux()
	health.RegisterRoutes(apiMux)
	hosts.RegisterRoutes(apiMux, hostsSvc)
	serverconfig.RegisterRoutes(apiMux, serverCfgSvc, nil)
	mcpbridge.RegisterRoutes(apiMux, mcpBridgeSvc)
	mcpservers.RegisterRoutes(apiMux, mcpServersSvc)
	hardware.RegisterRoutes(apiMux)
	flclashSvc.RegisterRoutes(apiMux)
	mihomoTrafficSvc.RegisterRoutes(apiMux)
	dashboard.RegisterRoutes(apiMux)
	fsindex.RegisterRoutes(apiMux, cfg, runner, fsIndexClient)
	files.RegisterRoutes(apiMux, filesSvc, runner)
	databaseSvc.RegisterRoutes(apiMux)
	dockerSvc.RegisterRoutes(apiMux)
	frpSvc.RegisterRoutes(apiMux)
	caddySvc.RegisterRoutes(apiMux)
	ports.RegisterRoutes(apiMux)
	pi.RegisterRoutes(apiMux, piSvc)
	gemini.RegisterRoutes(apiMux, geminiSvc)
	aiAssistantSvc.RegisterRoutes(apiMux)
	aiCallSvc.RegisterRoutes(apiMux)
	processes.RegisterRoutes(apiMux)
	systemservices.RegisterRoutes(apiMux, sysServicesSvc, runner)
	permissions.RegisterRoutes(apiMux, permissionsSvc)
	certificates.RegisterRoutes(apiMux, certificatesSvc)
	mediaSvc.RegisterRoutes(apiMux)
	traffic.RegisterRoutes(apiMux, trafficSvc, runner)
	tasks.RegisterRoutes(apiMux, runner)
	collabSvc.RegisterRoutes(apiMux)

	// Unmatched /api/* must always return JSON 404 (never fall back to SPA HTML).
	apiMux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusNotFound, httpx.ErrorBody{
			Message: fmt.Sprintf("接口不存在：%s %s", r.Method, r.URL.Path),
		})
	})

	if opts.InitializeBusiness {
		database.ReconcileBackupsAtStartup(cfg)
	}

	var rootHandler http.Handler = apiMux
	if opts.ServeStatic {
		var staticHandler http.Handler
		if _, err := os.Stat(filepath.Join(cfg.WebDistDir, "index.html")); err == nil {
			staticHandler = newSPAHandler(cfg.WebDistDir)
		} else if embFS, ok := webdist.FS(); ok {
			staticHandler = newEmbeddedSPAHandler(embFS)
		} else {
			staticHandler = newSPAHandler(cfg.WebDistDir)
		}
		rootHandler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
				apiMux.ServeHTTP(w, r)
				return
			}
			staticHandler.ServeHTTP(w, r)
		})
	}

	a.handler = recoverMiddleware(rootHandler)
	return a, nil
}

// Handler returns the root http.Handler.
func (a *App) Handler() http.Handler {
	return a.handler
}

// StartBackground starts background workers (e.g., traffic sampler).
func (a *App) StartBackground() {
	if a.traffic != nil {
		a.traffic.Start()
	}
}

// Close releases all domain services in reverse initialization order.
func (a *App) Close() error {
	var firstErr error
	for i := len(a.closers) - 1; i >= 0; i-- {
		if err := a.closers[i](); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	a.closers = nil
	return firstErr
}

func recoverMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("[hostdeck] panic on %s %s: %v\n%s", r.Method, r.URL.Path, rec, debug.Stack())
				httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{
					Message: fmt.Sprintf("服务内部异常：%v", rec),
				})
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// newEmbeddedSPAHandler serves static assets from an embedded fs.FS, falling back to index.html for SPA routes.
func newEmbeddedSPAHandler(distFS fs.FS) http.Handler {
	fileServer := http.FileServer(http.FS(distFS))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cleaned := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if cleaned == "" {
			cleaned = "index.html"
		}
		if info, err := fs.Stat(distFS, cleaned); err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}
		if info, err := fs.Stat(distFS, path.Join(cleaned, "index.html")); err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}
		f, err := distFS.Open("index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.Copy(w, f)
	})
}

// newSPAHandler serves static assets from distDir, falling back to index.html for client-side routes.
func newSPAHandler(distDir string) http.Handler {
	fileServer := http.FileServer(http.Dir(distDir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cleaned := filepath.Clean("/" + r.URL.Path)
		target := filepath.Join(distDir, cleaned)
		if info, err := os.Stat(target); err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}
		// Check directory index.html
		if info, err := os.Stat(filepath.Join(target, "index.html")); err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}
		// Fallback to SPA root index.html for non-asset navigation routes.
		indexPath := filepath.Join(distDir, "index.html")
		if _, err := os.Stat(indexPath); err == nil {
			http.ServeFile(w, r, indexPath)
			return
		}
		http.NotFound(w, r)
	})
}
