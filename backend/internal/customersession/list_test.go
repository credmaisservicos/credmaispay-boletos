package customersession

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeSessionListStore struct {
	sessions json.RawMessage
	err      error
	calls    int
	token    string
}

func (s *fakeSessionListStore) CustomerSessions(_ context.Context, token string) (json.RawMessage, error) {
	s.calls++
	s.token = token
	return s.sessions, s.err
}

func TestCustomerSessionListRequiresSessionAndReturnsPrivateJSON(t *testing.T) {
	token := strings.Repeat("A", 43)
	for _, test := range []struct {
		name       string
		auth       []string
		store      *fakeSessionListStore
		wantStatus int
		wantBody   string
		wantCalls  int
	}{
		{name: "success", auth: []string{"Bearer " + token}, store: &fakeSessionListStore{sessions: []byte(`[{"id":"session"}]`)}, wantStatus: http.StatusOK, wantBody: `[{"id":"session"}]`, wantCalls: 1},
		{name: "no active sessions", auth: []string{"Bearer " + token}, store: &fakeSessionListStore{sessions: []byte(`null`)}, wantStatus: http.StatusOK, wantBody: `null`, wantCalls: 1},
		{name: "missing session", store: &fakeSessionListStore{}, wantStatus: http.StatusUnauthorized},
		{name: "duplicate session header", auth: []string{"Bearer " + token, "Bearer " + token}, store: &fakeSessionListStore{}, wantStatus: http.StatusUnauthorized},
		{name: "database unavailable", auth: []string{"Bearer " + token}, store: &fakeSessionListStore{err: errors.New("unavailable")}, wantStatus: http.StatusServiceUnavailable, wantCalls: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/api/actions/customer/session-list", nil)
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			response := httptest.NewRecorder()
			NewSessionListHandler(test.store).Post(response, request)
			if response.Code != test.wantStatus || test.store.calls != test.wantCalls {
				t.Fatalf("status/calls = %d/%d; want %d/%d", response.Code, test.store.calls, test.wantStatus, test.wantCalls)
			}
			if test.wantBody != "" && strings.TrimSpace(response.Body.String()) != test.wantBody {
				t.Fatalf("body = %q; want %q", response.Body.String(), test.wantBody)
			}
			if test.name == "success" && test.store.token != token {
				t.Fatalf("token = %q; want bearer token", test.store.token)
			}
			if response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}
