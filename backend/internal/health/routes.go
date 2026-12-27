package health

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

type pinger interface {
	Ping(context.Context) error
}

func Routes(db pinger) http.Handler {
	router := chi.NewRouter()
	router.Get("/healthz", live)
	router.Get("/readyz", ready(db))
	router.Get("/api/ready", apiReady(db))
	return router
}

func live(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func ready(db pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, request *http.Request) {
		if !databaseReady(db, request) {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "not_ready"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
	}
}

func apiReady(db pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, request *http.Request) {
		if !databaseReady(db, request) {
			writeJSON(w, http.StatusServiceUnavailable, map[string]bool{"ready": false})
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ready": true})
	}
}

func databaseReady(db pinger, request *http.Request) bool {
	if db == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(request.Context(), time.Second)
	defer cancel()
	return db.Ping(ctx) == nil
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
