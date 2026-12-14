package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"hostdeck/server/internal/app"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/domain/database"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("[hostdeck] 加载配置失败：%v", err)
	}

	mode := "prod"
	if os.Getenv("HOSTDECK_MODE") == "dev" {
		mode = "dev"
	}
	port, err := config.ResolveServerPort(cfg.ProjectRoot, mode)
	if err != nil {
		log.Fatalf("%v", err)
	}

	bindHost := os.Getenv("HOSTDECK_BIND_HOST")
	if bindHost == "" {
		bindHost = "0.0.0.0"
	}
	serveStatic := os.Getenv("HOSTDECK_SERVE_STATIC") != "0"

	// 启动顺序（不可调换）：
	// 1. 维护屏障：有恢复计划时先完成受控恢复——此时还没有任何业务连接；
	// 2. 登记本进程为数据库使用者（登记晚于恢复，否则会挡住自己）；
	// 3. 创建应用与业务连接，最后才启动采样与监听。
	mctx := db.MaintenanceContext{StateDir: cfg.DatabaseBackupStateDir}
	restoreOutcome, restoreErr := db.RunStartupMaintenanceBarrier(
		mctx,
		func() bool { return database.HasPendingRestoreWork(cfg) },
		func() (*database.RestoreOutcome, error) { return database.RunPendingRestore(cfg) },
		30*time.Second,
	)
	if restoreErr != nil {
		log.Fatalf("[hostdeck] 启动数据库恢复失败：%v", restoreErr)
	}
	if restoreOutcome != nil && *restoreOutcome != nil && (*restoreOutcome).Status == "applied" {
		log.Printf("[hostdeck] %s，启动迁移已通过", (*restoreOutcome).Message)
	}

	dbUser, err := db.RegisterDatabaseUser(db.RoleServer, mctx)
	if err != nil {
		log.Fatalf("[hostdeck] %v", err)
	}
	defer dbUser.Unregister()

	application, err := app.New(app.Options{
		Config:             cfg,
		RuntimePort:        port,
		InitializeBusiness: true,
		ServeStatic:        serveStatic,
	})
	if err != nil {
		log.Fatalf("[hostdeck] 初始化应用失败：%v", err)
	}

	addr := fmt.Sprintf("%s:%d", bindHost, port)
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		_ = application.Close()
		log.Fatalf("[hostdeck] 无法监听 %s：%v", addr, err)
	}

	actualPort := listener.Addr().(*net.TCPAddr).Port
	server := &http.Server{
		Handler:           application.Handler(),
		ReadHeaderTimeout: 30 * time.Second,
		// Do not set WriteTimeout: SSE streams and large file downloads/uploads can run indefinitely.
	}

	// Start background samplers once listening succeeds.
	application.StartBackground()
	log.Printf("[hostdeck] 服务已启动：http://127.0.0.1:%d（监听 %s）", actualPort, bindHost)

	errCh := make(chan error, 1)
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-sigCh:
		log.Printf("[hostdeck] 收到 %s，正在停止服务", strings.ToUpper(sig.String()))
	case err := <-errCh:
		if err != nil {
			log.Printf("[hostdeck] HTTP 服务异常退出：%v", err)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = server.Shutdown(shutdownCtx)
	_ = application.Close()
}
