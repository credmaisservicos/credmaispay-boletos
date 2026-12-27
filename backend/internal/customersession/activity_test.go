package customersession

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeActivityStore struct {
	result string
	err    error
	calls  int
	token  string
	input  ActivityInput
}

func (s *fakeActivityStore) ManageActivity(_ context.Context, token string, input ActivityInput) (string, error) {
	s.calls++
	s.token = token
	s.input = input
	return s.result, s.err
}

func TestManageActivityValidatesAndMapsResults(t *testing.T) {
	token := strings.Repeat("A", 43)
	for _, test := range []struct {
		name, body, result string
		auth               []string
		wantStatus, calls  int
	}{
		{name: "success", auth: []string{"Bearer " + token}, body: `{"event_key":"n-123e4567-e89b-12d3-a456-426614174000","operation":"archive","event_at":"2026-12-27T10:00:00Z"}`, result: "ok", wantStatus: http.StatusOK, calls: 1},
		{name: "invalid operation", auth: []string{"Bearer " + token}, body: `{"event_key":"n-123e4567-e89b-12d3-a456-426614174000","operation":"delete","event_at":"2026-12-27T10:00:00Z"}`, wantStatus: http.StatusBadRequest},
		{name: "oversized key", auth: []string{"Bearer " + token}, body: `{"event_key":"` + strings.Repeat("a", 101) + `","operation":"read","event_at":"2026-12-27T10:00:00Z"}`, wantStatus: http.StatusBadRequest},
		{name: "unknown field", auth: []string{"Bearer " + token}, body: `{"event_key":"n-123e4567-e89b-12d3-a456-426614174000","operation":"read","event_at":"2026-12-27T10:00:00Z","other":true}`, wantStatus: http.StatusBadRequest},
		{name: "missing session", body: `{}`, wantStatus: http.StatusUnauthorized},
		{name: "duplicate session header", auth: []string{"Bearer " + token, "Bearer " + token}, body: `{}`, wantStatus: http.StatusUnauthorized},
	} {
		t.Run(test.name, func(t *testing.T) {
			store := &fakeActivityStore{result: test.result}
			request := httptest.NewRequest(http.MethodPost, "/api/actions/customer/manage-activity", strings.NewReader(test.body))
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			response := httptest.NewRecorder()
			NewActivityHandler(store).Post(response, request)
			if response.Code != test.wantStatus || store.calls != test.calls {
				t.Fatalf("status/calls = %d/%d; want %d/%d", response.Code, store.calls, test.wantStatus, test.calls)
			}
			if test.name == "success" && (store.token != token || store.input.Action != "archive" || !strings.Contains(response.Body.String(), `"result":"ok"`)) {
				t.Fatalf("token/input/response = %q, %#v, %s", store.token, store.input, response.Body.String())
			}
			if response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}
