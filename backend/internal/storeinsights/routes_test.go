package storeinsights

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestParseNullableInt(t *testing.T) {
	tests := []struct {
		name string
		json string
		want *int64
	}{
		{name: "missing", json: "", want: nil},
		{name: "null", json: "null", want: nil},
		{name: "integer", json: "922337203685477", want: int64Pointer(922337203685477)},
		{name: "fraction", json: "1.5", want: nil},
		{name: "invalid", json: "not-json", want: nil},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := parseNullableInt(json.RawMessage(test.json))
			if test.want == nil {
				if got != nil {
					t.Fatalf("parseNullableInt(%q) = %v, want nil", test.json, *got)
				}
				return
			}
			if got == nil || *got != *test.want {
				t.Fatalf("parseNullableInt(%q) = %v, want %d", test.json, got, *test.want)
			}
		})
	}
}

func int64Pointer(value int64) *int64 { return &value }

func TestGetRejectsRequestWithoutVerifiedPrincipal(t *testing.T) {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/api/loja/home-insights", nil)
	NewHandler(nil).Get(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want %d", recorder.Code, http.StatusUnauthorized)
	}
	if recorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("Cache-Control = %q, want no-store", recorder.Header().Get("Cache-Control"))
	}
}
