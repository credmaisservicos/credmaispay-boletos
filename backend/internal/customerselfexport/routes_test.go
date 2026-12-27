package customerselfexport

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSelfExportRequiresOneCustomerBearer(t *testing.T) {
	handler := NewHandler(nil)
	for _, test := range []struct {
		name   string
		auth   []string
		status int
	}{
		{name: "missing token", status: http.StatusUnauthorized},
		{name: "invalid token", auth: []string{"Bearer invalid"}, status: http.StatusUnauthorized},
		{name: "duplicate token", auth: []string{"Bearer " + strings.Repeat("A", 43), "Bearer " + strings.Repeat("A", 43)}, status: http.StatusUnauthorized},
		{name: "valid token with unavailable pool", auth: []string{"Bearer " + strings.Repeat("A", 43)}, status: http.StatusServiceUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, "/api/cliente/meus-dados", nil)
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			recorder := httptest.NewRecorder()
			handler.Get(recorder, request)
			if recorder.Code != test.status {
				t.Fatalf("status = %d, want %d", recorder.Code, test.status)
			}
			if test.status == http.StatusUnauthorized && recorder.Body.String() != "Entre no app para baixar seus dados." {
				t.Fatalf("unauthorized body = %q", recorder.Body.String())
			}
		})
	}
}
