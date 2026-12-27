package storage

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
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
		case "POST /storage/v1/object/sign/store-registration-documents/signup/123e4567-e89b-12d3-a456-426614174001.pdf":
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"signedURL":"/object/sign/store-registration-documents/signup/123e4567-e89b-12d3-a456-426614174001.pdf?token=private"}`)
		case "POST /storage/v1/object/sign/application-documents/applications/app/document.pdf":
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"signedURL":"/object/sign/application-documents/applications/app/document.pdf?token=audit"}`)
		case "POST /storage/v1/object/sign/store-terms-representation/stores/store/proof.pdf":
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"signedURL":"/object/sign/store-terms-representation/stores/store/proof.pdf?token=terms"}`)
		case "POST /storage/v1/object/sign/contract-identity/capture/document":
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"signedURL":"/object/sign/contract-identity/capture/document?token=identity"}`)
		case "GET /storage/v1/object/authenticated/customer-attachments/12345678901/file.pdf":
			_, _ = io.WriteString(w, "synthetic attachment")
		case "GET /storage/v1/object/authenticated/sale-contracts/sales/contract.pdf":
			_, _ = io.WriteString(w, "%PDF-private contract")
		case "POST /storage/v1/object/customer-attachments/requests/request-id/file.pdf":
			if request.Header.Get("Content-Type") != "application/pdf" || request.Header.Get("x-upsert") != "false" {
				t.Errorf("upload headers = %v", request.Header)
			}
			contents, err := io.ReadAll(request.Body)
			if err != nil || string(contents) != "%PDF-test" {
				t.Errorf("upload body = %q, %v", contents, err)
			}
			w.WriteHeader(http.StatusCreated)
		case "DELETE /storage/v1/object/customer-attachments":
			contents, err := io.ReadAll(request.Body)
			if err != nil || string(contents) != `{"prefixes":["requests/request-id/file.pdf"]}` {
				t.Errorf("remove body = %q, %v", contents, err)
			}
			w.WriteHeader(http.StatusOK)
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
	storeRegistrationURL, err := client.CreateStoreRegistrationSignedURL(context.Background(), "signup/123e4567-e89b-12d3-a456-426614174001.pdf", 60)
	if err != nil || storeRegistrationURL != server.URL+"/storage/v1/object/sign/store-registration-documents/signup/123e4567-e89b-12d3-a456-426614174001.pdf?token=private" {
		t.Fatalf("store registration signed URL = %q, %v", storeRegistrationURL, err)
	}
	applicationDocumentURL, err := client.CreateApplicationDocumentSignedURL(context.Background(), "applications/app/document.pdf", 60)
	if err != nil || applicationDocumentURL != server.URL+"/storage/v1/object/sign/application-documents/applications/app/document.pdf?token=audit" {
		t.Fatalf("application document signed URL = %q, %v", applicationDocumentURL, err)
	}
	storeTermsURL, err := client.CreateStoreTermsRepresentationSignedURL(context.Background(), "stores/store/proof.pdf", 60)
	if err != nil || storeTermsURL != server.URL+"/storage/v1/object/sign/store-terms-representation/stores/store/proof.pdf?download=&token=terms" {
		t.Fatalf("store terms representation signed URL = %q, %v", storeTermsURL, err)
	}
	identityURL, err := client.CreateContractIdentitySignedURL(context.Background(), "capture/document", 60)
	if err != nil || identityURL != server.URL+"/storage/v1/object/sign/contract-identity/capture/document?download=&token=identity" {
		t.Fatalf("contract identity signed URL = %q, %v", identityURL, err)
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
	contract, err := client.DownloadSaleContract(context.Background(), "sales/contract.pdf")
	if err != nil {
		t.Fatalf("DownloadSaleContract() error = %v", err)
	}
	contractBytes, err := io.ReadAll(contract)
	_ = contract.Close()
	if err != nil || string(contractBytes) != "%PDF-private contract" {
		t.Fatalf("contract download = %q, %v", contractBytes, err)
	}
	if err := client.Upload(context.Background(), "requests/request-id/file.pdf", "application/pdf", strings.NewReader("%PDF-test")); err != nil {
		t.Fatalf("Upload() error = %v", err)
	}
	if err := client.Remove(context.Background(), "requests/request-id/file.pdf"); err != nil {
		t.Fatalf("Remove() error = %v", err)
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
	if _, err := client.objectURLInBucket("upload", "sale-contracts", "sales/contract.pdf"); err == nil {
		t.Fatal("contract bucket upload was accepted")
	}
	if _, err := client.objectURLInBucket("upload", "store-registration-documents", "signup/contract.pdf"); err == nil {
		t.Fatal("store registration bucket upload was accepted")
	}
	if _, err := client.objectURLInBucket("upload", "application-documents", "applications/app/document.pdf"); err == nil {
		t.Fatal("application document bucket upload was accepted")
	}
	if _, err := client.objectURLInBucket("upload", "store-terms-representation", "stores/store/proof.pdf"); err == nil {
		t.Fatal("store terms representation bucket upload was accepted")
	}
	if _, err := client.objectURLInBucket("upload", "contract-identity", "capture/document"); err == nil {
		t.Fatal("contract identity bucket upload was accepted")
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
