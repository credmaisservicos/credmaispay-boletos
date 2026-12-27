package reportpresets

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
)

type fakeService struct {
	id    string
	err   error
	calls int
	input Input
}

func (s *fakeService) Manage(_ context.Context, _ auth.AccessToken, _ http.Header, input Input) (string, error) {
	s.calls++
	s.input = input
	return s.id, s.err
}

func TestPostValidatesMapsAndReturnsPreset(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	for _, test := range []struct {
		name, body string
		err        error
		wantStatus int
		wantCalls  int
	}{
		{name: "save", body: `{"operation":"save","title":"AB","definition":{"base":"vendas","de":"","ate":"","loja":"","status":"","c":["id"]}}`, wantStatus: http.StatusOK, wantCalls: 1},
		{name: "delete", body: `{"operation":"delete","id":"123e4567-e89b-12d3-a456-426614174000"}`, wantStatus: http.StatusNoContent, wantCalls: 1},
		{name: "forbidden", body: `{"operation":"delete","id":"123e4567-e89b-12d3-a456-426614174000"}`, err: ErrForbidden, wantStatus: http.StatusForbidden, wantCalls: 1},
		{name: "invalid SQL input", body: `{"operation":"save","title":"ok","definition":{"base":"vendas","de":"","ate":"","loja":"","status":"","c":["id"]}}`, err: ErrInvalid, wantStatus: http.StatusBadRequest, wantCalls: 1},
		{name: "unknown field", body: `{"operation":"delete","id":"123e4567-e89b-12d3-a456-426614174000","other":true}`, wantStatus: http.StatusBadRequest},
		{name: "trailing JSON", body: `{"operation":"delete","id":"123e4567-e89b-12d3-a456-426614174000"}{}`, wantStatus: http.StatusBadRequest},
		{name: "incomplete save", body: `{"operation":"save","title":"Valid","definition":{}}`, wantStatus: http.StatusBadRequest},
	} {
		t.Run(test.name, func(t *testing.T) {
			service := &fakeService{id: "123e4567-e89b-12d3-a456-426614174001", err: test.err}
			router := chi.NewRouter()
			router.With(auth.RequireUser(verifier)).Post("/api/actions/operator/report-presets", NewHandler(service).Post)
			request := httptest.NewRequest(http.MethodPost, "/api/actions/operator/report-presets", strings.NewReader(test.body))
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.wantStatus || service.calls != test.wantCalls {
				t.Fatalf("response/calls = %d/%d; want %d/%d", response.Code, service.calls, test.wantStatus, test.wantCalls)
			}
			if test.name == "save" && (!strings.Contains(response.Body.String(), `"id":"123e4567-e89b-12d3-a456-426614174001"`) || service.input.Title != "AB") {
				t.Fatalf("save response/input = %s / %#v", response.Body.String(), service.input)
			}
		})
	}
}

func TestInputValidatesOperationsTitlesAndDefinition(t *testing.T) {
	valid := Input{Operation: "save", Title: "Model", Definition: []byte(`{"base":"vendas","de":"","ate":"","loja":"","status":"","c":["id"]}`)}
	if !valid.valid() {
		t.Fatal("valid save rejected")
	}
	for _, input := range []Input{
		{Operation: "save", Title: " ", Definition: []byte(`{"base":"vendas","de":"","ate":"","loja":"","status":"","c":["id"]}`)},
		{Operation: "save", Title: strings.Repeat("a", 81), Definition: []byte(`{"base":"vendas","de":"","ate":"","loja":"","status":"","c":["id"]}`)},
		{Operation: "save", Title: "Model", Definition: []byte(`null`)},
		{Operation: "save", Title: "Model", Definition: []byte(`{}`)},
		{Operation: "rename", ID: "not-a-uuid", Title: "Model"},
		{Operation: "delete", ID: "123e4567-e89b-12d3-a456-426614174000", Title: "unexpected"},
	} {
		if input.valid() {
			t.Fatalf("invalid input accepted: %#v", input)
		}
	}
}

func testVerifierAndToken(t *testing.T) (*auth.Verifier, string) {
	t.Helper()
	key := strings.Repeat("report-preset-test-key-", 2)
	config := auth.Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}
	verifier, err := auth.NewHS256Verifier(config, key)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": config.Issuer, "aud": config.Audience, "sub": "123e4567-e89b-12d3-a456-426614174000",
		"role": "authenticated", "aal": "aal2", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
	}).SignedString([]byte(key))
	if err != nil {
		t.Fatal(err)
	}
	return verifier, token
}
