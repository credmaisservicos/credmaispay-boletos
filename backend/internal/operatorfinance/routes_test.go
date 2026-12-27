package operatorfinance

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/golang-jwt/jwt/v5"
)

func TestFinanceDateWindowUsesBrazilCalendar(t *testing.T) {
	location, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal("load Brazil timezone")
	}
	today, monthStart, periodEnd := dateWindow(time.Date(2026, time.December, 27, 1, 0, 0, 0, time.UTC), location, 30)
	if today != "2026-12-26" || monthStart != "2026-12-01" || periodEnd != "2027-01-24" {
		t.Fatalf("window = (%s, %s, %s)", today, monthStart, periodEnd)
	}
}

func TestFinanceSummaryFailsClosedWithoutDatabase(t *testing.T) {
	secret := strings.Repeat("operator-finance-test-", 2)
	verifier, err := auth.NewHS256Verifier(auth.Config{
		Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated",
	}, secret)
	if err != nil {
		t.Fatal("create test verifier")
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated",
		"sub": "123e4567-e89b-12d3-a456-426614174001", "aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign test token")
	}

	handler := NewHandler(nil)
	handler.now = func() time.Time { return time.Date(2026, time.December, 27, 1, 0, 0, 0, time.UTC) }
	request := httptest.NewRequest(http.MethodGet, "/api/operador/financeiro/resumo?periodo=30", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	auth.RequireUser(verifier)(http.HandlerFunc(handler.Get)).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, body = %s, want 503 without a database", recorder.Code, recorder.Body.String())
	}
}

func TestFinanceSummaryRejectsInvalidOrRepeatedPeriod(t *testing.T) {
	secret := strings.Repeat("operator-finance-test-", 2)
	verifier, err := auth.NewHS256Verifier(auth.Config{
		Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated",
	}, secret)
	if err != nil {
		t.Fatal("create test verifier")
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated",
		"sub": "123e4567-e89b-12d3-a456-426614174001", "aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign test token")
	}
	handler := NewHandler(nil)
	for _, target := range []string{
		"/api/operador/financeiro/resumo?periodo=14",
		"/api/operador/financeiro/resumo?periodo=7&periodo=30",
	} {
		t.Run(target, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, target, nil)
			request.Header.Set("Authorization", "Bearer "+token)
			recorder := httptest.NewRecorder()
			auth.RequireUser(verifier)(http.HandlerFunc(handler.Get)).ServeHTTP(recorder, request)
			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("invalid period status = %d, want 400", recorder.Code)
			}
		})
	}
}
