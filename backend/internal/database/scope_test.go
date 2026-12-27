package database

import (
	"net/http"
	"testing"
)

func TestRequestHeaderContext(t *testing.T) {
	const storeID = "123e4567-e89b-12d3-a456-426614174000"
	tests := []struct {
		name    string
		values  []string
		want    string
		wantErr error
	}{
		{name: "default unit", want: ""},
		{name: "explicit unit", values: []string{storeID}, want: storeID},
		{name: "invalid unit is rejected instead of falling back", values: []string{"invalid"}, wantErr: ErrInvalidActiveStore},
		{name: "duplicate header is rejected", values: []string{storeID, storeID}, wantErr: ErrInvalidActiveStore},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			headers := make(http.Header)
			for _, value := range test.values {
				headers.Add("x-active-store", value)
			}
			got, err := requestHeaderContext(headers)
			if err != test.wantErr {
				t.Fatalf("requestHeaderContext() error = %v, want %v", err, test.wantErr)
			}
			if err != nil {
				return
			}
			if got["x-active-store"] != test.want {
				t.Fatalf("active store = %q, want %q", got["x-active-store"], test.want)
			}
		})
	}
}
