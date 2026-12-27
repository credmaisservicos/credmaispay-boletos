package notificationactions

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

type fakeStore struct {
	err          error
	calls        int
	manageErr    error
	manageCalls  int
	ids          []string
	operation    string
}

func (s *fakeStore) MarkAllRead(context.Context, auth.AccessToken, http.Header) error {
	s.calls++
	return s.err
}

func (s *fakeStore) ManageSelected(_ context.Context, _ auth.AccessToken, _ http.Header, ids []string, operation string) error {
	s.manageCalls++
	s.ids = append([]string(nil), ids...)
	s.operation = operation
	return s.manageErr
}

func TestPostMarksNotificationsReadAndMapsFailures(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	for _, test := range []struct {
		name string
		err  error
		want int
	}{{"success", nil, http.StatusNoContent}, {"forbidden", ErrForbidden, http.StatusForbidden}, {"database unavailable", errors.New("database unavailable"), http.StatusServiceUnavailable}} {
		t.Run(test.name, func(t *testing.T) {
			store := &fakeStore{err: test.err}
			router := chi.NewRouter()
			router.With(auth.RequireUser(verifier)).Post("/api/actions/notifications/read-all", NewHandler(store).Post)
			request := httptest.NewRequest(http.MethodPost, "/api/actions/notifications/read-all", nil)
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want || store.calls != 1 {
				t.Fatalf("response = %d, calls = %d; want %d, 1", response.Code, store.calls, test.want)
			}
			if test.want != http.StatusNoContent && response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("failure cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}

func TestPostRejectsMissingStore(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	router := chi.NewRouter()
	router.With(auth.RequireUser(verifier)).Post("/api/actions/notifications/read-all", NewHandler(nil).Post)
	request := httptest.NewRequest(http.MethodPost, "/api/actions/notifications/read-all", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("response = %d, want %d", response.Code, http.StatusServiceUnavailable)
	}
}

func TestPostRejectsMissingPrincipal(t *testing.T) {
	response := httptest.NewRecorder()
	NewHandler(&fakeStore{}).Post(response, httptest.NewRequest(http.MethodPost, "/api/actions/notifications/read-all", nil))
	if response.Code != http.StatusForbidden {
		t.Fatalf("response = %d, want %d", response.Code, http.StatusForbidden)
	}
}

func TestManageSelectedValidatesAndMapsResults(t *testing.T) {
	verifier, token := testVerifierAndToken(t)
	for _, test := range []struct {
		name string
		body string
		err  error
		want int
		calls int
		}{{"success", `{"ids":["123e4567-e89b-12d3-a456-426614174000","123e4567-e89b-12d3-a456-426614174000"],"operation":"archive"}`, nil, http.StatusNoContent, 1},
		{"invalid operation", `{"ids":["123e4567-e89b-12d3-a456-426614174000"],"operation":"delete"}`, nil, http.StatusBadRequest, 0},
		{"forbidden", `{"ids":["123e4567-e89b-12d3-a456-426614174000"],"operation":"read"}`, ErrForbidden, http.StatusForbidden, 1},
		{"database unavailable", `{"ids":["123e4567-e89b-12d3-a456-426614174000"],"operation":"read"}`, errors.New("database unavailable"), http.StatusServiceUnavailable, 1}} {
		t.Run(test.name, func(t *testing.T) {
			store := &fakeStore{manageErr: test.err}
			router := chi.NewRouter()
			router.With(auth.RequireUser(verifier)).Post("/api/actions/notifications/manage-selection", NewHandler(store).ManageSelected)
			request := httptest.NewRequest(http.MethodPost, "/api/actions/notifications/manage-selection", strings.NewReader(test.body))
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != test.want || store.manageCalls != test.calls {
				t.Fatalf("response = %d, calls = %d; want %d, %d", response.Code, store.manageCalls, test.want, test.calls)
			}
			if test.name == "success" && (store.operation != "archive" || len(store.ids) != 1 || store.ids[0] != "123e4567-e89b-12d3-a456-426614174000") {
				t.Fatalf("normalized selection = %#v, %q", store.ids, store.operation)
			}
		})
	}
}

func TestNormalizeSelectionDeduplicatesUUIDCaseVariantsLikePostgres(t *testing.T) {
	ids, ok := normalizeSelection([]string{
		"123e4567-e89b-12d3-a456-426614174000",
		"123E4567-E89B-12D3-A456-426614174000",
	}, "read")
	if !ok || len(ids) != 1 || ids[0] != "123e4567-e89b-12d3-a456-426614174000" {
		t.Fatalf("normalizeSelection() = %#v, %v; want one canonical UUID", ids, ok)
	}
}

func testVerifierAndToken(t *testing.T) (*auth.Verifier, string) {
	t.Helper()
	key := strings.Repeat("notification-action-test-key-", 2)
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
