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
}
