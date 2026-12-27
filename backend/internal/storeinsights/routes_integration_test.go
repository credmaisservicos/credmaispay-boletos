package storeinsights

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestHomeInsightsAgainstDisposablePostgres(t *testing.T) {
	adminURL := os.Getenv("GO_BACKEND_SCOPE_ADMIN_URL")
	appURL := os.Getenv("GO_BACKEND_SCOPE_TEST_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("requires disposable GO_BACKEND_SCOPE_ADMIN_URL and GO_BACKEND_SCOPE_TEST_URL databases")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	adminPool, err := pgxpool.New(ctx, adminURL)
	if err != nil {
		t.Fatal("open disposable admin connection")
	}
	t.Cleanup(adminPool.Close)
	appConfig, err := pgxpool.ParseConfig(appURL)
	if err != nil {
		t.Fatal("parse disposable application connection")
	}
	appConfig.MaxConns = 1
	appPool, err := pgxpool.NewWithConfig(ctx, appConfig)
	if err != nil {
		t.Fatal("open disposable application connection")
	}
	t.Cleanup(appPool.Close)

	setup := []string{
		`create role authenticated nologin noinherit nobypassrls`,
		`create role go_scope_test login noinherit nobypassrls`,
		`grant authenticated to go_scope_test`,
		`create schema private`,
		`create function private.current_store_id() returns uuid language sql stable as $$ select nullif(current_setting('request.headers', true)::jsonb ->> 'x-active-store', '')::uuid $$`,
		`create function private.store_can(p_capability text) returns boolean language sql stable as $$ select private.current_store_id() is not null and p_capability in ('clientes_ler', 'vender') $$`,
		`create function public.store_billing_block(p_store_id uuid) returns boolean language sql stable as $$ select false $$`,
		`create function public.store_access_terms_required() returns boolean language plpgsql stable as $$ begin if current_setting('request.jwt.claim.sub', true) = '123e4567-e89b-12d3-a456-426614174003' then raise exception 'terms source unavailable'; end if; return coalesce(current_setting('request.jwt.claim.sub', true) <> '123e4567-e89b-12d3-a456-426614174001', false); end; $$`,
		`create function public.store_benchmarks() returns jsonb language sql stable as $$ select '{"month_to_date_cents":12345,"last_month_same_day_cents":10000}'::jsonb $$`,
		`create function public.store_customer_list(uuid, text, text, text, bigint, integer, integer, text) returns table (total_count bigint) language sql stable as $$ select 4::bigint $$`,
		`create function public.store_repurchase_candidates() returns table (customer_id uuid) language sql stable as $$ values ('323e4567-e89b-12d3-a456-426614174001'::uuid), ('323e4567-e89b-12d3-a456-426614174002'::uuid) $$`,
		`grant usage on schema private to authenticated`,
		`grant execute on function private.current_store_id(), private.store_can(text), public.store_billing_block(uuid), public.store_access_terms_required(), public.store_benchmarks(), public.store_customer_list(uuid,text,text,text,bigint,integer,integer,text), public.store_repurchase_candidates() to authenticated`,
	}
	for _, statement := range setup {
		if _, err := adminPool.Exec(ctx, statement); err != nil {
			t.Fatalf("prepare disposable insights fixture: %v", err)
		}
	}
	t.Cleanup(func() {
		cleanup := []string{
			`drop function public.store_customer_list(uuid,text,text,text,bigint,integer,integer,text)`,
			`drop function public.store_repurchase_candidates()`,
			`drop function public.store_benchmarks()`,
			`drop function public.store_access_terms_required()`,
			`drop function public.store_billing_block(uuid)`,
			`drop schema private cascade`,
			`drop owned by go_scope_test`,
			`drop role go_scope_test`,
			`drop role authenticated`,
		}
		for _, statement := range cleanup {
			_, _ = adminPool.Exec(context.Background(), statement)
		}
	})

	secret := strings.Repeat("test-only-secret-", 3)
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
	request := httptest.NewRequest(http.MethodGet, "/api/loja/home-insights", nil)
	request.Header.Set("x-active-store", "223e4567-e89b-12d3-a456-426614174000")
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	auth.RequireUser(verifier)(http.HandlerFunc(NewHandler(appPool).Get)).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
	if recorder.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("Cache-Control = %q", recorder.Header().Get("Cache-Control"))
	}
	var got response
	if err := json.Unmarshal(recorder.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if !got.CanSell || got.MonthToDateCents == nil || *got.MonthToDateCents != 12345 || got.LastMonthSameDayCents == nil || *got.LastMonthSameDayCents != 10000 || got.BirthdayCount == nil || *got.BirthdayCount != 4 || got.RepurchaseCount == nil || *got.RepurchaseCount != 2 {
		t.Fatalf("unexpected insights response: %+v", got)
	}

	request = httptest.NewRequest(http.MethodGet, "/api/loja/home-insights", nil)
	request.Header.Set("x-active-store", "223e4567-e89b-12d3-a456-426614174000")
	token, err = jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated",
		"sub": "123e4567-e89b-12d3-a456-426614174002", "aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign token for pending terms")
	}
	request.Header.Set("Authorization", "Bearer "+token)
	recorder = httptest.NewRecorder()
	auth.RequireUser(verifier)(http.HandlerFunc(NewHandler(appPool).Get)).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("pending terms status = %d, want %d", recorder.Code, http.StatusForbidden)
	}

	request = httptest.NewRequest(http.MethodGet, "/api/loja/home-insights", nil)
	request.Header.Set("x-active-store", "223e4567-e89b-12d3-a456-426614174000")
	token, err = jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated",
		"sub": "123e4567-e89b-12d3-a456-426614174003", "aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign token for unavailable terms")
	}
	request.Header.Set("Authorization", "Bearer "+token)
	recorder = httptest.NewRecorder()
	auth.RequireUser(verifier)(http.HandlerFunc(NewHandler(appPool).Get)).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("terms lookup error status = %d, want %d", recorder.Code, http.StatusServiceUnavailable)
	}
}
