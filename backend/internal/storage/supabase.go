package storage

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
	"unicode"
)

const attachmentBucket = "customer-attachments"

type Supabase struct {
	baseURL    *url.URL
	serviceKey string
	client     *http.Client
}

func NewSupabase(baseURL, serviceKey string, client *http.Client) (*Supabase, error) {
	base, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || (base.Scheme != "https" && base.Scheme != "http") || base.Host == "" || base.User != nil || base.RawQuery != "" || base.Fragment != "" {
		return nil, errors.New("invalid Supabase URL for private storage")
	}
	if strings.TrimSpace(serviceKey) == "" {
		return nil, errors.New("Supabase private storage key is required")
	}
	if client == nil {
		client = &http.Client{
			Timeout: 30 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		}
	}
	return &Supabase{baseURL: base, serviceKey: serviceKey, client: client}, nil
}

func (s *Supabase) CreateSignedURL(ctx context.Context, objectPath string, expiresIn int) (string, error) {
	return s.CreateSignedURLInBucket(ctx, attachmentBucket, objectPath, expiresIn)
}

func (s *Supabase) CreateStoreRegistrationSignedURL(ctx context.Context, objectPath string, expiresIn int) (string, error) {
	return s.CreateSignedURLInBucket(ctx, "store-registration-documents", objectPath, expiresIn)
}

func (s *Supabase) CreateApplicationDocumentSignedURL(ctx context.Context, objectPath string, expiresIn int) (string, error) {
	return s.CreateSignedURLInBucket(ctx, "application-documents", objectPath, expiresIn)
}

func (s *Supabase) CreateStoreTermsRepresentationSignedURL(ctx context.Context, objectPath string, expiresIn int) (string, error) {
	signedURL, err := s.CreateSignedURLInBucket(ctx, "store-terms-representation", objectPath, expiresIn)
	if err != nil {
		return "", err
	}
	parsed, err := url.Parse(signedURL)
	if err != nil {
		return "", errors.New("storage returned an invalid store terms URL")
	}
	query := parsed.Query()
	query.Set("download", "")
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func (s *Supabase) CreateContractIdentitySignedURL(ctx context.Context, objectPath string, expiresIn int) (string, error) {
	signedURL, err := s.CreateSignedURLInBucket(ctx, "contract-identity", objectPath, expiresIn)
	if err != nil {
		return "", err
	}
	parsed, err := url.Parse(signedURL)
	if err != nil {
		return "", errors.New("storage returned an invalid contract identity URL")
	}
	query := parsed.Query()
	query.Set("download", "")
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func (s *Supabase) CreateSignedURLInBucket(ctx context.Context, bucket, objectPath string, expiresIn int) (string, error) {
	if expiresIn < 1 || expiresIn > 120 {
		return "", errors.New("invalid signed URL lifetime")
	}
	endpoint, err := s.objectURLInBucket("sign", bucket, objectPath)
	if err != nil {
		return "", err
	}
	body, err := json.Marshal(struct {
		ExpiresIn int `json:"expiresIn"`
	}{ExpiresIn: expiresIn})
	if err != nil {
		return "", errors.New("could not encode signed URL request")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", errors.New("could not create signed URL request")
	}
	s.authorize(request)
	request.Header.Set("Content-Type", "application/json")
	response, err := s.client.Do(request)
	if err != nil {
		return "", errors.New("storage signing request failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return "", errors.New("storage signing request was rejected")
	}
	var payload struct {
		SignedURL string `json:"signedURL"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 16*1024)).Decode(&payload); err != nil || payload.SignedURL == "" {
		return "", errors.New("storage returned an invalid signed URL")
	}
	return s.resolveSignedURL(payload.SignedURL, endpoint)
}

func (s *Supabase) Download(ctx context.Context, objectPath string) (io.ReadCloser, error) {
	return s.downloadFromBucket(ctx, attachmentBucket, objectPath)
}

// DownloadSaleContract reads an object only from the private contract bucket.
func (s *Supabase) DownloadSaleContract(ctx context.Context, objectPath string) (io.ReadCloser, error) {
	return s.downloadFromBucket(ctx, "sale-contracts", objectPath)
}

func (s *Supabase) downloadFromBucket(ctx context.Context, bucket, objectPath string) (io.ReadCloser, error) {
	endpoint, err := s.objectURLInBucket("authenticated", bucket, objectPath)
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, errors.New("could not create storage download request")
	}
	s.authorize(request)
	response, err := s.client.Do(request)
	if err != nil {
		return nil, errors.New("storage download request failed")
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		_ = response.Body.Close()
		return nil, errors.New("storage download request was rejected")
	}
	return response.Body, nil
}

func (s *Supabase) Upload(ctx context.Context, objectPath, mime string, body io.Reader) error {
	endpoint, err := s.objectURL("upload", objectPath)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, body)
	if err != nil {
		return errors.New("could not create storage upload request")
	}
	s.authorize(request)
	request.Header.Set("Content-Type", mime)
	request.Header.Set("x-upsert", "false")
	response, err := s.client.Do(request)
	if err != nil {
		return errors.New("storage upload request failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return errors.New("storage upload request was rejected")
	}
	return nil
}

func (s *Supabase) Remove(ctx context.Context, objectPath string) error {
	endpoint, err := s.bucketURL()
	if err != nil {
		return err
	}
	body, err := json.Marshal(struct {
		Prefixes []string `json:"prefixes"`
	}{Prefixes: []string{objectPath}})
	if err != nil {
		return errors.New("could not encode storage removal request")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, bytes.NewReader(body))
	if err != nil {
		return errors.New("could not create storage removal request")
	}
	s.authorize(request)
	request.Header.Set("Content-Type", "application/json")
	response, err := s.client.Do(request)
	if err != nil {
		return errors.New("storage removal request failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return errors.New("storage removal request was rejected")
	}
	return nil
}

func (s *Supabase) authorize(request *http.Request) {
	request.Header.Set("apikey", s.serviceKey)
	request.Header.Set("Authorization", "Bearer "+s.serviceKey)
}

func (s *Supabase) objectURL(action, objectPath string) (string, error) {
	return s.objectURLInBucket(action, attachmentBucket, objectPath)
}

func (s *Supabase) objectURLInBucket(action, bucket, objectPath string) (string, error) {
	if action != "sign" && action != "authenticated" && action != "upload" {
		return "", errors.New("unsupported storage operation")
	}
	if bucket != attachmentBucket && bucket != "sale-contracts" && bucket != "store-registration-documents" && bucket != "application-documents" && bucket != "store-terms-representation" && bucket != "contract-identity" {
		return "", errors.New("unsupported private storage bucket")
	}
	if bucket == "sale-contracts" && action != "authenticated" {
		return "", errors.New("sale contracts support download only")
	}
	if bucket == "store-registration-documents" && action != "sign" {
		return "", errors.New("store registration documents support signing only")
	}
	if bucket == "application-documents" && action != "sign" {
		return "", errors.New("application documents support signing only")
	}
	if bucket == "store-terms-representation" && action != "sign" {
		return "", errors.New("store terms representations support signing only")
	}
	if bucket == "contract-identity" && action != "sign" {
		return "", errors.New("contract identity evidence supports signing only")
	}
	segments := strings.Split(objectPath, "/")
	if len(segments) == 0 {
		return "", errors.New("invalid storage object path")
	}
	escaped := make([]string, 0, len(segments))
	for _, segment := range segments {
		if segment == "" || segment == "." || segment == ".." || strings.Contains(segment, `\`) || strings.IndexFunc(segment, unicode.IsControl) >= 0 {
			return "", errors.New("invalid storage object path")
		}
		escaped = append(escaped, url.PathEscape(segment))
	}
	basePath := strings.TrimRight(s.baseURL.EscapedPath(), "/")
	rawPath := basePath + "/storage/v1/object/"
	if action != "upload" {
		rawPath += action + "/"
	}
	rawPath += bucket + "/" + strings.Join(escaped, "/")
	decodedPath, err := url.PathUnescape(rawPath)
	if err != nil {
		return "", errors.New("invalid storage object path")
	}
	endpoint := &url.URL{Scheme: s.baseURL.Scheme, Host: s.baseURL.Host, Path: decodedPath, RawPath: rawPath}
	return endpoint.String(), nil
}

func (s *Supabase) bucketURL() (string, error) {
	basePath := strings.TrimRight(s.baseURL.EscapedPath(), "/")
	rawPath := basePath + "/storage/v1/object/" + attachmentBucket
	decodedPath, err := url.PathUnescape(rawPath)
	if err != nil {
		return "", errors.New("invalid storage bucket path")
	}
	endpoint := &url.URL{Scheme: s.baseURL.Scheme, Host: s.baseURL.Host, Path: decodedPath, RawPath: rawPath}
	return endpoint.String(), nil
}

func (s *Supabase) resolveSignedURL(raw, expectedEndpoint string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.User != nil || parsed.Fragment != "" {
		return "", errors.New("storage returned an invalid signed URL")
	}
	expected, err := url.Parse(expectedEndpoint)
	if err != nil {
		return "", errors.New("could not validate the signed URL")
	}
	base := *s.baseURL
	base.Path = strings.TrimRight(base.Path, "/")
	base.RawPath = strings.TrimRight(base.EscapedPath(), "/")
	if parsed.IsAbs() {
		if parsed.Scheme != base.Scheme || !strings.EqualFold(parsed.Host, base.Host) || parsed.EscapedPath() != expected.EscapedPath() {
			return "", errors.New("storage returned a signed URL for another host")
		}
		return parsed.String(), nil
	}
	if parsed.Host != "" {
		return "", errors.New("storage returned a signed URL for another host")
	}
	if strings.HasPrefix(parsed.EscapedPath(), "/object/sign/") {
		parsed.Path = "/storage/v1" + parsed.Path
		parsed.RawPath = "/storage/v1" + parsed.EscapedPath()
	} else if !strings.HasPrefix(parsed.EscapedPath(), strings.TrimRight(base.EscapedPath(), "/")+"/storage/v1/object/sign/") {
		return "", errors.New("storage returned an unexpected signed URL path")
	}
	if parsed.EscapedPath() != expected.EscapedPath() {
		return "", errors.New("storage returned a signed URL for another object")
	}
	base.Path = parsed.Path
	base.RawPath = parsed.RawPath
	base.RawQuery = parsed.RawQuery
	return base.String(), nil
}
