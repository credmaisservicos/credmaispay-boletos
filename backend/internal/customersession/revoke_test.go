package customersession

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeSessionRevoker struct {
	result string
	err    error
	calls  int
	token  string
	id     string
}

func (s *fakeSessionRevoker) RevokeCustomerSession(_ context.Context, token, id string) (string, error) {
	s.calls++
	s.token = token
	s.id = id
	return s.result, s.err
}

func TestRevokeCustomerSessionValidatesSessionAndTarget(t *testing.T) {
	token := strings.Repeat("A", 43)
	id := "123e4567-e89b-12d3-a456-426614174000"
	for _, test := range []struct {
		name       string
		auth       []string
		body       string
		store      SessionRevoker
		wantStatus int
		wantCalls  int
	}{
		{name: "success", auth: []string{"Bearer " + token}, body: `{"id":"` + id + `"}`, store: &fakeSessionRevoker{result: "ok"}, wantStatus: http.StatusOK, wantCalls: 1},
		{name: "invalid target", auth: []string{"Bearer " + token}, body: `{"id":"not-a-uuid"}`, store: &fakeSessionRevoker{}, wantStatus: http.StatusBadRequest},
		{name: "unknown field", auth: []string{"Bearer " + token}, body: `{"id":"` + id + `","other":true}`, store: &fakeSessionRevoker{}, wantStatus: http.StatusBadRequest},
		{name: "missing session", body: `{}`, store: &fakeSessionRevoker{}, wantStatus: http.StatusUnauthorized},
		{name: "duplicate session header", auth: []string{"Bearer " + token, "Bearer " + token}, body: `{}`, store: &fakeSessionRevoker{}, wantStatus: http.StatusUnauthorized},
		{name: "database unavailable", auth: []string{"Bearer " + token}, body: `{"id":"` + id + `"}`, wantStatus: http.StatusServiceUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/api/actions/customer/revoke-session", strings.NewReader(test.body))
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			response := httptest.NewRecorder()
			NewRevokeSessionHandler(test.store).Post(response, request)
			calls := 0
			if store, ok := test.store.(*fakeSessionRevoker); ok {
				calls = store.calls
				if test.name == "success" && (store.token != token || store.id != id) {
					t.Fatalf("token/id = %q/%q", store.token, store.id)
				}
			}
			if response.Code != test.wantStatus || calls != test.wantCalls {
				t.Fatalf("status/calls = %d/%d; want %d/%d", response.Code, calls, test.wantStatus, test.wantCalls)
			}
			if response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}
