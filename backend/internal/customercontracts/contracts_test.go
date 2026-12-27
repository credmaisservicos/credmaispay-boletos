package customercontracts

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

const testToken = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const testSale = "123e4567-e89b-12d3-a456-426614174000"

type fakeStore struct {
	value *Contract
	err   error
	calls *[]string
}

func (f fakeStore) Get(context.Context, string, string) (*Contract, error) {
	if f.calls != nil {
		*f.calls = append(*f.calls, "store")
	}
	return f.value, f.err
}

type fakeAuditor struct {
	err   error
	calls *[]string
}

func (f fakeAuditor) Audit(context.Context, string, string) error {
	if f.calls != nil {
		*f.calls = append(*f.calls, "audit")
	}
	return f.err
}

type fakeStorage struct {
	body  []byte
	calls *[]string
}

func (f fakeStorage) DownloadSaleContract(context.Context, string) (io.ReadCloser, error) {
	if f.calls != nil {
		*f.calls = append(*f.calls, "storage")
	}
	return io.NopCloser(strings.NewReader(string(f.body))), nil
}

func TestGetContractAuthorizesAuditsThenReadsAcceptedPDF(t *testing.T) {
	body := []byte("%PDF-original accepted contract")
	digestBytes := sha256.Sum256(body)
	digest := hex.EncodeToString(digestBytes[:])
	calls := []string{}
	contract := &Contract{Body: "1. COMPRA\nCliente: Teste", SHA256: strings.Repeat("a", 64), Version: 2, Status: "accepted", AcceptedPDFSHA256: &digest, AcceptedPDFPath: stringPointer("sales/contract.pdf")}
	handler := NewHandler(fakeStore{value: contract, calls: &calls}, fakeAuditor{calls: &calls}, fakeStorage{body: body, calls: &calls})
	request := httptest.NewRequest(http.MethodGet, "/api/cliente/contrato/"+testSale, nil)
	request.Header.Set("Authorization", "Bearer "+testToken)
	response := httptest.NewRecorder()
	router := chi.NewRouter()
	router.Get("/api/cliente/contrato/{saleId}", handler.Get)
	router.ServeHTTP(response, request)
	if response.Code != http.StatusOK || response.Header().Get("X-Contract-PDF-SHA256") != digest || response.Header().Get("Cache-Control") != "private, no-store" || response.Body.String() != string(body) {
		t.Fatalf("response = %d %v %q", response.Code, response.Header(), response.Body.String())
	}
	if strings.Join(calls, ",") != "store,audit,storage" {
		t.Fatalf("call order = %v", calls)
	}
}

func TestGetContractStopsBeforeAuditAndStorageWhenUnauthorized(t *testing.T) {
	calls := []string{}
	handler := NewHandler(fakeStore{value: nil, calls: &calls}, fakeAuditor{calls: &calls}, fakeStorage{calls: &calls})
	request := httptest.NewRequest(http.MethodGet, "/api/cliente/contrato/"+testSale, nil)
	request.Header.Set("Authorization", "Bearer "+testToken)
	router := chi.NewRouter()
	router.Get("/api/cliente/contrato/{saleId}", handler.Get)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusNotFound || strings.Join(calls, ",") != "store" {
		t.Fatalf("status/calls = %d %v", response.Code, calls)
	}
}

func TestGetContractAuditFailureDoesNotReadStorage(t *testing.T) {
	calls := []string{}
	handler := NewHandler(fakeStore{value: &Contract{Body: "body", SHA256: strings.Repeat("a", 64), Version: 1, Status: "pending"}, calls: &calls}, fakeAuditor{err: errors.New("audit unavailable"), calls: &calls}, fakeStorage{calls: &calls})
	request := httptest.NewRequest(http.MethodGet, "/api/cliente/contrato/"+testSale, nil)
	request.Header.Set("Authorization", "Bearer "+testToken)
	router := chi.NewRouter()
	router.Get("/api/cliente/contrato/{saleId}", handler.Get)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusServiceUnavailable || strings.Join(calls, ",") != "store,audit" {
		t.Fatalf("status/calls = %d %v", response.Code, calls)
	}
}

func TestRenderResponseRejectsMissingOrChangedAcceptedPDF(t *testing.T) {
	want := strings.Repeat("a", 64)
	contract := Contract{Body: "conteúdo", SHA256: strings.Repeat("b", 64), Version: 1, Status: "accepted", AcceptedPDFSHA256: &want}
	if _, _, err := renderResponse(contract, nil); err == nil {
		t.Fatal("missing immutable PDF was accepted")
	}
	if _, _, err := renderResponse(contract, []byte("%PDF-different")); err == nil {
		t.Fatal("changed immutable PDF was accepted")
	}
	body := []byte("%PDF-original")
	digest := sha256.Sum256(body)
	contract.AcceptedPDFSHA256 = stringPointer(hex.EncodeToString(digest[:]))
	_, actual, err := renderResponse(contract, body)
	if err != nil || actual != hex.EncodeToString(digest[:]) {
		t.Fatalf("digest = %q, error = %v", actual, err)
	}
}

func TestAcceptedContractWithoutImmutablePDFGeneratesStyledPDFInBrasiliaTime(t *testing.T) {
	acceptedAt := "2026-12-01T10:00:00Z"
	contract := Contract{Body: "1. COMPRA\nCliente: Maria", SHA256: strings.Repeat("c", 64), Version: 3, Status: "accepted", AcceptedAt: &acceptedAt, AcceptedName: stringPointer("Maria")}
	pdf := renderContract(contract)
	if !strings.HasPrefix(string(pdf), "%PDF-1.4") || !strings.HasSuffix(string(pdf), "%%EOF") {
		t.Fatal("generated contract is not a complete PDF")
	}
	for _, expected := range []string{"CredCompras", "1. COMPRA", "ACEITE", "01/12/2026, 07:00", "Vers"} {
		if !strings.Contains(string(pdf), expected) {
			t.Errorf("generated PDF does not contain %q", expected)
		}
	}
	longBody := strings.Repeat("1. COMPRA\nTexto de contrato com uma cláusula extensa.\n", 80)
	multipage := styledPDF("Termo", longBody, "CredCompras")
	if strings.Count(string(multipage), "/Type /Page ") < 2 {
		t.Fatal("long contract did not paginate")
	}
}

func TestRESTAuditorUsesServiceRoleAndCustomerSessionChannel(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/base/rest/v1/rpc/audit_customer_contract_access" {
			t.Errorf("request = %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("apikey") != "service-test-key" || r.Header.Get("Authorization") != "Bearer service-test-key" {
			t.Error("service authorization was not sent")
		}
		var payload map[string]string
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			t.Errorf("decode payload: %v", err)
		}
		if payload["p_token"] != testToken || payload["p_sale_id"] != testSale || payload["p_channel"] != "customer_session" {
			t.Errorf("payload = %v", payload)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	auditor, err := NewRESTAuditor(server.URL+"/base", "service-test-key", server.Client())
	if err != nil {
		t.Fatal(err)
	}
	if err := auditor.Audit(context.Background(), testToken, testSale); err != nil {
		t.Fatal(err)
	}
}

func TestRESTAuditorMapsP0002ToNotFound(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = fmt.Fprint(w, `{"code":"P0002"}`)
	}))
	defer server.Close()
	auditor, err := NewRESTAuditor(server.URL, "service-test-key", server.Client())
	if err != nil {
		t.Fatal(err)
	}
	if err := auditor.Audit(context.Background(), testToken, testSale); !errors.Is(err, ErrNotFound) {
		t.Fatalf("audit error = %v", err)
	}
}

func stringPointer(value string) *string { return &value }
