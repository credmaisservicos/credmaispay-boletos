package customerattachments

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeRegistrar struct {
	decisions  []string
	calls      []registrationCall
	registered bool
	errors     []error
}

type registrationCall struct {
	token, requestID, previousID, path, mime string
	size                                     int
}

func (f *fakeRegistrar) Register(_ context.Context, token, requestID, previousID, path, mime string, size int) (string, error) {
	f.calls = append(f.calls, registrationCall{token: token, requestID: requestID, previousID: previousID, path: path, mime: mime, size: size})
	decision := ""
	if len(f.decisions) > 0 {
		decision = f.decisions[0]
		f.decisions = f.decisions[1:]
	}
	var err error
	if len(f.errors) > 0 {
		err = f.errors[0]
		f.errors = f.errors[1:]
	}
	return decision, err
}

func (f *fakeRegistrar) Registered(context.Context, string) (bool, error) { return f.registered, nil }

type fakeUploadStorage struct {
	path    string
	mime    string
	data    []byte
	err     error
	removed []string
}

func (f *fakeUploadStorage) Upload(_ context.Context, path, mime string, body io.Reader) error {
	f.path, f.mime = path, mime
	f.data, _ = io.ReadAll(body)
	return f.err
}

func (f *fakeUploadStorage) Remove(_ context.Context, path string) error {
	f.removed = append(f.removed, path)
	return nil
}

func TestPostCustomerAttachmentChecksSessionAndRegistersPrivateUpload(t *testing.T) {
	registrar := &fakeRegistrar{decisions: []string{"ready", "ok"}}
	storage := &fakeUploadStorage{}
	handler := NewUploadHandler(registrar, storage)
	request := customerUploadRequest(t, testToken, testID, "", "%PDF-test")
	response := httptest.NewRecorder()
	handler.Post(response, request)
	if response.Code != http.StatusSeeOther || response.Header().Get("Location") != "/cliente/atendimento?anexo=1" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
	if len(registrar.calls) != 2 || registrar.calls[0] != (registrationCall{token: testToken, requestID: testID}) ||
		registrar.calls[1].token != testToken || registrar.calls[1].requestID != testID || registrar.calls[1].path != storage.path ||
		registrar.calls[1].mime != "application/pdf" || registrar.calls[1].size != len("%PDF-test") {
		t.Fatalf("registration calls = %#v", registrar.calls)
	}
	if !strings.HasPrefix(storage.path, "requests/"+testID+"/") || !strings.HasSuffix(storage.path, ".pdf") || storage.mime != "application/pdf" || string(storage.data) != "%PDF-test" {
		t.Fatalf("stored upload = %q %q %q", storage.path, storage.mime, storage.data)
	}
	if len(storage.removed) != 0 {
		t.Fatalf("unexpected removals: %v", storage.removed)
	}
}

func TestPostCustomerAttachmentRejectsSessionAndPreflightBeforeStorage(t *testing.T) {
	for _, test := range []struct {
		name     string
		token    string
		decision string
		want     string
		calls    int
	}{
		{name: "missing session", decision: "ready", want: "erro", calls: 0},
		{name: "limit", token: testToken, decision: "too_many", want: "limite", calls: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			registrar := &fakeRegistrar{decisions: []string{test.decision}}
			storage := &fakeUploadStorage{}
			request := customerUploadRequest(t, test.token, testID, "", "%PDF-test")
			response := httptest.NewRecorder()
			NewUploadHandler(registrar, storage).Post(response, request)
			if response.Code != http.StatusSeeOther || response.Header().Get("Location") != "/cliente/atendimento?anexo="+test.want || storage.path != "" || len(registrar.calls) != test.calls {
				t.Fatalf("response = %d %v, storage path = %q", response.Code, response.Header(), storage.path)
			}
		})
	}
}

func TestPostCustomerAttachmentKeepsNextFileSizeFlag(t *testing.T) {
	registrar := &fakeRegistrar{decisions: []string{"ready"}}
	storage := &fakeUploadStorage{}
	request := customerUploadRequest(t, testToken, testID, "", strings.Repeat("x", maxCustomerAttachmentBytes+1))
	response := httptest.NewRecorder()
	NewUploadHandler(registrar, storage).Post(response, request)
	if response.Code != http.StatusSeeOther || response.Header().Get("Location") != "/cliente/atendimento?anexo=erro" || storage.path != "" {
		t.Fatalf("response = %d %v, storage path = %q", response.Code, response.Header(), storage.path)
	}
}

func TestPostCustomerAttachmentResolvesAmbiguousRegistration(t *testing.T) {
	registrar := &fakeRegistrar{decisions: []string{"ready", ""}, errors: []error{nil, fmt.Errorf("lost RPC response")}, registered: true}
	storage := &fakeUploadStorage{}
	request := customerUploadRequest(t, testToken, testID, "", "%PDF-test")
	response := httptest.NewRecorder()
	NewUploadHandler(registrar, storage).Post(response, request)
	if response.Code != http.StatusSeeOther || response.Header().Get("Location") != "/cliente/atendimento?anexo=1" {
		t.Fatalf("response = %d %v", response.Code, response.Header())
	}
}

func TestRESTRegistrarUsesServiceRoleAndExactRPCArguments(t *testing.T) {
	call := 0
	previousID := "223e4567-e89b-12d3-a456-426614174000"
	objectPath := "requests/" + testID + "/" + previousID + ".pdf"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost || request.URL.Path != "/base/rest/v1/rpc/register_customer_attachment_version" {
			t.Errorf("request = %s %s", request.Method, request.URL.Path)
		}
		if request.Header.Get("apikey") != "service-test-key" || request.Header.Get("Authorization") != "Bearer service-test-key" {
			t.Error("service role was not used")
		}
		var payload map[string]any
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			t.Errorf("decode payload: %v", err)
		}
		if call == 0 {
			if payload["p_token"] != testToken || payload["p_request_id"] != testID || payload["p_previous_id"] != previousID || payload["p_object_path"] != nil || payload["p_mime"] != nil || payload["p_size"] != nil {
				t.Errorf("preflight payload = %#v", payload)
			}
			_, _ = fmt.Fprint(w, `"ready"`)
		} else if payload["p_token"] != testToken || payload["p_request_id"] != testID || payload["p_previous_id"] != previousID || payload["p_object_path"] != objectPath || payload["p_mime"] != "application/pdf" || payload["p_size"] != float64(42) {
			t.Errorf("registration payload = %#v", payload)
			_, _ = fmt.Fprint(w, `"invalid"`)
		} else {
			_, _ = fmt.Fprint(w, `"ok"`)
		}
		call++
	}))
	defer server.Close()
	registrar, err := NewRESTRegistrar(server.URL+"/base", "service-test-key", server.Client())
	if err != nil {
		t.Fatal(err)
	}
	result, err := registrar.Register(context.Background(), testToken, testID, previousID, "", "", 0)
	if err != nil || result != "ready" {
		t.Fatalf("preflight Register() = %q, %v", result, err)
	}
	result, err = registrar.Register(context.Background(), testToken, testID, previousID, objectPath, "application/pdf", 42)
	if err != nil || result != "ok" || call != 2 {
		t.Fatalf("final Register() = %q, %v (calls %d)", result, err, call)
	}
}

func customerUploadRequest(t *testing.T, token, requestID, previousID, data string) *http.Request {
	t.Helper()
	var body bytes.Buffer
	multipartWriter := multipart.NewWriter(&body)
	_ = multipartWriter.WriteField("request_id", requestID)
	if previousID != "" {
		_ = multipartWriter.WriteField("previous_id", previousID)
	}
	file, err := multipartWriter.CreateFormFile("file", "document.pdf")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(file, data)
	if err := multipartWriter.Close(); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/cliente/anexo", &body)
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("Content-Type", multipartWriter.FormDataContentType())
	return request
}
