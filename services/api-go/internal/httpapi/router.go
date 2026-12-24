package httpapi

import (
    "context"
    "encoding/json"
    "net/http"
    "time"

    "github.com/go-chi/chi/v5"
    "github.com/go-chi/chi/v5/middleware"
)

type Pinger interface {
    Ping(context.Context) error
}

func New(pool Pinger) http.Handler {
    router := chi.NewRouter()
    router.Use(middleware.RequestID)
    router.Use(middleware.Recoverer)
    router.Use(middleware.Timeout(10 * time.Second))
    router.Get("/health/live", func(w http.ResponseWriter, _ *http.Request) {
        writeStatus(w, http.StatusOK, "ok")
    })
    router.Get("/health/ready", func(w http.ResponseWriter, r *http.Request) {
        ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
        defer cancel()
        if pool == nil || pool.Ping(ctx) != nil {
            writeStatus(w, http.StatusServiceUnavailable, "unavailable")
            return
        }
        writeStatus(w, http.StatusOK, "ok")
    })
    return router
}

func writeStatus(w http.ResponseWriter, status int, value string) {
    w.Header().Set("Content-Type", "application/json")
    w.Header().Set("Cache-Control", "no-store")
    w.WriteHeader(status)
    _ = json.NewEncoder(w).Encode(map[string]string{"status": value})
}
