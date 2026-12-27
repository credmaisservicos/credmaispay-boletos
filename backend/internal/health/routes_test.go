package health

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakePinger struct{ err error }

func (p fakePinger) Ping(context.Context) error { return p.err }

func TestHealthRoutes(t *testing.T) {
	tests := []struct {
		name       string
		path       string
		db         pinger
		wantStatus int
		wantBody   string
	}{
		{name: "live", path: "/healthz", wantStatus: http.StatusOK, wantBody: `{"status":"ok"}`},
		{name: "ready", path: "/readyz", db: fakePinger{}, wantStatus: http.StatusOK, wantBody: `{"status":"ready"}`},
		{name: "database unavailable", path: "/readyz", db: fakePinger{err: errors.New("offline")}, wantStatus: http.StatusServiceUnavailable, wantBody: `{"status":"not_ready"}`},
		{name: "database missing", path: "/readyz", wantStatus: http.StatusServiceUnavailable, wantBody: `{"status":"not_ready"}`},
		{name: "app ready", path: "/api/ready", db: fakePinger{}, wantStatus: http.StatusOK, wantBody: `{"ready":true}`},
		{name: "app database unavailable", path: "/api/ready", db: fakePinger{err: errors.New("offline")}, wantStatus: http.StatusServiceUnavailable, wantBody: `{"ready":false}`},
		{name: "app database missing", path: "/api/ready", wantStatus: http.StatusServiceUnavailable, wantBody: `{"ready":false}`},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, test.path, nil)
			response := httptest.NewRecorder()

			Routes(test.db).ServeHTTP(response, request)

			if response.Code != test.wantStatus {
				t.Fatalf("status = %d, want %d", response.Code, test.wantStatus)
			}
			if got := strings.TrimSpace(response.Body.String()); got != test.wantBody {
				t.Fatalf("body = %q, want %q", got, test.wantBody)
			}
			if got := response.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("Cache-Control = %q, want no-store", got)
			}
		})
	}
}
