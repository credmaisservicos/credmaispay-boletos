package operatorstoreterms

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

const testRepresentationID = "123e4567-e89b-12d3-a456-426614174001"

type fakeStore struct {
	path string
	err  error
	ids  []string
}

func (s *fakeStore) AuditAndGetPath(_ context.Context, _ auth.AccessToken, _ http.Header, id string) (string, error) {
	s.ids = append(s.ids, id)
	return s.path, s.err
}

type fakeStorage struct {
	path string
	ttl  int
	err  error
}

func (s *fakeStorage) CreateStoreTermsRepresentationSignedURL(_ context.Context, path string, ttl int) (string, error) {
	s.path, s.ttl = path, ttl
	return "https://storage.example.test/signed/proof.pdf?token=opaque", s.err
}

func TestGetSignsOnlyAuditedStoreTermsRepresentation(t *testing.T) {
	store := &fakeStore{path: "stores/store/proof.pdf"}
	storage := &fakeStorage{}
	verifier, token := testVerifierAndToken(t)
	router := chi.NewRouter()
	router.With(auth.RequireUser(verifier)).Get("/api/operador/lojas/poderes/{id}", NewHandler(store, storage).Get)

	request := httptest.NewRequest(http.MethodGet, "/api/operador/lojas/poderes/"+testRepresentationID, nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)

	if response.Code != http.StatusFound || response.Header().Get("Location") != "https://storage.example.test/signed/proof.pdf?token=opaque" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
	if response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("privacy headers = %v", response.Header())
	}
	if storage.path != store.path || storage.ttl != 60 || len(store.ids) != 1 || store.ids[0] != testRepresentationID {
		t.Fatalf("audit/sign inputs = path %q ttl %d IDs %v", storage.path, storage.ttl, store.ids)
	}
}

func TestGetDoesNotSignUnavailableDocuments(t *testing.T) {
	for _, test := range []struct {
		name string
		err  error
		want int
	}{{"not found", ErrNotFound, http.StatusNotFound}, {"database failure", errors.New("database unavailable"), http.StatusNotFound}} {
		t.Run(test.name, func(t *testing.T) {
			store := &fakeStore{err: test.err}
			storage := &fakeStorage{}
			verifier, token := testVerifierAndToken(t)
			router := chi.NewRouter()
			router.With(auth.RequireUser(verifier)).Get("/api/operador/lojas/poderes/{id}", NewHandler(store, storage).Get)
			request := httptest.NewRequest(http.MethodGet, "/api/operador/lojas/poderes/"+testRepresentationID, nil)
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want || storage.path != "" {
				t.Fatalf("response %d, signed path %q; want status %d and no signing", response.Code, storage.path, test.want)
			}
			if response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" {
				t.Fatalf("privacy headers = %v", response.Header())
			}
		})
	}
}

func testVerifierAndToken(t *testing.T) (*auth.Verifier, string) {
	t.Helper()
	key := strings.Repeat("store-terms-test-key-", 2)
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
		t.Fatal("sign token")
	}
	return verifier, token
}
