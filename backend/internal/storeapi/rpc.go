package storeapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type RPC interface {
	Call(context.Context, string, any, any) error
}

type SupabaseRPC struct {
	baseURL *url.URL
	key     string
	client  *http.Client
}

type rpcError struct {
	Code string `json:"code"`
}

func NewSupabaseRPC(rawURL, key string, client *http.Client) (*SupabaseRPC, error) {
	base, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || (base.Scheme != "https" && base.Scheme != "http") || base.Host == "" || base.User != nil || base.RawQuery != "" || base.Fragment != "" || strings.TrimSpace(key) == "" {
		return nil, errors.New("invalid Supabase RPC configuration")
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	return &SupabaseRPC{baseURL: base, key: key, client: client}, nil
}

func (s *SupabaseRPC) Call(ctx context.Context, name string, args, result any) error {
	if name != "authorize_store_api_request" && name != "list_store_api_resources" && name != "list_store_api_changes" {
		return errors.New("unsupported Supabase RPC")
	}
	endpoint := *s.baseURL
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/rest/v1/rpc/" + name
	body, err := json.Marshal(args)
	if err != nil {
		return errors.New("could not encode Supabase RPC request")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(body))
	if err != nil {
		return errors.New("could not create Supabase RPC request")
	}
	req.Header.Set("apikey", s.key)
	req.Header.Set("Authorization", "Bearer "+s.key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return errors.New("Supabase RPC request failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var detail rpcError
		_ = json.NewDecoder(io.LimitReader(resp.Body, 16*1024)).Decode(&detail)
		if detail.Code != "" {
			return &RPCFailure{Code: detail.Code}
		}
		return errors.New("Supabase RPC request was rejected")
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2*1024*1024)).Decode(result); err != nil {
		return errors.New("Supabase RPC returned invalid JSON")
	}
	return nil
}

type RPCFailure struct{ Code string }

func (e *RPCFailure) Error() string { return "Supabase RPC failed" }
