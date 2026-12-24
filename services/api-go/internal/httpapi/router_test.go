package httpapi

import (
    "context"
    "errors"
    "net/http/httptest"
    "testing"
)

type fakePinger struct{ err error }
func (p fakePinger) Ping(context.Context) error { return p.err }

func TestHealthRoutes(t *testing.T) {
    tests := []struct { name, path string; pinger Pinger; want int }{
        {"live is independent of database", "/health/live", nil, 200},
        {"ready with database", "/health/ready", fakePinger{}, 200},
        {"ready without database", "/health/ready", nil, 503},
        {"ready on database failure", "/health/ready", fakePinger{err: errors.New("offline")}, 503},
    }
    for _, tc := range tests {
        t.Run(tc.name, func(t *testing.T) {
            response := httptest.NewRecorder()
            New(tc.pinger).ServeHTTP(response, httptest.NewRequest("GET", tc.path, nil))
            if response.Code != tc.want { t.Fatalf("status = %d, want %d", response.Code, tc.want) }
            if got := response.Header().Get("Cache-Control"); got != "no-store" { t.Fatalf("Cache-Control = %q", got) }
        })
    }
}
