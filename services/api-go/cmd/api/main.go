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

    "github.com/credmaisservicos/credmaispay-boletos/services/api-go/internal/db"
    "github.com/credmaisservicos/credmaispay-boletos/services/api-go/internal/httpapi"
)

func main() {
    logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
    ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
    defer stop()
    startupCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
    pool, err := db.Open(startupCtx, os.Getenv("DATABASE_URL"))
    cancel()
    if err != nil {
        logger.Error("database startup check failed", "error", err)
        os.Exit(1)
    }
    defer pool.Close()

    addr := os.Getenv("LISTEN_ADDR")
    if addr == "" { addr = ":8080" }
    server := &http.Server{
        Addr: addr,
        Handler: httpapi.New(pool),
        ReadHeaderTimeout: 5*time.Second,
        IdleTimeout: 60*time.Second,
    }
    done := make(chan error, 1)
    go func() { done <- server.ListenAndServe() }()
    logger.Info("Go API listening", "addr", addr)
    select {
    case err := <-done:
        if err != nil && !errors.Is(err, http.ErrServerClosed) { logger.Error("HTTP server stopped", "error", err); os.Exit(1) }
    case <-ctx.Done():
        shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
        defer cancel()
        if err := server.Shutdown(shutdownCtx); err != nil { logger.Error("HTTP shutdown failed", "error", err) }
        if err := <-done; err != nil && !errors.Is(err, http.ErrServerClosed) { logger.Error("HTTP server stopped", "error", err) }
    }
}
