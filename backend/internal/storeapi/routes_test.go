package storeapi

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeRPC struct {
	calls  []string
	args   []map[string]any
	auth   map[string]any
	page   any
	err    error
	failOn string
}

func (f *fakeRPC) Call(_ context.Context, name string, args, result any) error {
	f.calls = append(f.calls, name)
	if values, ok := args.(map[string]any); ok {
		f.args = append(f.args, values)
	}
	if f.err != nil && (f.failOn == "" || f.failOn == name) {
		return f.err
	}
	value := f.page
	if name == "authorize_store_api_request" {
		value = f.auth
	}
	encoded, _ := json.Marshal(value)
	return json.Unmarshal(encoded, result)
}

func catalogHandler(rpc *fakeRPC) *Handler {
	return NewHandler(rpc, Config{SupabaseURL: "http://127.0.0.1:54321", SecretKey: "test-secret", Environment: "test", AppURL: "http://localhost:3100", StoreHost: "localhost"})
}
func serveCatalog(h *Handler, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("GET", path, nil)
	req.Header.Set("Authorization", "Bearer cmp_test_"+strings.Repeat("a", 43))
	req.Header.Set("cf-connecting-ip", "192.0.2.10")
	response := httptest.NewRecorder()
	h.Catalog(response, req)
	return response
}

func TestCatalogPreservesScopeAndCursorRPCContract(t *testing.T) {
	rpc := &fakeRPC{auth: map[string]any{"result": "ok", "key_id": "10000000-0000-4000-8000-000000000020"}, page: map[string]any{
		"data":          []any{map[string]any{"id": "10000000-0000-4000-8000-000000000030", "name": "QA", "sku": nil, "brand": nil, "barcode": nil, "price_cents": int64(1299), "kind": "product", "stock_qty": nil, "active": true, "created_at": "2026-11-03T20:12:08.123456Z", "updated_at": "2026-11-03T20:12:08.123456Z", "private_field": "must-not-leak"}},
		"next_position": map[string]any{"created_at": "2026-11-03T20:12:08.123456Z", "id": "10000000-0000-4000-8000-000000000030"},
	}}
	h := catalogHandler(rpc)
	response := serveCatalog(h, "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=1")
	if response.Code != 200 {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
	if len(rpc.calls) != 2 || rpc.calls[0] != "authorize_store_api_request" || rpc.calls[1] != "list_store_api_resources" {
		t.Fatalf("unexpected RPC calls: %#v", rpc.calls)
	}
	if rpc.args[0]["p_scope"] != "produtos:ler" || rpc.args[1]["p_resource"] != "produtos" || rpc.args[1]["p_limit"] != 1 {
		t.Fatalf("unexpected args: %#v", rpc.args)
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	item := body["data"].([]any)[0].(map[string]any)
	if _, leaked := item["private_field"]; leaked {
		t.Fatal("unexpected RPC field was returned")
	}
	cursor := body["next_cursor"].(string)
	second := serveCatalog(h, "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=1&cursor="+cursor)
	if second.Code != 200 || rpc.args[3]["p_before_id"] != "10000000-0000-4000-8000-000000000030" {
		t.Fatalf("cursor was not forwarded: %d %#v", second.Code, rpc.args)
	}
}

func TestCatalogChangeFeedKeepsCursorAndRejectsMixedMode(t *testing.T) {
	rpc := &fakeRPC{auth: map[string]any{"result": "ok", "key_id": "10000000-0000-4000-8000-000000000020"}, page: map[string]any{"data": []any{}, "next_position": nil, "has_more": false}}
	h := catalogHandler(rpc)
	response := serveCatalog(h, "/api/v1/catalogo?alterados_desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 200 || rpc.args[1]["p_after_id"] != nil {
		t.Fatalf("unexpected first change page: %d %#v", response.Code, rpc.args)
	}
	var body map[string]any
	_ = json.Unmarshal(response.Body.Bytes(), &body)
	if body["has_more"] != false || body["next_cursor"] != nil {
		t.Fatalf("unexpected change-feed response: %s", response.Body.String())
	}
	bad := serveCatalog(h, "/api/v1/catalogo?alterados_desde=2026-11-01T00%3A00%3A00-03%3A00&desde=2026-11-01T00%3A00%3A00-03%3A00")
	if bad.Code != 400 {
		t.Fatalf("mixed query mode status=%d", bad.Code)
	}
}

func TestCatalogAuthenticationAndValidationErrors(t *testing.T) {
	rpc := &fakeRPC{auth: map[string]any{"result": "limited", "retry_after": 30}}
	h := catalogHandler(rpc)
	limited := serveCatalog(h, "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00")
	if limited.Code != 429 || limited.Header().Get("Retry-After") != "30" {
		t.Fatalf("rate response=%d %v", limited.Code, limited.Header())
	}
	rpc.auth = map[string]any{"result": "ok", "key_id": "10000000-0000-4000-8000-000000000020"}
	for _, query := range []string{"?desde=bad", "?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=0", "?desde=2026-11-01T00%3A00%3A00-03%3A00&limite="} {
		if response := serveCatalog(h, "/api/v1/catalogo"+query); response.Code != 400 {
			t.Errorf("%s status=%d", query, response.Code)
		}
	}
}

func TestCatalogDatabaseScopeFailureIsForbidden(t *testing.T) {
	rpc := &fakeRPC{auth: map[string]any{"result": "ok", "key_id": "10000000-0000-4000-8000-000000000020"}, err: &RPCFailure{Code: "42501"}, failOn: "list_store_api_resources"}
	response := serveCatalog(catalogHandler(rpc), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 403 {
		t.Fatalf("status=%d", response.Code)
	}
}

func TestCatalogWithoutSupabaseRPCIsUnavailable(t *testing.T) {
	response := serveCatalog(NewHandler(nil, Config{}), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 503 {
		t.Fatalf("status=%d", response.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil || body["code"] != "api_unavailable" {
		t.Fatalf("unexpected problem response: %s", response.Body.String())
	}
}
