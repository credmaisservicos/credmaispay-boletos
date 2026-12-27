package customeridentity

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
)

type Info struct {
	State    string  `json:"state"`
	Previous *string `json:"previous"`
}

type Access interface {
	Info(context.Context, string, string) (*Info, error)
}

type RESTAccess struct {
	endpoint string
	key      string
	client   *http.Client
}

var tokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
var saleIDPattern = regexp.MustCompile(`(?i)^[0-9a-f-]{36}$`)

type Handler struct {
	access Access
}

func NewHandler(access Access) *Handler { return &Handler{access: access} }

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	noStore := "no-store, private"
	w.Header().Set("Cache-Control", noStore)
	token := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	if !tokenPattern.MatchString(token) {
		writeError(w, http.StatusUnauthorized, "invalid_session")
		return
	}
	saleID := r.URL.Query().Get("sale_id")
	if !saleIDPattern.MatchString(saleID) {
		writeError(w, http.StatusBadRequest, "invalid")
		return
	}
	if h.access == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	info, err := h.access.Info(r.Context(), token, saleID)
	if err != nil || info == nil || strings.TrimSpace(info.State) == "" {
		writeError(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	if info.State == "invalid_session" {
		writeError(w, http.StatusUnauthorized, "invalid_session")
		return
	}
	if info.State == "closed" {
		writeError(w, http.StatusConflict, "closed")
		return
	}
	state := info.State
	if state == "collect" && info.Previous != nil && *info.Previous == "expired" {
		state = "expired"
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(struct {
		State string `json:"state"`
	}{State: state})
}

func writeError(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(struct {
		Error string `json:"error"`
	}{Error: code})
}

func NewRESTAccess(baseURL, serviceKey string, client *http.Client) (*RESTAccess, error) {
	base, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || (base.Scheme != "https" && base.Scheme != "http") || base.Host == "" || base.User != nil || base.RawQuery != "" || base.Fragment != "" || strings.TrimSpace(serviceKey) == "" {
		return nil, errors.New("invalid customer identity status configuration")
	}
	base.Path = strings.TrimRight(base.Path, "/") + "/rest/v1/rpc/customer_contract_face_capture_info"
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	return &RESTAccess{endpoint: base.String(), key: serviceKey, client: client}, nil
}

func (a *RESTAccess) Info(ctx context.Context, token, saleID string) (*Info, error) {
	body, err := json.Marshal(struct {
		Token  string `json:"p_token"`
		SaleID string `json:"p_sale_id"`
	}{Token: token, SaleID: saleID})
	if err != nil {
		return nil, errors.New("could not encode customer identity status request")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, a.endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("could not create customer identity status request")
	}
	request.Header.Set("apikey", a.key)
	request.Header.Set("Authorization", "Bearer "+a.key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := a.client.Do(request)
	if err != nil {
		return nil, errors.New("customer identity status request failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, errors.New("customer identity status was refused")
	}
	var info *Info
	if err := json.NewDecoder(io.LimitReader(response.Body, 16*1024)).Decode(&info); err != nil || info == nil || strings.TrimSpace(info.State) == "" {
		return nil, errors.New("customer identity status returned an invalid response")
	}
	return info, nil
}
