package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/tuxi/openprojects/objc-server/internal/config"
	"github.com/tuxi/openprojects/objc-server/internal/httpapi"
	"github.com/tuxi/openprojects/objc-server/internal/identity"
	"github.com/tuxi/openprojects/objc-server/internal/migration"
	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
	"github.com/tuxi/openprojects/objc-server/internal/storage"
	"github.com/tuxi/openprojects/objc-server/migrations"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg := config.Load()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("connect database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := migration.Run(ctx, pool, migrations.Files); err != nil {
		log.Error("migrate", "err", err)
		os.Exit(1)
	}

	if err := identity.EnsureAdmin(ctx, pool, cfg.AdminEmail, cfg.AdminPassword, cfg.AdminName); err != nil {
		log.Error("ensure admin", "err", err)
		os.Exit(1)
	}

	var store httpapi.ObjectStore
	if cfg.Storage.Enabled() {
		sc, err := storage.New(ctx, cfg.Storage)
		if err != nil {
			log.Error("storage init failed; downloads disabled", "err", err)
		} else {
			if err := sc.EnableVersioning(ctx); err != nil {
				// 没有版本控制就无法固定 versionId，下载会一律失败（fail closed）
				log.Error("enable bucket versioning failed", "err", err)
			}
			store = sc
			log.Info("storage ready", "bucket", cfg.Storage.Bucket, "endpoint", cfg.Storage.Endpoint)
		}
	} else {
		log.Warn("object storage not configured; /api/v1/downloads will return 503")
	}

	rt := &httpapi.Router{Pool: pool, Cfg: cfg, Log: log, Store: store}
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           rt.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Info("server listening", "addr", cfg.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("listen", "err", err)
			os.Exit(1)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShutdown()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Error("shutdown", "err", err)
	}
	log.Info("server stopped")
}
