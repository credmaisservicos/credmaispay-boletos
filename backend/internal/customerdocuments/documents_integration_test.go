package customerdocuments

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestDocumentsAgainstDisposablePostgres(t *testing.T) {
	adminURL := os.Getenv("GO_CUSTOMER_DOCUMENTS_TEST_ADMIN_URL")
	if adminURL == "" {
		t.Skip("requires a disposable PostgreSQL URL in GO_CUSTOMER_DOCUMENTS_TEST_ADMIN_URL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	adminPool, err := pgxpool.New(ctx, adminURL)
	if err != nil {
		t.Fatal("open disposable admin connection")
	}
	setup := []string{
		`create role authenticated nologin noinherit nobypassrls`,
		`create role go_customer_documents_test login password 'customer-documents-test-only' noinherit nobypassrls`,
		`grant authenticated to go_customer_documents_test`,
		`create function public.customer_overview(text) returns jsonb language plpgsql as $$ begin if current_user <> 'authenticated' then raise exception 'authenticated role required' using errcode='42501'; end if; if $1 <> repeat('A',43) then return null; end if; return jsonb_build_object('cpf','00000000000','name','Cliente QA','support',null,'purchases','[]'::jsonb); end $$`,
		`revoke all on function public.customer_overview(text) from public`,
		`grant execute on function public.customer_overview(text) to authenticated`,
	}
	tx, err := adminPool.Begin(ctx)
	if err != nil {
		t.Fatal("begin disposable fixture")
	}
	for _, statement := range setup {
		if _, err := tx.Exec(ctx, statement); err != nil {
			_ = tx.Rollback(context.Background())
			t.Fatalf("prepare disposable fixture: %v", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal("commit disposable fixture")
	}
	t.Cleanup(func() {
		for _, statement := range []string{`drop function public.customer_overview(text)`, `drop owned by go_customer_documents_test`, `drop role go_customer_documents_test`, `drop role authenticated`} {
			if _, err := adminPool.Exec(context.Background(), statement); err != nil {
				t.Errorf("cleanup disposable fixture: %v", err)
			}
		}
		adminPool.Close()
	})
	appConfig, err := pgxpool.ParseConfig(adminURL)
	if err != nil {
		t.Fatal("parse application connection")
	}
	appConfig.ConnConfig.User = "go_customer_documents_test"
	appConfig.ConnConfig.Password = "customer-documents-test-only"
	appConfig.MaxConns = 1
	appPool, err := pgxpool.NewWithConfig(ctx, appConfig)
	if err != nil {
		t.Fatal("open application connection")
	}
	defer appPool.Close()
	handler := NewHandler(appPool)
	request := httptest.NewRequest(http.MethodGet, "/api/cliente/documento?tipo=extrato&ano=2026", nil)
	request.Header.Set("Authorization", "Bearer "+strings.Repeat("A", 43))
	recorder := httptest.NewRecorder()
	handler.Get(recorder, request)
	if recorder.Code != http.StatusOK || recorder.Header().Get("Content-Type") != "application/pdf" || recorder.Header().Get("Cache-Control") != "no-store" || !strings.HasPrefix(recorder.Body.String(), "%PDF-") {
		t.Fatalf("valid customer document status/headers = %d/%v", recorder.Code, recorder.Header())
	}
	request = httptest.NewRequest(http.MethodGet, "/api/cliente/documento?tipo=extrato&ano=2026", nil)
	request.Header.Set("Authorization", "Bearer "+strings.Repeat("B", 43))
	recorder = httptest.NewRecorder()
	handler.Get(recorder, request)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("unknown customer session status=%d want=%d", recorder.Code, http.StatusUnauthorized)
	}
}
