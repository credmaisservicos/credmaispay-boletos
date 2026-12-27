package database

import (
	"context"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestBeginAuthenticatedIsolatesClaimsOnReusedConnection(t *testing.T) {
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
		`create schema auth`,
		`create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$`,
		`create schema scope_test`,
		`create table scope_test.records (owner_id uuid not null, record text not null)`,
		`alter table scope_test.records enable row level security`,
		`create policy own_records on scope_test.records for select to authenticated using (owner_id = auth.uid())`,
		`grant usage on schema auth, scope_test to authenticated`,
		`grant execute on function auth.uid() to authenticated`,
		`grant select on scope_test.records to authenticated`,
		`insert into scope_test.records values ('123e4567-e89b-12d3-a456-426614174001', 'first'), ('123e4567-e89b-12d3-a456-426614174002', 'second')`,
	}
	for _, statement := range setup {
		if _, err := adminPool.Exec(ctx, statement); err != nil {
			t.Fatalf("prepare isolated RLS fixture: %v", err)
		}
	}
	t.Cleanup(func() {
		cleanup := []string{
			`drop schema scope_test cascade`,
			`drop schema auth cascade`,
			`drop owned by go_scope_test`,
			`drop role go_scope_test`,
			`drop role authenticated`,
		}
		for _, statement := range cleanup {
			_, _ = adminPool.Exec(context.Background(), statement)
		}
	})

	first := integrationPrincipal("123e4567-e89b-12d3-a456-426614174001")
	assertScopedRecords(t, ctx, appPool, first, "first", true)
	second := integrationPrincipal("123e4567-e89b-12d3-a456-426614174002")
	assertScopedRecords(t, ctx, appPool, second, "second", false)
}

func integrationPrincipal(subject string) auth.AccessToken {
	return auth.AccessToken{Subject: subject, Claims: jwt.MapClaims{
		"aud": "authenticated", "iss": "https://auth.example.test/auth/v1", "role": "authenticated", "sub": subject, "aal": "aal2",
	}}
}

func assertScopedRecords(t *testing.T, ctx context.Context, pool *pgxpool.Pool, token auth.AccessToken, expected string, activeStore bool) {
	t.Helper()
	headers := make(http.Header)
	if activeStore {
		headers.Set("x-active-store", "223e4567-e89b-12d3-a456-426614174000")
	}
	tx, err := BeginAuthenticated(ctx, pool, token, headers)
	if err != nil {
		t.Fatalf("BeginAuthenticated() error = %v", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	var role, subject, header, record string
	err = tx.QueryRow(ctx, `
select current_user, auth.uid()::text, coalesce(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-active-store', ''), record
from scope_test.records`).Scan(&role, &subject, &header, &record)
	if err != nil {
		t.Fatalf("query scoped record: %v", err)
	}
	if role != "authenticated" || subject != token.Subject || record != expected {
		t.Fatalf("scope mismatch: role=%q subject=%q record=%q", role, subject, record)
	}
	if activeStore && header != "223e4567-e89b-12d3-a456-426614174000" {
		t.Fatalf("active unit header = %q", header)
	}
	if !activeStore && header != "" {
		t.Fatalf("request header leaked across transactions: %q", header)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit scoped transaction: %v", err)
	}
}
