package storeapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeService struct {
	calls         []ListInput
	productCalls  []ProductInput
	lookupCalls   []LookupInput
	auth          map[string]any
	page          any
	productResult json.RawMessage
	lookupResult  json.RawMessage
	err           error
}

func (f *fakeService) List(_ context.Context, input ListInput) (json.RawMessage, error) {
	f.calls = append(f.calls, input)
	if f.err != nil {
		return nil, f.err
	}
	result := map[string]any{"auth": f.auth}
	if f.auth["result"] != "ok" {
		encoded, _ := json.Marshal(result)
		return encoded, nil
	}
	if !input.QueryValid {
		result["query_invalid"] = true
	} else {
		result["page"] = f.page
	}
	encoded, _ := json.Marshal(result)
	return encoded, nil
}

func (f *fakeService) Product(_ context.Context, input ProductInput) (json.RawMessage, error) {
	f.productCalls = append(f.productCalls, input)
	if f.err != nil {
		return nil, f.err
	}
	if f.productResult != nil {
		return f.productResult, nil
	}
	result := map[string]any{"auth": f.auth, "product": f.page}
	if !input.QueryValid {
		result["query_invalid"] = true
	}
	encoded, _ := json.Marshal(result)
	return encoded, nil
}

func (f *fakeService) Lookup(_ context.Context, input LookupInput) (json.RawMessage, error) {
	f.lookupCalls = append(f.lookupCalls, input)
	if f.err != nil {
		return nil, f.err
	}
	if f.lookupResult != nil {
		return f.lookupResult, nil
	}
	encoded, _ := json.Marshal(map[string]any{"auth": f.auth, "resource": f.page})
	return encoded, nil
}

func catalogHandler(service *fakeService) *Handler {
	return NewHandler(service, Config{SupabaseURL: "http://127.0.0.1:54321", SecretKey: "test-secret", Environment: "test", AppURL: "http://localhost:3100", StoreHost: "localhost"})
}

func serveCatalog(h *Handler, path string) *httptest.ResponseRecorder {
	return serveResource(h, "produtos", path)
}

func serveProduct(h *Handler, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("GET", path, nil)
	req.Header.Set("Authorization", "Bearer cmp_test_"+strings.Repeat("a", 43))
	req.Header.Set("cf-connecting-ip", "192.0.2.10")
	response := httptest.NewRecorder()
	h.Product(response, req)
	return response
}

func serveLookup(h *Handler, resource, value string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("GET", "/api/v1/"+resource+"/"+value, nil)
	req.Header.Set("Authorization", "Bearer cmp_test_"+strings.Repeat("a", 43))
	req.Header.Set("cf-connecting-ip", "192.0.2.10")
	response := httptest.NewRecorder()
	h.Lookup(response, req, resource, value)
	return response
}

func serveResource(h *Handler, resource, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("GET", path, nil)
	req.Header.Set("Authorization", "Bearer cmp_test_"+strings.Repeat("a", 43))
	req.Header.Set("cf-connecting-ip", "192.0.2.10")
	response := httptest.NewRecorder()
	h.List(response, req, resource)
	return response
}

func TestCatalogPreservesQueryAndCursorContract(t *testing.T) {
	service := &fakeService{auth: map[string]any{"result": "ok"}, page: map[string]any{
		"data":          []any{map[string]any{"id": "10000000-0000-4000-8000-000000000030", "name": "QA", "sku": nil, "brand": nil, "barcode": nil, "price_cents": 1299, "kind": "product", "stock_qty": nil, "active": true, "created_at": "2026-11-03T20:12:08.123456Z", "updated_at": "2026-11-03T20:12:08.123456Z", "private_field": "must-not-leak"}},
		"next_position": map[string]any{"created_at": "2026-11-03T20:12:08.123456Z", "id": "10000000-0000-4000-8000-000000000030"},
	}}
	h := catalogHandler(service)
	response := serveCatalog(h, "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=1")
	if response.Code != 200 {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
	if len(service.calls) != 1 || !service.calls[0].QueryValid || service.calls[0].Resource != "produtos" || service.calls[0].Limit != 1 {
		t.Fatalf("unexpected list call: %#v", service.calls)
	}
	if service.calls[0].KeyHash != "a356e73622c1dfb783fd8107558e2ead8e5655f567dee1b5f1c535eb79beb8a4" || service.calls[0].OriginHash == "" {
		t.Fatalf("credential hashes were not prepared: %#v", service.calls[0])
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	item := body["data"].([]any)[0].(map[string]any)
	if _, leaked := item["private_field"]; leaked {
		t.Fatal("unexpected SQL field was returned")
	}
	cursor := body["next_cursor"].(string)
	second := serveCatalog(h, "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=1&cursor="+cursor)
	if second.Code != 200 || service.calls[1].BeforeID == nil || *service.calls[1].BeforeID != "10000000-0000-4000-8000-000000000030" {
		t.Fatalf("cursor was not forwarded: %d %#v", second.Code, service.calls)
	}
}

func TestCatalogChangeFeedKeepsCursorAndRejectsMixedMode(t *testing.T) {
	service := &fakeService{auth: map[string]any{"result": "ok"}, page: map[string]any{"data": []any{}, "next_position": nil, "has_more": false}}
	h := catalogHandler(service)
	response := serveCatalog(h, "/api/v1/catalogo?alterados_desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 200 || !service.calls[0].Changes || service.calls[0].AfterID != nil {
		t.Fatalf("unexpected first change page: %d %#v", response.Code, service.calls)
	}
	var body map[string]any
	_ = json.Unmarshal(response.Body.Bytes(), &body)
	if body["has_more"] != false || body["next_cursor"] != nil {
		t.Fatalf("unexpected change-feed response: %s", response.Body.String())
	}
	bad := serveCatalog(h, "/api/v1/catalogo?alterados_desde=2026-11-01T00%3A00%3A00-03%3A00&desde=2026-11-01T00%3A00%3A00-03%3A00")
	if bad.Code != 400 || service.calls[1].QueryValid {
		t.Fatalf("mixed query mode was not rejected after auth: %d %#v", bad.Code, service.calls)
	}
}

func TestPartnerListScopesAndResponseSchemas(t *testing.T) {
	position := map[string]any{"id": "10000000-0000-4000-8000-000000000030", "created_at": "2026-11-03T20:12:08.123456Z", "private_field": "must-not-leak"}
	fixtures := map[string]map[string]any{
		"vendas":       {"status": "active", "sale_amount_cents": 5000, "protocol": "CMP-2026-0001"},
		"antecipacoes": {"sale_id": "10000000-0000-4000-8000-000000000040", "status": "completed", "completed_at": nil, "amount_cents": 4000, "commission_cents": 100, "gross_cents": 4100},
		"clientes":     {"cpf": "19100000191", "full_name": "QA", "phone": "", "email": nil, "updated_at": "2026-11-03T20:12:08.123456Z", "archived": false},
		"parcelas":     {"sale_id": "10000000-0000-4000-8000-000000000040", "number": 1, "due_on": "2026-12-20", "amount_cents": 2500, "status": "pending", "paid_at": nil, "overdue": false, "boleto_url": nil, "digitable_line": nil},
		"produtos":     {"name": "QA", "sku": nil, "brand": nil, "barcode": nil, "price_cents": 1200, "kind": "product", "stock_qty": nil, "active": true, "updated_at": "2026-11-03T20:12:08.123456Z"},
	}
	for resource, fields := range fixtures {
		item := make(map[string]any, len(position)+len(fields))
		for key, value := range position {
			item[key] = value
		}
		for key, value := range fields {
			item[key] = value
		}
		service := &fakeService{auth: map[string]any{"result": "ok"}, page: map[string]any{"data": []any{item}, "next_position": nil}}
		response := serveResource(catalogHandler(service), resource, "/api/v1/"+resource+"?desde=2026-11-01T00%3A00%3A00-03%3A00")
		if response.Code != 200 {
			t.Errorf("%s status=%d body=%s", resource, response.Code, response.Body.String())
			continue
		}
		if service.calls[0].Resource != resource {
			t.Errorf("%s resource argument=%s", resource, service.calls[0].Resource)
		}
		var body map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		returned := body["data"].([]any)[0].(map[string]any)
		if _, exists := returned["private_field"]; exists {
			t.Errorf("%s returned uncontracted field", resource)
		}
	}
}

func TestPartnerListRejectsInvalidAndIncompleteData(t *testing.T) {
	service := &fakeService{auth: map[string]any{"result": "ok"}, page: map[string]any{"data": []any{map[string]any{
		"id": "10000000-0000-4000-8000-000000000030", "name": "QA", "sku": nil, "brand": nil, "barcode": nil,
		"price_cents": 9007199254740992, "kind": "product", "stock_qty": nil, "active": true,
		"created_at": "2026-11-03T20:12:08.123456Z", "updated_at": "2026-11-03T20:12:08.123456Z",
	}}, "next_position": nil}}
	response := serveCatalog(catalogHandler(service), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 503 {
		t.Fatalf("invalid money status=%d body=%s", response.Code, response.Body.String())
	}

	for _, page := range []any{
		map[string]any{"data": []any{}},
		map[string]any{"data": []any{}, "next_position": nil, "has_more": nil},
	} {
		service := &fakeService{auth: map[string]any{"result": "ok"}, page: page}
		path := "/api/v1/clientes?alterados_desde=2026-11-01T00%3A00%3A00-03%3A00"
		if serveResource(catalogHandler(service), "clientes", path).Code != 503 {
			t.Errorf("incomplete change page was accepted: %#v", page)
		}
	}
}

func TestPartnerListAuthorizationAndInputContract(t *testing.T) {
	limited := &fakeService{auth: map[string]any{"result": "limited", "retry_after": 30}}
	response := serveCatalog(catalogHandler(limited), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 429 || response.Header().Get("Retry-After") != "30" {
		t.Fatalf("rate response=%d %v", response.Code, response.Header())
	}
	for _, query := range []string{
		"?desde=bad", "?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=0", "?desde=2026-11-01T00%3A00%3A00-03%3A00&limite=",
	} {
		service := &fakeService{auth: map[string]any{"result": "ok"}}
		if serveCatalog(catalogHandler(service), "/api/v1/catalogo"+query).Code != 400 || len(service.calls) != 1 || service.calls[0].QueryValid {
			t.Errorf("%s did not preserve auth-before-query validation", query)
		}
	}
	unauthorized := &fakeService{auth: map[string]any{"result": "unauthorized"}}
	if serveCatalog(catalogHandler(unauthorized), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00").Code != 401 {
		t.Fatal("invalid key was not rejected")
	}
}

func TestPartnerListRejectsContractInvalidUUIDModesAndInstants(t *testing.T) {
	for _, value := range []string{
		`{"created_at":"2026-11-03T20:12:08.123456Z","id":"10000000-0000-0000-0000-000000000030"}`,
		`{"created_at":"2026-11-03T20:12:08.123456Z","id":"10000000-0000-4000-8000-000000000030","m":null}`,
		`{"created_at":"2026-11-03T20:12:08.123456Z","id":"10000000-0000-4000-8000-000000000030","m":""}`,
	} {
		cursor := base64.RawURLEncoding.EncodeToString([]byte(value))
		service := &fakeService{auth: map[string]any{"result": "ok"}}
		response := serveCatalog(catalogHandler(service), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00&cursor="+cursor)
		if response.Code != 400 {
			t.Errorf("invalid cursor %s status=%d", value, response.Code)
		}
	}
	for _, value := range []string{"2026-11-01T00:00:00,5Z", "2026-11-01t00:00:00Z", "2026-11-01T00:00:00z"} {
		if validInstant(value) {
			t.Errorf("invalid ISO timestamp was accepted: %s", value)
		}
	}
}

func TestPartnerListWithoutServiceIsUnavailable(t *testing.T) {
	response := serveCatalog(NewHandler(nil, Config{}), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00-03%3A00")
	if response.Code != 503 {
		t.Fatalf("status=%d", response.Code)
	}
}

func TestPartnerListMapsDatabaseCursorValidationToInvalidQuery(t *testing.T) {
	service := &fakeService{err: ErrInvalidQuery}
	response := serveCatalog(catalogHandler(service), "/api/v1/catalogo?desde=2026-11-01T00%3A00%3A00Z")
	if response.Code != 400 || !strings.Contains(response.Body.String(), "invalid_query") {
		t.Fatalf("status=%d body=%s, want 400 invalid_query", response.Code, response.Body.String())
	}
}

func TestProductLookupPreservesContractAndAuthorizationInput(t *testing.T) {
	service := &fakeService{auth: map[string]any{"result": "ok"}, productResult: json.RawMessage(`{"auth":{"result":"ok"},"product":{"id":"10000000-0000-4000-8000-000000000030","name":"QA","sku":"00123","brand":null,"barcode":"000202","price_cents":9900,"active":true,"cost_cents":5000}}`)}
	response := serveProduct(catalogHandler(service), "/api/v1/produtos?sku=%2000123%20")
	if response.Code != 200 || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("status=%d headers=%v body=%s", response.Code, response.Header(), response.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if _, leaked := body["cost_cents"]; leaked || body["sku"] != "00123" {
		t.Fatalf("unexpected product projection: %s", response.Body.String())
	}
	if len(service.productCalls) != 1 || !service.productCalls[0].QueryValid || service.productCalls[0].SKU != "00123" || service.productCalls[0].KeyHash == "" || service.productCalls[0].OriginHash == "" {
		t.Fatalf("unexpected product call: %#v", service.productCalls)
	}
}

func TestProductLookupKeepsAuthBeforeInvalidQueryAndNotFoundShape(t *testing.T) {
	invalid := &fakeService{auth: map[string]any{"result": "ok"}, productResult: json.RawMessage(`{"auth":{"result":"ok"},"query_invalid":true}`)}
	response := serveProduct(catalogHandler(invalid), "/api/v1/produtos?sku=bad%00sku")
	if response.Code != 400 || !strings.Contains(response.Body.String(), "invalid_query") || len(invalid.productCalls) != 1 || invalid.productCalls[0].QueryValid {
		t.Fatalf("invalid SKU was not delegated after auth: status=%d calls=%#v body=%s", response.Code, invalid.productCalls, response.Body.String())
	}
	notFound := &fakeService{auth: map[string]any{"result": "ok"}, productResult: json.RawMessage(`{"auth":{"result":"ok"},"product":null}`)}
	response = serveProduct(catalogHandler(notFound), "/api/v1/produtos?sku=missing")
	if response.Code != 404 || !strings.Contains(response.Body.String(), "product_not_found") {
		t.Fatalf("missing product shape changed: status=%d body=%s", response.Code, response.Body.String())
	}
}

func TestProductLookupUsesNextUTF16LengthLimit(t *testing.T) {
	service := &fakeService{auth: map[string]any{"result": "ok"}, productResult: json.RawMessage(`{"auth":{"result":"ok"},"query_invalid":true}`)}
	response := serveProduct(catalogHandler(service), "/api/v1/produtos?sku="+strings.Repeat("%F0%9F%98%80", 31))
	if response.Code != 400 || len(service.productCalls) != 1 || service.productCalls[0].QueryValid {
		t.Fatalf("SKU exceeding 60 UTF-16 code units was accepted: status=%d calls=%#v body=%s", response.Code, service.productCalls, response.Body.String())
	}
}

func TestProductLookupUsesECMAScriptTrimWhitespace(t *testing.T) {
	service := &fakeService{auth: map[string]any{"result": "ok"}, productResult: json.RawMessage(`{"auth":{"result":"ok"},"product":{"id":"10000000-0000-4000-8000-000000000030","name":"QA","sku":"QA-LIST-2","brand":null,"barcode":null,"price_cents":100,"active":true}}`)}
	response := serveProduct(catalogHandler(service), "/api/v1/produtos?sku=%EF%BB%BFQA-LIST-2%EF%BB%BF")
	if response.Code != 200 || len(service.productCalls) != 1 || service.productCalls[0].SKU != "QA-LIST-2" {
		t.Fatalf("ECMAScript BOM trim changed: status=%d calls=%#v body=%s", response.Code, service.productCalls, response.Body.String())
	}

	invalid := &fakeService{auth: map[string]any{"result": "ok"}, productResult: json.RawMessage(`{"auth":{"result":"ok"},"query_invalid":true}`)}
	response = serveProduct(catalogHandler(invalid), "/api/v1/produtos?sku=%C2%85QA")
	if response.Code != 400 || len(invalid.productCalls) != 1 || invalid.productCalls[0].QueryValid {
		t.Fatalf("non-ECMAScript C1 whitespace was trimmed: status=%d calls=%#v body=%s", response.Code, invalid.productCalls, response.Body.String())
	}
}

func TestPartnerLookupsKeepSafeProjectionAndCacheContract(t *testing.T) {
	customer := &fakeService{auth: map[string]any{"result": "ok"}, lookupResult: json.RawMessage(`{"auth":{"result":"ok"},"resource":{"id":"10000000-0000-4000-8000-000000000030","full_name":"QA","phone":"","email":null,"updated_at":"2026-11-03T20:12:08.123456Z","cpf":"19100000191","monthly_income_cents":500000}}`)}
	response := serveLookup(catalogHandler(customer), "clientes", "19100000191")
	if response.Code != 200 || response.Header().Get("Cache-Control") != "no-store" || len(customer.lookupCalls) != 1 || customer.lookupCalls[0].Resource != "clientes" || customer.lookupCalls[0].Value != "19100000191" {
		t.Fatalf("customer lookup changed: status=%d calls=%#v body=%s", response.Code, customer.lookupCalls, response.Body.String())
	}
	var customerBody map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &customerBody); err != nil {
		t.Fatal(err)
	}
	if _, leaked := customerBody["cpf"]; leaked {
		t.Fatalf("customer lookup leaked fields outside its projection: %s", response.Body.String())
	}

	request := &fakeService{auth: map[string]any{"result": "ok"}, lookupResult: json.RawMessage(`{"auth":{"result":"ok"},"resource":{"protocol":"CMP-2026-0001","status":"submitted","submitted_at":"2026-11-03T20:12:08.123456Z","updated_at":"2026-11-03T20:12:08.123456Z","customer_id":"10000000-0000-4000-8000-000000000031"}}`)}
	response = serveLookup(catalogHandler(request), "solicitacoes", "cmp-2026-0001")
	if response.Code != 200 || response.Header().Get("Cache-Control") != "no-store" || len(request.lookupCalls) != 1 || request.lookupCalls[0].Resource != "solicitacoes" {
		t.Fatalf("request lookup changed: status=%d calls=%#v body=%s", response.Code, request.lookupCalls, response.Body.String())
	}
	var requestBody map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &requestBody); err != nil {
		t.Fatal(err)
	}
	if _, leaked := requestBody["customer_id"]; leaked {
		t.Fatalf("request lookup leaked fields outside its projection: %s", response.Body.String())
	}
}

func TestPartnerLookupMapsInvalidQueryAndMissingResource(t *testing.T) {
	invalid := &fakeService{err: ErrInvalidQuery}
	response := serveLookup(catalogHandler(invalid), "clientes", "not-a-cpf")
	if response.Code != 400 || len(invalid.lookupCalls) != 1 {
		t.Fatalf("invalid lookup did not map to invalid_query: status=%d body=%s", response.Code, response.Body.String())
	}

	notFound := &fakeService{auth: map[string]any{"result": "ok"}, lookupResult: json.RawMessage(`{"auth":{"result":"ok"},"resource":null}`)}
	response = serveLookup(catalogHandler(notFound), "solicitacoes", "CMP-2026-0001")
	if response.Code != 404 || !strings.Contains(response.Body.String(), "resource_not_found") {
		t.Fatalf("missing lookup changed its problem shape: status=%d body=%s", response.Code, response.Body.String())
	}
}

func TestPartnerLookupPreservesAuthorizationResponses(t *testing.T) {
	tests := []struct {
		name       string
		auth       map[string]any
		status     int
		code       string
		retryAfter string
	}{
		{name: "unauthorized", auth: map[string]any{"result": "unauthorized"}, status: 401, code: "invalid_key"},
		{name: "forbidden", auth: map[string]any{"result": "forbidden"}, status: 403, code: "insufficient_scope"},
		{name: "limited", auth: map[string]any{"result": "limited", "retry_after": 30}, status: 429, code: "rate_limit", retryAfter: "30"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			service := &fakeService{auth: tt.auth}
			response := serveLookup(catalogHandler(service), "clientes", "19100000191")
			if response.Code != tt.status || !strings.Contains(response.Body.String(), `"code":"`+tt.code+`"`) || response.Header().Get("Retry-After") != tt.retryAfter {
				t.Fatalf("lookup authorization response changed: status=%d headers=%v body=%s", response.Code, response.Header(), response.Body.String())
			}
		})
	}
}
