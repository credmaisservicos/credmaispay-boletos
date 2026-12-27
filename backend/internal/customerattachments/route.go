package customerattachments

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

const retentionRemoved = "__retention_removed__"

var tokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
var attachmentIDPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type Access interface {
	Authorize(context.Context, string, string) (*string, error)
}

type Signer interface {
	CreateSignedURL(context.Context, string, int) (string, error)
}

type Handler struct {
	access Access
	signer Signer
}

func NewHandler(access Access, signer Signer) *Handler {
	return &Handler{access: access, signer: signer}
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	headers := map[string]string{"Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex"}
	token := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	if !tokenPattern.MatchString(token) {
		writeText(w, http.StatusUnauthorized, "Entre no app para abrir o arquivo.", headers)
		return
	}
	id := chi.URLParam(r, "id")
	if !attachmentIDPattern.MatchString(id) {
		writeText(w, http.StatusBadRequest, "Arquivo inv\u00e1lido.", headers)
		return
	}
	if h.access == nil {
		writeText(w, http.StatusServiceUnavailable, "Servi\u00e7o indispon\u00edvel.", headers)
		return
	}
	path, err := h.access.Authorize(r.Context(), token, id)
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "N\u00e3o foi poss\u00edvel autorizar a abertura. Tente novamente.", headers)
		return
	}
	if path != nil && *path == retentionRemoved {
		w.Header().Set("X-Go-Attachment-Audited", "1")
		writeText(w, http.StatusGone, "Arquivo removido pela pol\u00edtica de reten\u00e7\u00e3o. O hist\u00f3rico foi preservado.", headers)
		return
	}
	if path == nil || *path == "" {
		writeText(w, http.StatusNotFound, "Arquivo n\u00e3o encontrado.", headers)
		return
	}
	if h.signer == nil {
		w.Header().Set("X-Go-Attachment-Audited", "1")
		writeText(w, http.StatusServiceUnavailable, "Servi\u00e7o indispon\u00edvel.", headers)
		return
	}
	signedURL, err := h.signer.CreateSignedURL(r.Context(), *path, 60)
	w.Header().Set("X-Go-Attachment-Audited", "1")
	if err != nil || signedURL == "" {
		writeText(w, http.StatusServiceUnavailable, "N\u00e3o foi poss\u00edvel abrir o arquivo. Tente novamente.", headers)
		return
	}
	for name, value := range headers {
		w.Header().Set(name, value)
	}
	w.Header().Set("Location", signedURL)
	w.WriteHeader(http.StatusFound)
}

type RESTAccess struct {
	endpoint string
	key      string
	client   *http.Client
}

func NewRESTAccess(baseURL, serviceKey string, client *http.Client) (*RESTAccess, error) {
	base, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || (base.Scheme != "https" && base.Scheme != "http") || base.Host == "" || base.User != nil || base.RawQuery != "" || base.Fragment != "" || strings.TrimSpace(serviceKey) == "" {
		return nil, errors.New("invalid Supabase attachment access configuration")
	}
	base.Path = strings.TrimRight(base.Path, "/") + "/rest/v1/rpc/customer_attachment_access"
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	return &RESTAccess{endpoint: base.String(), key: serviceKey, client: client}, nil
}

func (a *RESTAccess) Authorize(ctx context.Context, token, id string) (*string, error) {
	body, err := json.Marshal(struct {
		Token string `json:"p_token"`
		ID    string `json:"p_id"`
	}{Token: token, ID: id})
	if err != nil {
		return nil, errors.New("could not encode attachment access request")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, a.endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("could not create attachment access request")
	}
	request.Header.Set("apikey", a.key)
	request.Header.Set("Authorization", "Bearer "+a.key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := a.client.Do(request)
	if err != nil {
		return nil, errors.New("attachment access request failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, errors.New("attachment access was refused")
	}
	var path *string
	if err := json.NewDecoder(io.LimitReader(response.Body, 16*1024)).Decode(&path); err != nil {
		return nil, errors.New("attachment access returned an invalid path")
	}
	return path, nil
}

func writeText(w http.ResponseWriter, status int, message string, headers map[string]string) {
	for name, value := range headers {
		w.Header().Set(name, value)
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, message)
}
