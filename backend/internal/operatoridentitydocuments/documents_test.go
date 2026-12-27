package operatoridentitydocuments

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

const testCaptureID = "123e4567-e89b-12d3-a456-426614174001"

type fakeStore struct {
	path      string
	err       error
	calls     int
	requestID string
	artifact  string
}

func (s *fakeStore) AuthorizeAndAudit(_ context.Context, _ auth.AccessToken, _ http.Header, id, artifact string) (string, error) {
	s.calls++
	s.requestID, s.artifact = id, artifact
	return s.path, s.err
}

type fakeStorage struct {
	path string
	ttl  int
	err  error
}

func (s *fakeStorage) CreateContractIdentitySignedURL(_ context.Context, path string, ttl int) (string, error) {
	s.path, s.ttl = path, ttl
	return "https://storage.example.test/signed/document.jpg?download=&token=opaque", s.err
}

func TestGetSignsOnlyAuthorizedAuditedContractIdentityArtifact(t *testing.T) {
	store := &fakeStore{path: testCaptureID + "/document"}
	storage := &fakeStorage{}
	verifier, token := testVerifierAndToken(t)
	router := chi.NewRouter()
	router.With(auth.RequireUser(verifier)).Get("/api/operador/identidade/{id}/{artifact}", NewHandler(store, storage).Get)

	request := httptest.NewRequest(http.MethodGet, "/api/operador/identidade/"+testCaptureID+"/document", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)

	if response.Code != http.StatusFound || response.Header().Get("Location") != "https://storage.example.test/signed/document.jpg?download=&token=opaque" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
	if response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("privacy headers = %v", response.Header())
	}
	if store.calls != 1 || store.requestID != testCaptureID || store.artifact != "document" || storage.path != store.path || storage.ttl != 60 {
		t.Fatalf("authorization/sign inputs = store %#v, storage %#v", store, storage)
	}
}

func TestGetRejectsInvalidArtifactBeforeAuthorizationAndMapsAccessErrors(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	for _, test := range []struct {
		name     string
		id       string
		namePart string
		storeErr error
		want     int
		calls    int
	}{{"invalid uuid", "not-a-uuid", "document", nil, http.StatusNotFound, 0}, {"unknown artifact", testCaptureID, "document-front", nil, http.StatusNotFound, 0}, {"forbidden", testCaptureID, "document", ErrForbidden, http.StatusForbidden, 1}, {"not found", testCaptureID, "document-back", ErrNotFound, http.StatusNotFound, 1}, {"database failure", testCaptureID, "document", errors.New("database unavailable"), http.StatusServiceUnavailable, 1}} {
		t.Run(test.name, func(t *testing.T) {
			store := &fakeStore{path: testCaptureID + "/" + test.namePart, err: test.storeErr}
			storage := &fakeStorage{}
			router := chi.NewRouter()
			router.With(auth.RequireUser(verifier)).Get("/api/operador/identidade/{id}/{artifact}", NewHandler(store, storage).Get)
			request := httptest.NewRequest(http.MethodGet, "/api/operador/identidade/"+test.id+"/"+test.namePart, nil)
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want || store.calls != test.calls || storage.path != "" {
				t.Fatalf("response %d, store calls %d, signed path %q; want %d, %d, empty", response.Code, store.calls, storage.path, test.want, test.calls)
			}
			if response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" {
				t.Fatalf("privacy headers = %v", response.Header())
			}
		})
	}
}

func TestGetReportsUnavailableWhenDependenciesAreMissing(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	router := chi.NewRouter()
	router.With(auth.RequireUser(verifier)).Get("/api/operador/identidade/{id}/{artifact}", NewHandler(nil, nil).Get)
	request := httptest.NewRequest(http.MethodGet, "/api/operador/identidade/"+testCaptureID+"/document", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("response = %d, want %d", response.Code, http.StatusServiceUnavailable)
	}
}

func testVerifierAndToken(t *testing.T) (*auth.Verifier, string) {
	t.Helper()
	key := strings.Repeat("contract-identity-test-key-", 2)
	config := auth.Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}
	verifier, err := auth.NewHS256Verifier(config, key)
	if err != nil {
		t.Fatal("create verifier")
	}
	now := time.Now()
	claims := jwt.MapClaims{
		"iss": config.Issuer, "aud": config.Audience, "sub": "123e4567-e89b-12d3-a456-426614174000",
		"role": "authenticated", "aal": "aal2", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(key))
	if err != nil {
		t.Fatal("sign test token")
	}
	return verifier, token
}
