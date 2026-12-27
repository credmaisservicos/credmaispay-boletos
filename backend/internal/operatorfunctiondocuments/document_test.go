package operatorfunctiondocuments

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
)

const testDocumentID = "123e4567-e89b-12d3-a456-426614174000"

type fakeStore struct {
	path string
	err  error
}

func (s fakeStore) AuthorizeAndAudit(context.Context, auth.AccessToken, http.Header, string) (string, error) {
	return s.path, s.err
}

type fakeStorage struct {
	path string
	ttl  int
	err  error
}

func (s *fakeStorage) CreateApplicationDocumentSignedURL(_ context.Context, path string, ttl int) (string, error) {
	s.path, s.ttl = path, ttl
	return "https://storage.example.test/signed/audit.pdf?token=opaque", s.err
}

func TestGetAuditsBeforeSigningApplicationDocument(t *testing.T) {
	store := fakeStore{path: "applications/app/document.pdf"}
	storage := &fakeStorage{}
	router := chi.NewRouter()
	verifier, token := verifierAndToken(t)
	router.With(auth.RequireUser(verifier)).Get("/api/operador/auditoria/documento/{id}", NewHandler(store, storage).Get)
	request := httptest.NewRequest(http.MethodGet, "/api/operador/auditoria/documento/"+testDocumentID, nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusFound || response.Header().Get("Location") != "https://storage.example.test/signed/audit.pdf?token=opaque" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
	if storage.path != store.path || storage.ttl != 60 || response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("signing and response headers: path=%q ttl=%d headers=%v", storage.path, storage.ttl, response.Header())
	}
}

func TestGetDoesNotSignWithoutAuthorizedAuditedPath(t *testing.T) {
	for _, test := range []struct {
		name string
		path string
		err  error
		want int
	}{
		{name: "denied", err: ErrForbidden, want: http.StatusForbidden},
		{name: "missing", want: http.StatusNotFound},
		{name: "database failure", err: errors.New("database unavailable"), want: http.StatusServiceUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			storage := &fakeStorage{}
			router := chi.NewRouter()
			verifier, token := verifierAndToken(t)
			router.With(auth.RequireUser(verifier)).Get("/api/operador/auditoria/documento/{id}", NewHandler(fakeStore{path: test.path, err: test.err}, storage).Get)
			request := httptest.NewRequest(http.MethodGet, "/api/operador/auditoria/documento/"+testDocumentID, nil)
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want || storage.path != "" {
				t.Fatalf("response=%d signed path=%q; want status %d and no signing", response.Code, storage.path, test.want)
			}
		})
	}
}

func verifierAndToken(t *testing.T) (*auth.Verifier, string) {
	t.Helper()
	secret := strings.Repeat("operator-function-document-test-", 2)
	config := auth.Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}
	verifier, err := auth.NewHS256Verifier(config, secret)
	if err != nil {
		t.Fatal("create verifier")
	}
	claims := jwt.MapClaims{
		"iss": config.Issuer, "aud": config.Audience, "sub": testDocumentID, "role": "authenticated",
		"aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(), "iat": time.Now().Unix(),
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign test token")
	}
	return verifier, token
}
