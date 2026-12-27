package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
)

func TestLoadStoreAPIPoolIsOptionalButRejectsMalformedConfiguration(t *testing.T) {
	t.Setenv("STORE_API_DATABASE_URL", "")
	pool, err := loadStoreAPIPool(context.Background())
	if err != nil || pool != nil {
		t.Fatalf("unset store API pool = (%v, %v), want (nil, nil)", pool, err)
	}

	t.Setenv("STORE_API_DATABASE_URL", "not a postgres URL")
	pool, err = loadStoreAPIPool(context.Background())
	if err == nil || pool != nil {
		t.Fatalf("malformed store API URL = (%v, %v), want (nil, error)", pool, err)
	}
}

func TestLoadAuthVerifierFailsClosedWhenJWTConfigurationIsPartial(t *testing.T) {
	for _, name := range []string{
		"SUPABASE_JWT_MODE", "SUPABASE_JWT_ISSUER", "SUPABASE_JWT_AUDIENCE",
		"SUPABASE_JWT_ALGORITHMS", "SUPABASE_JWKS_URL", "SUPABASE_JWT_SECRET",
	} {
		t.Setenv(name, "")
	}
	verifier, err := loadAuthVerifier(context.Background())
	if err != nil || verifier != nil {
		t.Fatalf("unconfigured verifier = (%v, %v), want (nil, nil)", verifier, err)
	}

	t.Setenv("SUPABASE_JWT_MODE", "jwks")
	verifier, err = loadAuthVerifier(context.Background())
	if err == nil || verifier != nil {
		t.Fatalf("partial JWT configuration = (%v, %v), want (nil, error)", verifier, err)
	}
}

func TestRouterKeepsHealthAndConditionallyProtectsInsights(t *testing.T) {
	verifier, err := auth.NewHS256Verifier(auth.Config{
		Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated",
	}, strings.Repeat("test-only-secret-", 3))
	if err != nil {
		t.Fatal("create test verifier")
	}

	tests := []struct {
		name       string
		verifier   *auth.Verifier
		method     string
		path       string
		bearer     bool
		wantStatus int
	}{
		{name: "health route", path: "/healthz", wantStatus: http.StatusOK},
		{name: "partner API remains mounted and reports unavailable without its pool", path: "/api/v1/catalogo", wantStatus: http.StatusServiceUnavailable},
		{name: "partner SKU lookup remains mounted and reports unavailable without its pool", path: "/api/v1/produtos?sku=QA", wantStatus: http.StatusServiceUnavailable},
		{name: "partner product import remains mounted and reports unavailable without its pool", method: http.MethodPost, path: "/api/v1/produtos", wantStatus: http.StatusServiceUnavailable},
		{name: "partner customer import remains mounted and reports unavailable without its pool", method: http.MethodPost, path: "/api/v1/clientes", wantStatus: http.StatusServiceUnavailable},
		{name: "partner customer lookup remains mounted and reports unavailable without its pool", path: "/api/v1/clientes/19100000191", wantStatus: http.StatusServiceUnavailable},
		{name: "partner request lookup remains mounted and reports unavailable without its pool", path: "/api/v1/solicitacoes/CMP-2026-0001", wantStatus: http.StatusServiceUnavailable},
		{name: "insights disabled without JWT configuration", path: "/api/loja/home-insights", wantStatus: http.StatusNotFound},
		{name: "operator finance summary disabled without JWT configuration", path: "/api/operador/financeiro/resumo", wantStatus: http.StatusNotFound},
		{name: "operator receivables disabled without JWT configuration", path: "/api/operador/financeiro/recebimentos", wantStatus: http.StatusNotFound},
		{name: "customer calendar uses its own session token without JWT configuration", path: "/api/cliente/calendario", wantStatus: http.StatusUnauthorized},
		{name: "customer self export uses its own session token without JWT configuration", path: "/api/cliente/meus-dados", wantStatus: http.StatusUnauthorized},
		{name: "customer logout rejects missing custom session", method: http.MethodPost, path: "/api/cliente/sair", wantStatus: http.StatusUnauthorized},
		{name: "customer logout is mounted and reports unavailable without PostgreSQL", method: http.MethodPost, path: "/api/cliente/sair", bearer: true, wantStatus: http.StatusServiceUnavailable},
		{name: "customer self export uses its own session token without JWT configuration", path: "/api/cliente/meus-dados", wantStatus: http.StatusUnauthorized},
		{name: "customer contract rejects missing custom session", path: "/api/cliente/contrato/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusUnauthorized},
		{name: "customer contract is mounted and reports unavailable without PostgreSQL", path: "/api/cliente/contrato/123e4567-e89b-12d3-a456-426614174000", bearer: true, wantStatus: http.StatusServiceUnavailable},
		{name: "customer attachment rejects missing custom session", path: "/api/cliente/anexo/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusUnauthorized},
		{name: "customer attachment is mounted and reports unavailable without Supabase access", path: "/api/cliente/anexo/123e4567-e89b-12d3-a456-426614174000", bearer: true, wantStatus: http.StatusServiceUnavailable},
		{name: "customer identity status rejects missing custom session", path: "/api/cliente/aceite/identidade?sale_id=a0000000-0000-4000-8000-000000000001", wantStatus: http.StatusUnauthorized},
		{name: "customer identity status is mounted and reports unavailable without Supabase access", path: "/api/cliente/aceite/identidade?sale_id=a0000000-0000-4000-8000-000000000001", bearer: true, wantStatus: http.StatusServiceUnavailable},
		{name: "customer attachment upload remains mounted with Next-compatible redirect", method: http.MethodPost, path: "/api/cliente/anexo", bearer: true, wantStatus: http.StatusSeeOther},
		{name: "customer activity action rejects missing custom session", method: http.MethodPost, path: "/api/actions/customer/manage-activity", wantStatus: http.StatusUnauthorized},
		{name: "customer activity feed rejects missing custom session", method: http.MethodPost, path: "/api/actions/customer/activity-feed", wantStatus: http.StatusUnauthorized},
		{name: "customer session revoke rejects missing custom session", method: http.MethodPost, path: "/api/actions/customer/revoke-session", wantStatus: http.StatusUnauthorized},
		{name: "customer session list rejects missing custom session", method: http.MethodPost, path: "/api/actions/customer/session-list", wantStatus: http.StatusUnauthorized},
		{name: "operator attachment disabled without JWT configuration", path: "/api/operador/anexo/123e4567-e89b-12d3-a456-426614174001", wantStatus: http.StatusNotFound},
		{name: "store signup document disabled without JWT configuration", path: "/api/operador/cadastros/123e4567-e89b-12d3-a456-426614174001/cartao-cnpj", wantStatus: http.StatusNotFound},
		{name: "operator function audit document disabled without JWT configuration", path: "/api/operador/auditoria/documento/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusNotFound},
		{name: "store powers document disabled without JWT configuration", path: "/api/operador/lojas/poderes/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusNotFound},
		{name: "contract identity evidence disabled without JWT configuration", path: "/api/operador/identidade/123e4567-e89b-12d3-a456-426614174000/document", wantStatus: http.StatusNotFound},
		{name: "application document disabled without JWT configuration", path: "/api/documentos/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusNotFound},
		{name: "notification action disabled without JWT configuration", method: http.MethodPost, path: "/api/actions/notifications/read-all", wantStatus: http.StatusNotFound},
		{name: "notification selection action disabled without JWT configuration", method: http.MethodPost, path: "/api/actions/notifications/manage-selection", wantStatus: http.StatusNotFound},
		{name: "report preset action disabled without JWT configuration", method: http.MethodPost, path: "/api/actions/operator/report-presets", wantStatus: http.StatusNotFound},
		{name: "insights rejects missing bearer", verifier: verifier, path: "/api/loja/home-insights", wantStatus: http.StatusUnauthorized},
		{name: "operator finance summary rejects missing bearer", verifier: verifier, path: "/api/operador/financeiro/resumo", wantStatus: http.StatusUnauthorized},
		{name: "operator receivables reject missing bearer", verifier: verifier, path: "/api/operador/financeiro/recebimentos", wantStatus: http.StatusUnauthorized},
		{name: "operator attachment preserves forbidden response", verifier: verifier, path: "/api/operador/anexo/123e4567-e89b-12d3-a456-426614174001", wantStatus: http.StatusForbidden},
		{name: "store signup document preserves forbidden response", verifier: verifier, path: "/api/operador/cadastros/123e4567-e89b-12d3-a456-426614174001/cartao-cnpj", wantStatus: http.StatusForbidden},
		{name: "operator function audit document preserves forbidden response", verifier: verifier, path: "/api/operador/auditoria/documento/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusForbidden},
		{name: "store powers document preserves forbidden response", verifier: verifier, path: "/api/operador/lojas/poderes/123e4567-e89b-12d3-a456-426614174000", wantStatus: http.StatusForbidden},
		{name: "contract identity evidence preserves forbidden response", verifier: verifier, path: "/api/operador/identidade/123e4567-e89b-12d3-a456-426614174000/document", wantStatus: http.StatusForbidden},
		{name: "contract identity evidence rejects an invalid operator bearer", verifier: verifier, path: "/api/operador/identidade/123e4567-e89b-12d3-a456-426614174000/document", bearer: true, wantStatus: http.StatusForbidden},
		{name: "application document rejects an invalid bearer", verifier: verifier, path: "/api/documentos/123e4567-e89b-12d3-a456-426614174000", bearer: true, wantStatus: http.StatusForbidden},
		{name: "notification action rejects a missing bearer", verifier: verifier, method: http.MethodPost, path: "/api/actions/notifications/read-all", wantStatus: http.StatusUnauthorized},
		{name: "notification selection action rejects a missing bearer", verifier: verifier, method: http.MethodPost, path: "/api/actions/notifications/manage-selection", wantStatus: http.StatusUnauthorized},
		{name: "report preset action rejects a missing bearer", verifier: verifier, method: http.MethodPost, path: "/api/actions/operator/report-presets", wantStatus: http.StatusUnauthorized},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			method := test.method
			if method == "" {
				method = http.MethodGet
			}
			request := httptest.NewRequest(method, test.path, nil)
			if test.bearer {
				request.Header.Set("Authorization", "Bearer "+strings.Repeat("A", 43))
			}
			response := httptest.NewRecorder()
			newRouter(nil, nil, test.verifier, nil, nil, nil, nil, nil).ServeHTTP(response, request)
			if response.Code != test.wantStatus {
				t.Fatalf("status = %d, want %d", response.Code, test.wantStatus)
			}
		})
	}
}
