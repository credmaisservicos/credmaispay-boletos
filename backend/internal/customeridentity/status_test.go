package customeridentity

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeAccess struct {
	info  *Info
	err   error
	calls int
}

func (f *fakeAccess) Info(context.Context, string, string) (*Info, error) {
	f.calls++
	return f.info, f.err
}

func TestHandlerGetPreservesCustomerStatusContract(t *testing.T) {
	tests := []struct {
		name       string
		token      string
		saleID     string
		info       *Info
		accessErr  error
		noAccess   bool
		wantStatus int
		wantBody   string
	}{
		{name: "missing token", saleID: "a0000000-0000-4000-8000-000000000001", wantStatus: http.StatusUnauthorized, wantBody: `{"error":"invalid_session"}`},
		{name: "invalid sale", token: strings.Repeat("A", 43), saleID: "bad", wantStatus: http.StatusBadRequest, wantBody: `{"error":"invalid"}`},
		{name: "unconfigured", token: strings.Repeat("A", 43), saleID: "a0000000-0000-4000-8000-000000000001", noAccess: true, wantStatus: http.StatusServiceUnavailable, wantBody: `{"error":"unavailable"}`},
		{name: "invalid session from RPC", token: strings.Repeat("A", 43), saleID: "a0000000-0000-4000-8000-000000000001", info: &Info{State: "invalid_session"}, wantStatus: http.StatusUnauthorized, wantBody: `{"error":"invalid_session"}`},
		{name: "closed contract", token: strings.Repeat("A", 43), saleID: "a0000000-0000-4000-8000-000000000001", info: &Info{State: "closed"}, wantStatus: http.StatusConflict, wantBody: `{"error":"closed"}`},
		{name: "expired prior capture", token: strings.Repeat("A", 43), saleID: "a0000000-0000-4000-8000-000000000001", info: &Info{State: "collect", Previous: stringPointer("expired")}, wantStatus: http.StatusOK, wantBody: `{"state":"expired"}`},
		{name: "RPC error", token: strings.Repeat("A", 43), saleID: "a0000000-0000-4000-8000-000000000001", accessErr: errors.New("unavailable"), wantStatus: http.StatusServiceUnavailable, wantBody: `{"error":"unavailable"}`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var access Access = &fakeAccess{info: test.info, err: test.accessErr}
			if test.noAccess {
				access = nil
			}
			handler := NewHandler(access)
			request := httptest.NewRequest(http.MethodGet, "/api/cliente/aceite/identidade?sale_id="+test.saleID, nil)
			if test.token != "" {
				request.Header.Set("Authorization", "Bearer "+test.token)
			}
			response := httptest.NewRecorder()
			handler.Get(response, request)
			if response.Code != test.wantStatus || strings.TrimSpace(response.Body.String()) != test.wantBody {
				t.Fatalf("response = (%d, %s), want (%d, %s)", response.Code, strings.TrimSpace(response.Body.String()), test.wantStatus, test.wantBody)
			}
			if response.Header().Get("Cache-Control") != "no-store, private" {
				t.Fatalf("cache-control = %q", response.Header().Get("Cache-Control"))
			}
			if test.wantStatus == http.StatusOK {
				var body map[string]any
				if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil || len(body) != 1 || body["state"] != "expired" {
					t.Fatalf("response leaked or changed status shape: %s", response.Body.String())
				}
			}
		})
	}
}

func TestRESTAccessCallsOnlyStatusRPCWithServiceAuthentication(t *testing.T) {
	const token = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	const saleID = "a0000000-0000-4000-8000-000000000001"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/rpc/customer_contract_face_capture_info" || r.Method != http.MethodPost {
			t.Fatalf("request = %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("apikey") != "service-test" || r.Header.Get("Authorization") != "Bearer service-test" {
			t.Fatal("service authentication headers were not sent")
		}
		var args map[string]string
		if err := json.NewDecoder(r.Body).Decode(&args); err != nil || args["p_token"] != token || args["p_sale_id"] != saleID {
			t.Fatalf("RPC args = %#v, error = %v", args, err)
		}
		_, _ = w.Write([]byte(`{"state":"collect","previous":"expired","document_path":"must-not-leak"}`))
	}))
	defer server.Close()

	access, err := NewRESTAccess(server.URL, "service-test", server.Client())
	if err != nil {
		t.Fatal(err)
	}
	info, err := access.Info(context.Background(), token, saleID)
	if err != nil || info == nil || info.State != "collect" || info.Previous == nil || *info.Previous != "expired" {
		t.Fatalf("info = %#v, error = %v", info, err)
	}
}

func stringPointer(value string) *string { return &value }
