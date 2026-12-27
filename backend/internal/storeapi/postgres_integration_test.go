package storeapi

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestPostgreSQLStoreAPIProductAgainstDisposablePostgres(t *testing.T) {
	adminURL := os.Getenv("GO_STORE_API_TEST_ADMIN_URL")
	if adminURL == "" {
		t.Skip("requires a disposable PostgreSQL URL in GO_STORE_API_TEST_ADMIN_URL")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	adminPool, err := pgxpool.New(ctx, adminURL)
	if err != nil {
		t.Fatal("open disposable admin connection")
	}
	t.Cleanup(adminPool.Close)

	const login = "go_store_api_product_test"
	const password = "go-store-api-product-test-only"
	setup := []string{
		`create role credmais_go_partner_api nologin noinherit nobypassrls`,
		`create role go_store_api_product_test login password 'go-store-api-product-test-only' noinherit nobypassrls`,
		`grant credmais_go_partner_api to go_store_api_product_test`,
		`create function public.go_store_api_product(text,text,text,boolean,text) returns jsonb language plpgsql as $$ begin
			if current_user <> 'credmais_go_partner_api' then raise exception 'role not applied' using errcode='42501'; end if;
			if $4 is distinct from true then raise exception 'invalid query' using errcode='22023'; end if;
			return jsonb_build_object('key_hash',$1,'origin_hash',$2,'environment',$3,'sku',$5);
		end $$`,
		`grant execute on function public.go_store_api_product(text,text,text,boolean,text) to credmais_go_partner_api`,
		`create function public.go_store_api_lookup(text,text,text,text,text) returns jsonb language plpgsql as $$ begin
			if current_user <> 'credmais_go_partner_api' then raise exception 'role not applied' using errcode='42501'; end if;
			if $5 = 'invalid' then raise exception 'invalid query' using errcode='22023'; end if;
			return jsonb_build_object('key_hash',$1,'origin_hash',$2,'environment',$3,'resource',$4,'lookup',$5);
		end $$`,
		`grant execute on function public.go_store_api_lookup(text,text,text,text,text) to credmais_go_partner_api`,
		`create function public.go_store_api_authorize_product_import(text,text,text) returns jsonb language plpgsql as $$ begin
			if current_user <> 'credmais_go_partner_api' then raise exception 'role not applied' using errcode='42501'; end if;
			return jsonb_build_object('auth',jsonb_build_object('result','ok','key_id','10000000-0000-4000-8000-000000000030'));
		end $$`,
		`grant execute on function public.go_store_api_authorize_product_import(text,text,text) to credmais_go_partner_api`,
		`create function public.go_store_api_import_products(uuid,text,text,text,jsonb,text) returns jsonb language plpgsql as $$ begin
			if current_user <> 'credmais_go_partner_api' then raise exception 'role not applied' using errcode='42501'; end if;
			if $4 = 'forbidden' then raise exception 'insufficient import scope' using errcode='42501'; end if;
			if $4 = 'invalid-body' then raise exception 'invalid import' using errcode='22023'; end if;
			if $4 = 'outdated' then raise exception 'outdated import' using errcode='P0D05'; end if;
			return jsonb_build_object('key_id',$1::text,'key_hash',$2,'environment',$3,'idempotency_key',$4,'rows',$5,'mode',$6);
		end $$`,
		`grant execute on function public.go_store_api_import_products(uuid,text,text,text,jsonb,text) to credmais_go_partner_api`,
		`create function public.go_store_api_authorize_customer_import(text,text,text) returns jsonb language plpgsql as $$ begin
			if current_user <> 'credmais_go_partner_api' then raise exception 'role not applied' using errcode='42501'; end if;
			return jsonb_build_object('auth',jsonb_build_object('result','ok','key_id','10000000-0000-4000-8000-000000000030'));
		end $$`,
		`grant execute on function public.go_store_api_authorize_customer_import(text,text,text) to credmais_go_partner_api`,
		`create function public.go_store_api_import_customers(uuid,text,text,text,jsonb,text,boolean) returns jsonb language plpgsql as $$ begin
			if current_user <> 'credmais_go_partner_api' then raise exception 'role not applied' using errcode='42501'; end if;
			if $7 is distinct from true then raise exception 'legal basis required' using errcode='22023'; end if;
			return jsonb_build_object('key_id',$1::text,'key_hash',$2,'environment',$3,'idempotency_key',$4,'rows',$5,'mode',$6,'basis_confirmed',$7);
		end $$`,
		`grant execute on function public.go_store_api_import_customers(uuid,text,text,text,jsonb,text,boolean) to credmais_go_partner_api`,
	}
	setupTx, err := adminPool.Begin(ctx)
	if err != nil {
		t.Fatal("begin disposable product service fixture")
	}
	for _, statement := range setup {
		if _, err := setupTx.Exec(ctx, statement); err != nil {
			_ = setupTx.Rollback(context.Background())
			t.Fatalf("prepare disposable product service fixture: %v", err)
		}
	}
	if err := setupTx.Commit(ctx); err != nil {
		t.Fatalf("commit disposable product service fixture: %v", err)
	}
	t.Cleanup(func() {
		cleanup := []string{
			`drop function public.go_store_api_import_products(uuid,text,text,text,jsonb,text)`,
			`drop function public.go_store_api_import_customers(uuid,text,text,text,jsonb,text,boolean)`,
			`drop function public.go_store_api_authorize_product_import(text,text,text)`,
			`drop function public.go_store_api_authorize_customer_import(text,text,text)`,
			`drop function public.go_store_api_lookup(text,text,text,text,text)`,
			`drop function public.go_store_api_product(text,text,text,boolean,text)`,
			`drop owned by go_store_api_product_test`,
			`drop role go_store_api_product_test`,
			`drop role credmais_go_partner_api`,
		}
		for _, statement := range cleanup {
			_, _ = adminPool.Exec(context.Background(), statement)
		}
	})

	appConfig, err := pgxpool.ParseConfig(adminURL)
	if err != nil {
		t.Fatal("parse disposable application connection")
	}
	appConfig.ConnConfig.User = login
	appConfig.ConnConfig.Password = password
	appConfig.MaxConns = 1
	appPool, err := pgxpool.NewWithConfig(ctx, appConfig)
	if err != nil {
		t.Fatal("open disposable application connection")
	}
	t.Cleanup(appPool.Close)

	service := NewPostgreSQLStoreAPI(appPool)
	input := ProductInput{
		KeyHash: strings.Repeat("a", 64), OriginHash: strings.Repeat("b", 64), Environment: "test", SKU: "00123", QueryValid: true,
	}
	raw, err := service.Product(ctx, input)
	if err != nil {
		t.Fatalf("product query failed: %v", err)
	}
	var result map[string]string
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatal("decode product query result")
	}
	if result["key_hash"] != input.KeyHash || result["origin_hash"] != input.OriginHash || result["environment"] != input.Environment || result["sku"] != input.SKU {
		t.Fatalf("product arguments were not passed in contract order: %#v", result)
	}

	lookupInput := LookupInput{
		KeyHash: input.KeyHash, OriginHash: input.OriginHash, Environment: input.Environment, Resource: "clientes", Value: "19100000191",
	}
	raw, err = service.Lookup(ctx, lookupInput)
	if err != nil {
		t.Fatalf("lookup query failed: %v", err)
	}
	result = nil
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatal("decode lookup query result")
	}
	if result["key_hash"] != lookupInput.KeyHash || result["origin_hash"] != lookupInput.OriginHash || result["environment"] != lookupInput.Environment || result["resource"] != lookupInput.Resource || result["lookup"] != lookupInput.Value {
		t.Fatalf("lookup arguments were not passed in contract order: %#v", result)
	}

	input.QueryValid = false
	if _, err := service.Product(ctx, input); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("SQLSTATE 22023 was not mapped to invalid query: %v", err)
	}
	lookupInput.Value = "invalid"
	if _, err := service.Lookup(ctx, lookupInput); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("lookup SQLSTATE 22023 was not mapped to invalid query: %v", err)
	}

	authorization, err := service.AuthorizeImport(ctx, StoreAPIImportAuthorizationInput{
		Resource: "produtos", KeyHash: input.KeyHash, OriginHash: input.OriginHash, Environment: input.Environment,
	})
	if err != nil {
		t.Fatalf("product import authorization query failed: %v", err)
	}
	if authorization.Result != "ok" || authorization.KeyID != "10000000-0000-4000-8000-000000000030" {
		t.Fatalf("product import authorization fields were not decoded: %#v", authorization)
	}

	importInput := StoreAPIImportInput{
		Resource:       "produtos",
		KeyID:          authorization.KeyID,
		KeyHash:        input.KeyHash,
		Environment:    input.Environment,
		IdempotencyKey: "job-qa", Rows: json.RawMessage(`[{"name":"Pneu QA","price_cents":9900}]`), Mode: "overwrite",
	}
	raw, err = service.ImportRows(ctx, importInput)
	if err != nil {
		t.Fatalf("product import query failed: %v", err)
	}
	var importResult map[string]any
	if err := json.Unmarshal(raw, &importResult); err != nil {
		t.Fatal("decode product import query result")
	}
	if importResult["key_id"] != importInput.KeyID || importResult["key_hash"] != importInput.KeyHash || importResult["environment"] != importInput.Environment || importResult["idempotency_key"] != importInput.IdempotencyKey || importResult["mode"] != importInput.Mode {
		t.Fatalf("product import arguments were not passed in contract order: %#v", importResult)
	}
	importInput.IdempotencyKey = "forbidden"
	if _, err := service.ImportRows(ctx, importInput); !errors.Is(err, ErrInsufficientScope) {
		t.Fatalf("SQLSTATE 42501 was not mapped to insufficient scope: %v", err)
	}
	importInput.IdempotencyKey = "invalid-body"
	if _, err := service.ImportRows(ctx, importInput); !errors.Is(err, ErrInvalidBody) {
		t.Fatalf("SQLSTATE 22023 was not mapped to invalid import body: %v", err)
	}
	importInput.IdempotencyKey = "outdated"
	if _, err := service.ImportRows(ctx, importInput); !errors.Is(err, ErrImportOutdated) {
		t.Fatalf("SQLSTATE P0D05 was not mapped to outdated import: %v", err)
	}

	customerAuthorization, err := service.AuthorizeImport(ctx, StoreAPIImportAuthorizationInput{
		Resource: "clientes", KeyHash: input.KeyHash, OriginHash: input.OriginHash, Environment: input.Environment,
	})
	if err != nil || customerAuthorization.Result != "ok" {
		t.Fatalf("customer import authorization wrapper failed: auth=%#v err=%v", customerAuthorization, err)
	}
	customerInput := StoreAPIImportInput{
		Resource: "clientes", KeyID: customerAuthorization.KeyID, KeyHash: input.KeyHash, Environment: input.Environment,
		IdempotencyKey: "customer-qa", Rows: json.RawMessage(`[{"full_name":"Customer QA"}]`), Mode: "fill_missing",
	}
	raw, err = service.ImportRows(ctx, customerInput)
	if err != nil {
		t.Fatalf("customer import query failed: %v", err)
	}
	var customerResult map[string]any
	if err := json.Unmarshal(raw, &customerResult); err != nil || customerResult["key_id"] != customerInput.KeyID || customerResult["key_hash"] != customerInput.KeyHash || customerResult["environment"] != customerInput.Environment || customerResult["idempotency_key"] != customerInput.IdempotencyKey || customerResult["basis_confirmed"] != true {
		t.Fatalf("customer import arguments were not passed in contract order: %#v err=%v", customerResult, err)
	}
}
