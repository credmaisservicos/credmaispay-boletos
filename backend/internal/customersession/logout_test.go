package customersession

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLogoutRejectsInvalidTokensBeforeDatabase(t *testing.T) {
	for _, test := range []struct {
		name string
		auth []string
		want int
	}{
		{name: "missing", want: http.StatusUnauthorized},
		{name: "malformed", auth: []string{"Bearer invalid"}, want: http.StatusUnauthorized},
		{name: "duplicate", auth: []string{"Bearer " + strings.Repeat("A", 43), "Bearer " + strings.Repeat("A", 43)}, want: http.StatusUnauthorized},
		{name: "valid without database", auth: []string{"Bearer " + strings.Repeat("A", 43)}, want: http.StatusServiceUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/api/cliente/sair", nil)
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			response := httptest.NewRecorder()
			NewHandler(nil).Logout(response, request)
			if response.Code != test.want {
				t.Fatalf("status = %d, want %d", response.Code, test.want)
			}
			if response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}
