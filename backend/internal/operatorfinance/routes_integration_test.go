package operatorfinance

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
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customercalendar"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customerselfexport"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestFinanceSummaryAgainstDisposablePostgres(t *testing.T) {
	adminURL := os.Getenv("GO_OPERATOR_FINANCE_TEST_ADMIN_URL")
	if adminURL == "" {
		t.Skip("requires a disposable PostgreSQL URL in GO_OPERATOR_FINANCE_TEST_ADMIN_URL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	adminPool, err := pgxpool.New(ctx, adminURL)
	if err != nil {
		t.Fatal("open disposable admin connection")
	}

	const operatorID = "123e4567-e89b-12d3-a456-426614174001"
	setup := []string{
		`create role authenticated nologin noinherit nobypassrls`,
		`create role go_operator_finance_test login password 'operator-finance-test-only' noinherit nobypassrls`,
		`grant authenticated to go_operator_finance_test`,
		`create schema private`,
		`create table public.go_operator_finance_test_memberships(user_id uuid primary key, active boolean not null, role text not null)`,
		`create table public.go_operator_finance_test_factors(user_id uuid, status text not null)`,
		`insert into public.go_operator_finance_test_memberships values ('123e4567-e89b-12d3-a456-426614174001',true,'operator'),('123e4567-e89b-12d3-a456-426614174002',true,'operator'),('123e4567-e89b-12d3-a456-426614174003',false,'operator')`,
		`insert into public.go_operator_finance_test_factors values ('123e4567-e89b-12d3-a456-426614174001','verified'),('123e4567-e89b-12d3-a456-426614174002','verified')`,
		`create function private.is_operator() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.go_operator_finance_test_memberships m where m.user_id::text = current_setting('request.jwt.claim.sub', true) and m.active and m.role = 'operator') and (coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'aal', '') = 'aal2' or not exists (select 1 from public.go_operator_finance_test_factors f where f.user_id::text = current_setting('request.jwt.claim.sub', true) and f.status = 'verified')) $$`,
		`create function public.operator_receivables_summary(uuid,date,date) returns table(store_id uuid,view text,installment_count bigint,amount_cents bigint) language sql stable as $$ select '223e4567-e89b-12d3-a456-426614174001'::uuid, case when $2 is null then 'atrasados' else 'pagos' end, 2::bigint, case when $2 is null then 300::bigint else 900::bigint end $$`,
		`create function public.operator_receivable_calendar(date,date) returns table(due_on date,installment_count bigint,amount_cents bigint) language sql stable as $$ select $1, 3::bigint, 2000::bigint $$`,
		`create function public.payout_status_summary() returns table(status text,item_count bigint,amount_cents bigint) language sql stable as $$ values ('awaiting_approval',4::bigint,6500::bigint),('pending',1::bigint,1000::bigint),('processing',3::bigint,3000::bigint) $$`,
		`create function public.operator_treasury_summary(date) returns jsonb language sql stable as $$ select '{"fees_cents":250,"expenses_paid_cents":100,"expenses_planned_cents":900}'::jsonb $$`,
		`create function public.customer_overview(text) returns jsonb language plpgsql volatile as $$
		begin
		  if current_user <> 'authenticated' then raise exception 'authenticated database role required' using errcode = '42501'; end if;
		  if $1 <> repeat('A',43) then return null; end if;
		  return '{"today":"2026-12-27","purchases":[{"sale_id":"523e4567-e89b-12d3-a456-426614174001","product":"Produto QA","status":"active","contract_payment_allowed":true,"installment_count":1,"installments":[{"number":1,"due_on":"2026-12-28","amount_cents":15000,"status":"open","renegotiated":false}]}]}'::jsonb;
		end $$`,
		`create function public.customer_self_export(text) returns jsonb language plpgsql as $$
		begin
		  if current_user <> 'authenticated' then raise exception 'authenticated database role required' using errcode = '42501'; end if;
		  if $1 <> repeat('A',43) then return null; end if;
		  return '{"cpf":"00000000000","cadastro":[]}'::jsonb;
		end $$`,
		`create function public.operator_billing_installment_page(date,uuid,date,text,text,integer,date,date) returns jsonb language plpgsql stable as $$
		begin
		  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
		  return jsonb_build_object('page',$6,'total',1,'summary',jsonb_build_array(jsonb_build_object('store_id','223e4567-e89b-12d3-a456-426614174001','view','pagos','installment_count',1,'amount_cents',900)),'rows',jsonb_build_array(jsonb_build_object('id','323e4567-e89b-12d3-a456-426614174001','store_id','223e4567-e89b-12d3-a456-426614174001','sale_id','423e4567-e89b-12d3-a456-426614174001','installment_number',1,'due_on','2026-12-01','amount_cents',900,'status','paid','paid_method','pix','kind','installment','view','pagos','period_day','2026-12-26')));
		end $$`,
		`create function public.operator_advance_queue(integer,integer) returns jsonb language sql stable as $$ select '{"page":1,"count":1,"amount_cents":1000,"gross_cents":1100,"commission_cents":100,"rows":[{"id":"323e4567-e89b-12d3-a456-426614174001","store_name":"Loja QA","amount_cents":1000}]}'::jsonb $$`,
		`create table public.reconciliation_reviews(reviewed_by uuid,kind text,ref text,created_at timestamptz)`,
		`create table public.store_fees(reference_month date,status text,amount_cents bigint)`,
		`create table public.store_payouts(source text,status text,completed_at timestamptz,amount_cents bigint)`,
		`create table public.installments(status text,agreement_id uuid,paid_at timestamptz,paid_amount_cents bigint,amount_cents bigint)`,
		`create table public.agreement_installments(status text,is_entry boolean,paid_at timestamptz,paid_amount_cents bigint,amount_cents bigint)`,
		`create table public.sales(entry_status text,entry_paid_at timestamptz,entry_cents bigint)`,
		`insert into public.reconciliation_reviews values ('123e4567-e89b-12d3-a456-426614174001','payment_problem','event-qa','2026-12-26T14:00:00-03:00')`,
		`insert into public.store_fees values ('2026-12-01','paid',500)`,
		`insert into public.store_payouts values ('advance','completed','2026-12-26T18:00:00-03:00',700)`,
		`insert into public.installments values ('paid',null,'2026-12-26T12:00:00-03:00',800,900)`,
		`insert into public.agreement_installments values ('paid',false,'2026-12-26T13:00:00-03:00',600,700)`,
		`insert into public.sales values ('paid','2026-12-26T14:00:00-03:00',400)`,
		`grant usage on schema private to authenticated`,
		`revoke all on function public.customer_overview(text) from public`,
		`revoke all on function public.customer_self_export(text) from public`,
		`grant execute on function private.is_operator(), public.operator_receivables_summary(uuid,date,date), public.operator_receivable_calendar(date,date), public.payout_status_summary(), public.operator_treasury_summary(date), public.operator_advance_queue(integer,integer), public.operator_billing_installment_page(date,uuid,date,text,text,integer,date,date), public.customer_overview(text), public.customer_self_export(text) to authenticated`,
		`grant select on public.reconciliation_reviews,public.store_fees,public.store_payouts,public.installments,public.agreement_installments,public.sales to authenticated`,
	}
	tx, err := adminPool.Begin(ctx)
	if err != nil {
		t.Fatal("begin disposable finance fixture")
	}
	for _, statement := range setup {
		if _, err := tx.Exec(ctx, statement); err != nil {
			_ = tx.Rollback(context.Background())
			t.Fatalf("prepare disposable finance fixture: %v", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit disposable finance fixture: %v", err)
	}
	t.Cleanup(func() {
		for _, statement := range []string{
			`drop table public.reconciliation_reviews,public.store_fees,public.store_payouts,public.installments,public.agreement_installments,public.sales`,
			`drop function public.operator_billing_installment_page(date,uuid,date,text,text,integer,date,date), public.operator_advance_queue(integer,integer)`,
			`drop function public.customer_overview(text)`,
			`drop function public.customer_self_export(text)`,
			`drop function public.operator_treasury_summary(date)`,
			`drop function public.payout_status_summary()`,
			`drop function public.operator_receivable_calendar(date,date)`,
			`drop function public.operator_receivables_summary(uuid,date,date)`,
			`drop schema private cascade`,
			`drop table public.go_operator_finance_test_memberships,public.go_operator_finance_test_factors`,
			`drop owned by go_operator_finance_test`,
			`drop role go_operator_finance_test`,
			`drop role authenticated`,
		} {
			if _, err := adminPool.Exec(context.Background(), statement); err != nil {
				t.Errorf("clean up disposable finance fixture: %v", err)
			}
		}
		adminPool.Close()
	})

	appConfig, err := pgxpool.ParseConfig(adminURL)
	if err != nil {
		t.Fatal("parse finance application connection")
	}
	appConfig.ConnConfig.User = "go_operator_finance_test"
	appConfig.ConnConfig.Password = "operator-finance-test-only"
	appConfig.MaxConns = 1
	appPool, err := pgxpool.NewWithConfig(ctx, appConfig)
	if err != nil {
		t.Fatal("open finance application connection")
	}
	defer appPool.Close()

	secret := strings.Repeat("operator-finance-test-", 2)
	verifier, err := auth.NewHS256Verifier(auth.Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}, secret)
	if err != nil {
		t.Fatal("create finance verifier")
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated", "sub": operatorID,
		"aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal("sign finance token")
	}
	handler := NewHandler(appPool)
	handler.now = func() time.Time { return time.Date(2026, time.December, 27, 1, 0, 0, 0, time.UTC) }
	request := httptest.NewRequest(http.MethodGet, "/api/operador/financeiro/resumo?periodo=30", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	auth.RequireUser(verifier)(http.HandlerFunc(handler.Get)).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
	var got response
	if err := json.Unmarshal(recorder.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode finance summary: %v", err)
	}
	if got.Today != "2026-12-26" || got.Days != 30 || got.PaidRows == nil || len(got.PaidRows) != 1 || got.PaidRows[0].AmountCents != 900 || got.DueRows == nil || got.DueRows[0].AmountCents != 300 || got.MonthlyFeesCents == nil || *got.MonthlyFeesCents != 500 || got.CompletedTransfersCents == nil || *got.CompletedTransfersCents != 700 || got.InstallmentsCents == nil || *got.InstallmentsCents != 800 || got.AgreementsCents == nil || *got.AgreementsCents != 600 || got.EntriesCents == nil || *got.EntriesCents != 400 || got.LastReview == nil || got.LastReview.Ref != "event-qa" || got.AdvanceQueue.Error || len(got.AdvanceQueue.Rows) != 1 {
		t.Fatalf("unexpected finance response: %+v", got)
	}

	request = httptest.NewRequest(http.MethodGet, "/api/operador/financeiro/recebimentos?today=2026-12-26&filter=recebimentos%3Apagos&page=2&from=2026-12-01&to=2026-12-26&q=Ana", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder = httptest.NewRecorder()
	auth.RequireUser(verifier)(http.HandlerFunc(handler.Receivables)).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK || recorder.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("receivables status/cache = %d/%q, body = %s", recorder.Code, recorder.Header().Get("Cache-Control"), recorder.Body.String())
	}
	var gotPage struct {
		Page    int               `json:"page"`
		Total   int               `json:"total"`
		Summary []json.RawMessage `json:"summary"`
		Rows    []struct {
			ID          string `json:"id"`
			AmountCents int    `json:"amount_cents"`
		} `json:"rows"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &gotPage); err != nil {
		t.Fatalf("decode receivables page: %v", err)
	}
	if gotPage.Page != 2 || gotPage.Total != 1 || len(gotPage.Summary) != 1 || len(gotPage.Rows) != 1 || gotPage.Rows[0].ID != "323e4567-e89b-12d3-a456-426614174001" || gotPage.Rows[0].AmountCents != 900 {
		t.Fatalf("unexpected receivables page: %+v", gotPage)
	}

	calendar := customercalendar.NewHandler(appPool, "credcompras.com")
	calendarRequest := httptest.NewRequest(http.MethodGet, "/api/cliente/calendario", nil)
	calendarRequest.Header.Set("Authorization", "Bearer "+strings.Repeat("A", 43))
	calendarRecorder := httptest.NewRecorder()
	calendar.Get(calendarRecorder, calendarRequest)
	if calendarRecorder.Code != http.StatusOK || calendarRecorder.Header().Get("Cache-Control") != "no-store" || calendarRecorder.Header().Get("Content-Disposition") != `attachment; filename="vencimentos-credcompras.ics"` || !strings.Contains(calendarRecorder.Body.String(), "UID:523e4567-e89b-12d3-a456-426614174001-Parcela 1/1@credmaispay") {
		t.Fatalf("customer calendar response = %d, headers=%v, body=%s", calendarRecorder.Code, calendarRecorder.Header(), calendarRecorder.Body.String())
	}
	calendarRequest = httptest.NewRequest(http.MethodGet, "/api/cliente/calendario", nil)
	calendarRequest.Header.Set("Authorization", "Bearer "+strings.Repeat("B", 43))
	calendarRecorder = httptest.NewRecorder()
	calendar.Get(calendarRecorder, calendarRequest)
	if calendarRecorder.Code != http.StatusUnauthorized {
		t.Fatalf("unknown customer session status = %d, want 401", calendarRecorder.Code)
	}

	selfExport := customerselfexport.NewHandler(appPool)
	exportRequest := httptest.NewRequest(http.MethodGet, "/api/cliente/meus-dados", nil)
	exportRequest.Header.Set("Authorization", "Bearer "+strings.Repeat("A", 43))
	exportRecorder := httptest.NewRecorder()
	selfExport.Get(exportRecorder, exportRequest)
	if exportRecorder.Code != http.StatusOK || exportRecorder.Header().Get("Cache-Control") != "no-store" || exportRecorder.Header().Get("Content-Disposition") != `attachment; filename="meus-dados-credmaispay.json"` || !strings.Contains(exportRecorder.Body.String(), "\n  \"cpf\": \"00000000000\"") {
		t.Fatalf("customer self export status/headers/body = %d/%v/%s", exportRecorder.Code, exportRecorder.Header(), exportRecorder.Body.String())
	}
	exportRequest = httptest.NewRequest(http.MethodGet, "/api/cliente/meus-dados", nil)
	exportRequest.Header.Set("Authorization", "Bearer "+strings.Repeat("B", 43))
	exportRecorder = httptest.NewRecorder()
	selfExport.Get(exportRecorder, exportRequest)
	if exportRecorder.Code != http.StatusUnauthorized || exportRecorder.Body.String() != "Sess\u00e3o expirada." {
		t.Fatalf("unknown customer self export session status/body = %d/%q, want 401 and expired-session message", exportRecorder.Code, exportRecorder.Body.String())
	}

	for _, test := range []struct {
		name, subject, aal string
	}{
		{name: "non-operator", subject: "123e4567-e89b-12d3-a456-426614174004", aal: "aal2"},
		{name: "verified operator without MFA assurance", subject: "123e4567-e89b-12d3-a456-426614174002", aal: "aal1"},
		{name: "inactive operator", subject: "123e4567-e89b-12d3-a456-426614174003", aal: "aal2"},
	} {
		t.Run(test.name, func(t *testing.T) {
			deniedToken, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
				"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "role": "authenticated",
				"sub": test.subject, "aal": test.aal, "exp": time.Now().Add(time.Minute).Unix(),
			}).SignedString([]byte(secret))
			if err != nil {
				t.Fatal("sign denied test token")
			}
			request := httptest.NewRequest(http.MethodGet, "/api/operador/financeiro/resumo", nil)
			request.Header.Set("Authorization", "Bearer "+deniedToken)
			recorder := httptest.NewRecorder()
			auth.RequireUser(verifier)(http.HandlerFunc(handler.Get)).ServeHTTP(recorder, request)
			if recorder.Code != http.StatusForbidden {
				t.Fatalf("%s summary status = %d, want 403", test.name, recorder.Code)
			}
			request = httptest.NewRequest(http.MethodGet, "/api/operador/financeiro/recebimentos?today=2026-12-26&filter=recebimentos%3Apagos", nil)
			request.Header.Set("Authorization", "Bearer "+deniedToken)
			recorder = httptest.NewRecorder()
			auth.RequireUser(verifier)(http.HandlerFunc(handler.Receivables)).ServeHTTP(recorder, request)
			if recorder.Code != http.StatusForbidden {
				t.Fatalf("%s receivables status = %d, want 403", test.name, recorder.Code)
			}
		})
	}
}
