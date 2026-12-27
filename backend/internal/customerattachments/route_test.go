package customerattachments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

const testToken = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const testID = "123e4567-e89b-12d3-a456-426614174000"

type fakeAccess struct { path *string; err error; calls *[]string }
func (f fakeAccess) Authorize(context.Context, string, string) (*string, error) { if f.calls != nil { *f.calls = append(*f.calls, "access") }; return f.path, f.err }

type fakeSigner struct { url string; err error; path string; lifetime int; calls *[]string }
func (f *fakeSigner) CreateSignedURL(_ context.Context, path string, lifetime int) (string, error) {
	if f.calls != nil { *f.calls = append(*f.calls, "sign") }
	f.path, f.lifetime = path, lifetime
	return f.url, f.err
}

func attachmentRouter(handler *Handler) *chi.Mux {
	router := chi.NewRouter()
	router.Get("/api/cliente/anexo/{id}", handler.Get)
	return router
}

func TestGetAttachmentAuthorizesBeforeSigningAndRedirectsForSixtySeconds(t *testing.T) {
	calls := []string{}
	path := "requests/123e4567-e89b-12d3-a456-426614174000/223e4567-e89b-12d3-a456-426614174000.pdf"
	signer := &fakeSigner{url: "https://supabase.example.test/storage/v1/object/sign/customer-attachments/file.pdf?token=private", calls: &calls}
	handler := NewHandler(fakeAccess{path: &path, calls: &calls}, signer)
	request := httptest.NewRequest(http.MethodGet, "/api/cliente/anexo/"+testID, nil)
	request.Header.Set("Authorization", "Bearer "+testToken)
	response := httptest.NewRecorder()
	attachmentRouter(handler).ServeHTTP(response, request)
	if response.Code != http.StatusFound || response.Header().Get("Location") != signer.url || response.Header().Get("Cache-Control") != "no-store, private" || response.Header().Get("Referrer-Policy") != "no-referrer" || response.Header().Get("X-Robots-Tag") != "noindex" || response.Header().Get("X-Go-Attachment-Audited") != "1" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
	if strings.Join(calls, ",") != "access,sign" || signer.path != path || signer.lifetime != 60 { t.Fatalf("calls/path/lifetime = %v %q %d", calls, signer.path, signer.lifetime) }
}

func TestGetAttachmentPreservesAuthorizationRetentionAndSigningOutcomes(t *testing.T) {
	for _, test := range []struct { name string; path *string; accessErr, signErr error; wantStatus int; wantAudit bool }{
		{name: "unknown file", wantStatus: http.StatusNotFound},
		{name: "retention removed", path: stringPointer(retentionRemoved), wantStatus: http.StatusGone, wantAudit: true},
		{name: "authorization outage", accessErr: errors.New("unavailable"), wantStatus: http.StatusServiceUnavailable},
		{name: "signing outage", path: stringPointer("requests/file.pdf"), signErr: errors.New("unavailable"), wantStatus: http.StatusServiceUnavailable, wantAudit: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			calls := []string{}
			signer := &fakeSigner{url: "https://supabase.example.test/signed", err: test.signErr, calls: &calls}
			handler := NewHandler(fakeAccess{path: test.path, err: test.accessErr, calls: &calls}, signer)
			request := httptest.NewRequest(http.MethodGet, "/api/cliente/anexo/"+testID, nil)
			request.Header.Set("Authorization", "Bearer "+testToken)
			response := httptest.NewRecorder()
			attachmentRouter(handler).ServeHTTP(response, request)
			if response.Code != test.wantStatus { t.Fatalf("status = %d, want %d", response.Code, test.wantStatus) }
			if (response.Header().Get("X-Go-Attachment-Audited") == "1") != test.wantAudit { t.Fatalf("audit marker = %q", response.Header().Get("X-Go-Attachment-Audited")) }
		})
	}
}

func TestGetAttachmentRejectsMalformedSessionAndIDBeforeAccess(t *testing.T) {
	calls := []string{}
	handler := NewHandler(fakeAccess{path: stringPointer("requests/file.pdf"), calls: &calls}, &fakeSigner{url: "https://supabase.example.test/signed", calls: &calls})
	for _, test := range []struct { path string; token string; status int }{
		{path: "/api/cliente/anexo/"+testID, status: http.StatusUnauthorized},
		{path: "/api/cliente/anexo/not-a-uuid", token: testToken, status: http.StatusBadRequest},
	} {
		request := httptest.NewRequest(http.MethodGet, test.path, nil)
		if test.token != "" { request.Header.Set("Authorization", "Bearer "+test.token) }
		response := httptest.NewRecorder()
		attachmentRouter(handler).ServeHTTP(response, request)
		if response.Code != test.status { t.Fatalf("%s status = %d, want %d", test.path, response.Code, test.status) }
	}
	if len(calls) != 0 { t.Fatalf("malformed requests reached dependencies: %v", calls) }
}

func TestRESTAccessCallsTheAuditedCustomerRPCWithServiceRole(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/base/rest/v1/rpc/customer_attachment_access" { t.Errorf("request = %s %s", r.Method, r.URL.Path) }
		if r.Header.Get("apikey") != "service-test-key" || r.Header.Get("Authorization") != "Bearer service-test-key" { t.Error("service authorization was not sent") }
		var payload map[string]string
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil { t.Errorf("decode payload: %v", err) }
		if payload["p_token"] != testToken { t.Errorf("token = %q", payload["p_token"]) }
		if payload["p_id"] == testID { _, _ = fmt.Fprint(w, `"requests/file.pdf"`) } else { _, _ = fmt.Fprint(w, "null") }
	}))
	defer server.Close()
	access, err := NewRESTAccess(server.URL+"/base", "service-test-key", server.Client())
	if err != nil { t.Fatal(err) }
	path, err := access.Authorize(context.Background(), testToken, testID)
	if err != nil || path == nil || *path != "requests/file.pdf" { t.Fatalf("path/error = %v, %v", path, err) }
	missing, err := access.Authorize(context.Background(), testToken, "123e4567-e89b-12d3-a456-426614174001")
	if err != nil || missing != nil { t.Fatalf("null path/error = %v, %v", missing, err) }
}

func stringPointer(value string) *string { return &value }
