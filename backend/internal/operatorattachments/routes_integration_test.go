package operatorattachments

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	attachmentOperator = "123e4567-e89b-12d3-a456-426614174001"
	attachmentOther    = "123e4567-e89b-12d3-a456-426614174002"
	attachmentPending  = "123e4567-e89b-12d3-a456-426614174003"
	attachmentBadRole  = "123e4567-e89b-12d3-a456-426614174004"
	attachmentRequest  = "223e4567-e89b-12d3-a456-426614174000"
	legacyAttachment   = "323e4567-e89b-12d3-a456-426614174001"
	signedAttachment   = "323e4567-e89b-12d3-a456-426614174002"
	removedAttachment  = "323e4567-e89b-12d3-a456-426614174003"
)

type fakeStorage struct {
	downloads int
	signed    int
}

func (s *fakeStorage) CreateSignedURL(context.Context, string, int) (string, error) {
	s.signed++
	return "https://storage.example.test/storage/v1/object/sign/customer-attachments/file.pdf?token=test", nil
}

func (s *fakeStorage) Download(context.Context, string) (io.ReadCloser, error) {
	s.downloads++
	return io.NopCloser(strings.NewReader("synthetic attachment")), nil
}

func TestOperatorAttachmentRouteAgainstDisposablePostgres(t *testing.T) {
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
		`create role anon nologin noinherit nobypassrls`,
		`create role service_role nologin noinherit bypassrls`,
		`create role authenticated nologin noinherit nobypassrls`,
		`create role go_scope_test login password 'go-attachment-validation-only' noinherit nobypassrls`,
		`grant authenticated to go_scope_test`,
		`create schema auth`,
		`create schema private`,
		`create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$`,
		`create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$`,
		`create table public.user_memberships (user_id uuid not null, active boolean not null, role text not null, operator_role text)`,
		`insert into public.user_memberships values ('123e4567-e89b-12d3-a456-426614174001', true, 'operator', 'finance'), ('123e4567-e89b-12d3-a456-426614174003', true, 'operator', 'admin'), ('123e4567-e89b-12d3-a456-426614174004', true, 'operator', null)`,
		`create function private.is_operator() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.user_memberships m where m.user_id = (select auth.uid()) and m.active and m.role = 'operator') and (select auth.jwt())->>'aal' = 'aal2' $$`,
		`create function public.store_access_terms_required() returns boolean language sql stable security definer set search_path = '' as $$ select (select auth.uid()) = '123e4567-e89b-12d3-a456-426614174003'::uuid $$`,
		`create function private.operator_attachment_access_allowed() returns boolean language sql stable security definer set search_path = '' as $$ select (select private.is_operator()) and exists (select 1 from public.user_memberships m where m.user_id = (select auth.uid()) and m.active and m.role = 'operator' and m.operator_role in ('admin', 'analyst', 'finance')) and not (select public.store_access_terms_required()) $$`,
		`create table public.customer_request_attachments (id uuid primary key, request_id uuid not null, object_path text not null, mime_type text not null, storage_removed_at timestamptz)`,
		`create table public.audit_events (id bigserial primary key, actor_id uuid, event_type text not null, details jsonb not null)`,
		`alter table public.customer_request_attachments enable row level security`,
		`create policy operator_attachment_read on public.customer_request_attachments for select to authenticated using ((select private.is_operator()))`,
		`grant usage on schema auth, private, public to authenticated`,
		`grant execute on function auth.uid(), auth.jwt(), private.is_operator(), private.operator_attachment_access_allowed(), public.store_access_terms_required() to authenticated`,
		`grant select (id, request_id, storage_removed_at) on public.customer_request_attachments to authenticated`,
		`create function private.operator_customer_attachment_access(p_id uuid, p_request_id uuid)
		 returns table (object_path text, mime_type text, storage_removed_at timestamptz)
		 language plpgsql security definer set search_path = '' as $$
		 declare v_attachment public.customer_request_attachments;
		 begin
		   if not (select private.operator_attachment_access_allowed()) then
		     raise exception 'operator attachment access required' using errcode = '42501';
		   end if;
		   select a.* into v_attachment from public.customer_request_attachments a
		   where a.id = p_id and a.request_id = p_request_id for share;
		   if not found then return; end if;
		   if v_attachment.storage_removed_at is null then
		     begin
		       insert into public.audit_events (actor_id, event_type, details)
		       values ((select auth.uid()), 'customer_attachment.accessed', jsonb_build_object('attachment_id', v_attachment.id, 'request_id', v_attachment.request_id));
		     exception when others then
		       raise exception 'customer attachment access audit failed' using errcode = 'P0A01';
		     end;
		   end if;
		   return query select v_attachment.object_path, v_attachment.mime_type, v_attachment.storage_removed_at;
		 end; $$`,
		`revoke all on function private.operator_customer_attachment_access(uuid, uuid) from public, anon, authenticated, service_role`,
		`grant execute on function private.operator_customer_attachment_access(uuid, uuid) to authenticated`,
		`insert into public.customer_request_attachments (id, request_id, object_path, mime_type, storage_removed_at) values ('323e4567-e89b-12d3-a456-426614174001', '223e4567-e89b-12d3-a456-426614174000', '12345678901/legacy-file.pdf', 'application/pdf', null), ('323e4567-e89b-12d3-a456-426614174002', '223e4567-e89b-12d3-a456-426614174000', 'requests/223e4567-e89b-12d3-a456-426614174000/file.pdf', 'application/pdf', null), ('323e4567-e89b-12d3-a456-426614174003', '223e4567-e89b-12d3-a456-426614174000', '12345678901/removed.pdf', 'application/pdf', now())`,
	}
	for _, statement := range setup {
		if _, err := adminPool.Exec(ctx, statement); err != nil {
			t.Fatalf("prepare disposable attachment fixture: %v", err)
		}
	}
	t.Cleanup(func() {
		cleanup := []string{
			`drop table public.customer_request_attachments`,
			`drop table public.audit_events`,
			`drop table public.user_memberships`,
			`drop schema private cascade`,
			`drop schema auth cascade`,
			`drop owned by go_scope_test`,
			`drop role go_scope_test`,
			`drop role authenticated`,
			`drop role service_role`,
			`drop role anon`,
		}
		for _, statement := range cleanup {
			_, _ = adminPool.Exec(context.Background(), statement)
		}
	})

	secret := strings.Repeat("attachment-test-secret-", 2)
	verifier, err := auth.NewHS256Verifier(auth.Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}, secret)
	if err != nil {
		t.Fatal("create test verifier")
	}
	storage := &fakeStorage{}
	debugPrincipal := auth.AccessToken{Subject: attachmentOperator, Claims: jwt.MapClaims{
		"role": "authenticated", "sub": attachmentOperator, "aal": "aal2",
	}}
	debugTx, err := database.BeginAuthenticated(ctx, appPool, debugPrincipal, make(http.Header))
	if err != nil {
		t.Fatalf("open route database scope: %v", err)
	}
	var isOperator, termsRequired bool
	if err := debugTx.QueryRow(ctx, `select private.is_operator(), public.store_access_terms_required()`).Scan(&isOperator, &termsRequired); err != nil {
		_ = debugTx.Rollback(context.Background())
		t.Fatalf("check route database permissions: %v", err)
	}
	if !isOperator || termsRequired {
		_ = debugTx.Rollback(context.Background())
		t.Fatalf("unexpected route permission fixture: operator=%t terms_required=%t", isOperator, termsRequired)
	}
	if err := debugTx.QueryRow(ctx, `select object_path from private.operator_customer_attachment_access($1::uuid, $2::uuid)`, legacyAttachment, attachmentRequest).Scan(new(string)); err != nil {
		_ = debugTx.Rollback(context.Background())
		t.Fatalf("read operator attachment through private function: %v", err)
	}
	_ = debugTx.Rollback(context.Background())
	router := chi.NewRouter()
	router.With(auth.RequireUserWithFailure(verifier, WriteAccessDenied)).Get("/api/operador/anexo/{id}", NewHandler(appPool, storage).Get)

	legacy := serveAttachmentRequest(t, router, secret, attachmentOperator, "aal2", legacyAttachment)
	if legacy.Code != http.StatusOK || legacy.Body.String() != "synthetic attachment" || legacy.Header().Get("X-Content-Type-Options") != "nosniff" || legacy.Header().Get("Cache-Control") != "no-store, private" {
		t.Fatalf("legacy response = status %d, headers %v, body %q", legacy.Code, legacy.Header(), legacy.Body.String())
	}
	signed := serveAttachmentRequest(t, router, secret, attachmentOperator, "aal2", signedAttachment)
	if signed.Code != http.StatusFound || signed.Header().Get("Location") == "" || signed.Header().Get("Cache-Control") != "no-store, private" {
		t.Fatalf("signed response = status %d, headers %v", signed.Code, signed.Header())
	}
	removed := serveAttachmentRequest(t, router, secret, attachmentOperator, "aal2", removedAttachment)
	if removed.Code != http.StatusGone || removed.Header().Get("Cache-Control") != "no-store, private" {
		t.Fatalf("retained metadata response = status %d, headers %v", removed.Code, removed.Header())
	}
	missing := serveAttachmentRequest(t, router, secret, attachmentOperator, "aal2", "323e4567-e89b-12d3-a456-426614174099")
	if missing.Code != http.StatusNotFound {
		t.Fatalf("missing attachment status = %d", missing.Code)
	}
	denied := serveAttachmentRequest(t, router, secret, attachmentOther, "aal2", legacyAttachment)
	if denied.Code != http.StatusForbidden || denied.Body.String() != "Acesso negado." {
		t.Fatalf("non-operator response = status %d, body %q", denied.Code, denied.Body.String())
	}
	noMFA := serveAttachmentRequest(t, router, secret, attachmentOperator, "aal1", legacyAttachment)
	if noMFA.Code != http.StatusForbidden {
		t.Fatalf("operator without MFA status = %d", noMFA.Code)
	}
	pendingTerms := serveAttachmentRequest(t, router, secret, attachmentPending, "aal2", legacyAttachment)
	if pendingTerms.Code != http.StatusForbidden {
		t.Fatalf("operator with pending terms status = %d", pendingTerms.Code)
	}
	badRole := serveAttachmentRequest(t, router, secret, attachmentBadRole, "aal2", legacyAttachment)
	if badRole.Code != http.StatusForbidden {
		t.Fatalf("operator with unrecognized role status = %d", badRole.Code)
	}
	if storage.downloads != 1 || storage.signed != 1 {
		t.Fatalf("storage calls = download:%d signed:%d, want 1 each", storage.downloads, storage.signed)
	}
	var audited int
	if err := adminPool.QueryRow(ctx, `select count(*) from public.audit_events where actor_id = $1 and event_type = 'customer_attachment.accessed'`, attachmentOperator).Scan(&audited); err != nil || audited != 2 {
		t.Fatalf("audited attachment access count = %d, %v; want 2", audited, err)
	}
	for _, statement := range []string{
		`create function public.reject_attachment_audit() returns trigger language plpgsql as $$ begin raise exception 'synthetic audit failure'; end; $$`,
		`create trigger reject_attachment_audit before insert on public.audit_events for each row execute function public.reject_attachment_audit()`,
	} {
		if _, err := adminPool.Exec(ctx, statement); err != nil {
			t.Fatalf("prepare disposable audit failure: %v", err)
		}
	}
	auditFailure := serveAttachmentRequest(t, router, secret, attachmentOperator, "aal2", legacyAttachment)
	if auditFailure.Code != http.StatusServiceUnavailable || auditFailure.Body.String() != "Não foi possível registrar o acesso ao arquivo." || auditFailure.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("audit failure response = status %d, headers %v, body %q", auditFailure.Code, auditFailure.Header(), auditFailure.Body.String())
	}
}

func serveAttachmentRequest(t *testing.T, router http.Handler, secret, subject, aal, id string) *httptest.ResponseRecorder {
	t.Helper()
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated",
		"sub": subject, "aal": aal, "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign request token")
	}
	request := httptest.NewRequest(http.MethodGet, "/api/operador/anexo/"+id, nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	return recorder
}
