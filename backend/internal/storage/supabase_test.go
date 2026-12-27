package storage

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSupabaseStorageSigningAndDownload(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if request.Header.Get("apikey") != "private-test-key" || request.Header.Get("Authorization") != "Bearer private-test-key" {
			t.Errorf("service authorization headers were not sent")
		}
		switch request.Method + " " + request.URL.Path {
		case "POST /storage/v1/object/sign/customer-attachments/requests/request-id/file name.pdf":
			var body string
			contents, err := io.ReadAll(request.Body)
			if err != nil {
				t.Errorf("read signing body: %v", err)
			}
			body = string(contents)
			if body != `{"expiresIn":120}` {
				t.Errorf("signing body = %q", body)
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"signedURL":"/object/sign/customer-attachments/requests/request-id/file%20name.pdf?token=test"}`)
		case "GET /storage/v1/object/authenticated/customer-attachments/12345678901/file.pdf":
			_, _ = io.WriteString(w, "synthetic attachment")
		default:
			t.Errorf("unexpected Storage request: %s %s", request.Method, request.URL.Path)
			http.NotFound(w, request)
		}
	}))
	defer server.Close()

	client, err := NewSupabase(server.URL, "private-test-key", server.Client())
	if err != nil {
		t.Fatal("create test storage client")
	}
	signed, err := client.CreateSignedURL(context.Background(), "requests/request-id/file name.pdf", 120)
	if err != nil {
		t.Fatalf("CreateSignedURL() error = %v", err)
	}
	if signed != server.URL+"/storage/v1/object/sign/customer-attachments/requests/request-id/file%20name.pdf?token=test" {
		t.Fatalf("signed URL = %q", signed)
	}

	body, err := client.Download(context.Background(), "12345678901/file.pdf")
	if err != nil {
		t.Fatalf("Download() error = %v", err)
	}
	defer body.Close()
	contents, err := io.ReadAll(body)
	if err != nil || string(contents) != "synthetic attachment" {
		t.Fatalf("download = %q, %v", contents, err)
	}
}

func TestSupabaseStorageRejectsUnsafePathsAndForeignSignedURL(t *testing.T) {
	client, err := NewSupabase("https://storage.example.test", "private-test-key", nil)
	if err != nil {
		t.Fatal("create storage client")
	}
	if _, err := client.objectURL("sign", "requests/../private.pdf"); err == nil {
		t.Fatal("object path traversal was accepted")
	}
	expected := "https://storage.example.test/storage/v1/object/sign/customer-attachments/file.pdf"
	if _, err := client.resolveSignedURL("https://attacker.example.test/storage/v1/object/sign/customer-attachments/file.pdf?token=x", expected); err == nil {
		t.Fatal("signed URL for another host was accepted")
	}
	if _, err := client.resolveSignedURL("/unexpected/file.pdf", expected); err == nil {
		t.Fatal("unexpected signed URL path was accepted")
	}
	if _, err := client.resolveSignedURL("", expected); err == nil {
		t.Fatal("empty signed URL was accepted")
	}
	if _, err := client.resolveSignedURL("/object/sign/customer-attachments/other.pdf?token=x", expected); err == nil {
		t.Fatal("signed URL for another object was accepted")
	}
}
