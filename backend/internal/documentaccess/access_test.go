package documentaccess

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

const testDocumentID = "123e4567-e89b-12d3-a456-426614174001"

type fakeStore struct {
	document Document
	err      error
	calls    int
	id       string
}

func (s *fakeStore) ReadAndAudit(_ context.Context, _ auth.AccessToken, _ http.Header, id string) (Document, error) {
	s.calls++
	s.id = id
	return s.document, s.err
}

type fakeStorage struct {
	path string
	ttl  int
	err  error
}

func (s *fakeStorage) CreateSignedURL(_ context.Context, path string, ttl int) (string, error) {
	s.path, s.ttl = path, ttl
	return "https://storage.example.test/signed/credit.pdf?token=opaque", s.err
}

func TestGetSignsOnlyReadableAuditedCreditDocuments(t *testing.T) {
	store := &fakeStore{document: Document{ObjectPath: "store/application/credit.pdf", Type: "bank_statement"}}
	storage := &fakeStorage{}
	verifier, token := testVerifierAndToken(t)
	router := chi.NewRouter()
	router.With(auth.RequireUser(verifier)).Get("/api/documentos/{id}", NewHandler(store, storage).Get)
	request := httptest.NewRequest(http.MethodGet, "/api/documentos/"+testDocumentID, nil)
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("x-active-store", "223e4567-e89b-12d3-a456-426614174000")
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)

	if response.Code != http.StatusFound || response.Header().Get("Location") != "https://storage.example.test/signed/credit.pdf?token=opaque" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
	if response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("privacy headers = %v", response.Header())
	}
	if store.calls != 1 || store.id != testDocumentID || storage.path != store.document.ObjectPath || storage.ttl != 60 {
		t.Fatalf("read/audit/sign inputs = store %#v, storage %#v", store, storage)
	}
}

func TestGetPreservesNotFoundGoneAndAuditFailure(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	for _, test := range []struct {
		name  string
		id    string
		doc   Document
		err   error
		want  int
		signs bool
	}{{"invalid id", "not-an-id", Document{}, nil, http.StatusNotFound, false}, {"hidden prescription", testDocumentID, Document{}, ErrNotFound, http.StatusNotFound, false}, {"removed document", testDocumentID, Document{}, ErrGone, http.StatusGone, false}, {"audit failure", testDocumentID, Document{}, errors.New("audit unavailable"), http.StatusServiceUnavailable, false}, {"available document", testDocumentID, Document{ObjectPath: "store/application/file.pdf", Type: "identity"}, nil, http.StatusFound, true}} {
		t.Run(test.name, func(t *testing.T) {
			store := &fakeStore{document: test.doc, err: test.err}
			storage := &fakeStorage{}
			router := chi.NewRouter()
			router.With(auth.RequireUser(verifier)).Get("/api/documentos/{id}", NewHandler(store, storage).Get)
			request := httptest.NewRequest(http.MethodGet, "/api/documentos/"+test.id, nil)
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want || (storage.path != "") != test.signs {
				t.Fatalf("response = %d, signed path %q; want %d, signed %t", response.Code, storage.path, test.want, test.signs)
			}
			if test.want == http.StatusGone && response.Header().Get("Cache-Control") != "no-store, private" {
				t.Fatalf("gone response cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}

func TestGetReportsUnavailableWhenDependenciesAreMissing(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	router := chi.NewRouter()
	router.With(auth.RequireUser(verifier)).Get("/api/documentos/{id}", NewHandler(nil, nil).Get)
	request := httptest.NewRequest(http.MethodGet, "/api/documentos/"+testDocumentID, nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("response = %d, want %d", response.Code, http.StatusServiceUnavailable)
	}
}

func testVerifierAndToken(t *testing.T) (*auth.Verifier, string) {
	t.Helper()
	key := strings.Repeat("document-access-test-key-", 2)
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
