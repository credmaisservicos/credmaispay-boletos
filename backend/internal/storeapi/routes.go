package storeapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	credentialPattern = regexp.MustCompile(`(?i)^Bearer (cmp_(live|test)_[A-Za-z0-9_-]{43})$`)
	uuidPattern       = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	cursorPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{1,256}$`)
)

type Config struct{ SupabaseURL, SecretKey, Environment, AppURL, StoreHost, StoreHostAliases string }
type Handler struct {
	rpc    RPC
	config Config
}

func NewHandler(rpc RPC, config Config) *Handler { return &Handler{rpc: rpc, config: config} }

func (h *Handler) Catalog(w http.ResponseWriter, r *http.Request) {
	if h.rpc == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	keyID, authResult, retry := h.authorize(r, "produtos:ler")
	if authResult != "ok" {
		h.authProblem(w, authResult, retry)
		return
	}
	q := r.URL.Query()
	changes := q.Has("alterados_desde")
	sinceName := "desde"
	if changes {
		sinceName = "alterados_desde"
	}
	since := q.Get(sinceName)
	limitText := q.Get("limite")
	if !q.Has("limite") {
		limitText = "50"
	}
	limit, err := strconv.Atoi(limitText)
	cursorRaw := q.Get("cursor")
	var position *cursor
	if q.Has("cursor") {
		position = decodeCursor(cursorRaw)
	}
	if !validInstant(since) || err != nil || limit < 1 || limit > 100 || strconv.Itoa(limit) != limitText ||
		(q.Has("cursor") && (position == nil || position.Change != changes)) || (changes && q.Has("desde")) ||
		duplicateQuery(q, "desde", "alterados_desde", "limite", "cursor") {
		problem(w, 400, "invalid_query")
		return
	}
	args := map[string]any{"p_key_id": keyID, "p_resource": "produtos", "p_since": since, "p_limit": limit}
	function := "list_store_api_resources"
	if changes {
		function = "list_store_api_changes"
		args["p_after_at"], args["p_after_id"] = nil, nil
		if position != nil {
			args["p_after_at"], args["p_after_id"] = position.CreatedAt, position.ID
		}
	} else {
		args["p_before_at"], args["p_before_id"] = nil, nil
		if position != nil {
			args["p_before_at"], args["p_before_id"] = position.CreatedAt, position.ID
		}
	}
	var result struct {
		Data []struct {
			ID         string  `json:"id"`
			Name       string  `json:"name"`
			SKU        *string `json:"sku"`
			Brand      *string `json:"brand"`
			Barcode    *string `json:"barcode"`
			PriceCents int64   `json:"price_cents"`
			Kind       string  `json:"kind"`
			StockQty   *int64  `json:"stock_qty"`
			Active     bool    `json:"active"`
			CreatedAt  string  `json:"created_at"`
			UpdatedAt  string  `json:"updated_at"`
		} `json:"data"`
		NextPosition *cursor `json:"next_position"`
		HasMore      bool    `json:"has_more"`
	}
	if err := h.rpc.Call(r.Context(), function, args, &result); err != nil {
		var failure *RPCFailure
		if errors.As(err, &failure) && failure.Code == "42501" {
			problem(w, 403, "insufficient_scope")
			return
		}
		if errors.As(err, &failure) && failure.Code == "22023" {
			problem(w, 400, "invalid_query")
			return
		}
		problem(w, 503, "api_unavailable")
		return
	}
	if result.Data == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	for _, item := range result.Data {
		if !uuidPattern.MatchString(item.ID) || !validInstant(item.CreatedAt) || !validInstant(item.UpdatedAt) || item.PriceCents < 0 || item.PriceCents > 9007199254740991 || (item.Kind != "product" && item.Kind != "service") || (item.StockQty != nil && *item.StockQty < 0) {
			problem(w, 503, "api_unavailable")
			return
		}
	}
	next := ""
	if result.NextPosition != nil {
		if !uuidPattern.MatchString(result.NextPosition.ID) || !validInstant(result.NextPosition.CreatedAt) {
			problem(w, 503, "api_unavailable")
			return
		}
		encoded, _ := json.Marshal(result.NextPosition)
		if changes {
			encoded, _ = json.Marshal(struct {
				CreatedAt string `json:"created_at"`
				ID        string `json:"id"`
				Mode      string `json:"m"`
			}{result.NextPosition.CreatedAt, result.NextPosition.ID, "c"})
		}
		next = base64.RawURLEncoding.EncodeToString(encoded)
	} else if changes && position != nil {
		next = cursorRaw
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if changes {
		_ = json.NewEncoder(w).Encode(map[string]any{"data": result.Data, "next_cursor": nullIfEmpty(next), "has_more": result.HasMore})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"data": result.Data, "next_cursor": nullIfEmpty(next)})
}

type cursor struct {
	CreatedAt string `json:"created_at"`
	ID        string `json:"id"`
	Change    bool   `json:"-"`
	Mode      string `json:"m,omitempty"`
}

func decodeCursor(raw string) *cursor {
	if !cursorPattern.MatchString(raw) {
		return nil
	}
	data, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return nil
	}
	var value cursor
	if json.Unmarshal(data, &value) != nil || !validInstant(value.CreatedAt) || !uuidPattern.MatchString(value.ID) || (value.Mode != "" && value.Mode != "c") {
		return nil
	}
	value.Change = value.Mode == "c"
	return &value
}

func (h *Handler) authorize(r *http.Request, scope string) (string, string, int) {
	if !h.environmentAllowed() {
		return "", "unavailable", 0
	}
	match := credentialPattern.FindStringSubmatch(r.Header.Get("Authorization"))
	if len(match) != 3 || match[2] != h.config.Environment {
		return "", "unauthorized", 0
	}
	address := strings.TrimSpace(r.Header.Get("cf-connecting-ip"))
	ip := net.ParseIP(address)
	if ip == nil || strings.Contains(address, "%") {
		return "", "unavailable", 0
	}
	secret := []byte(h.config.SecretKey)
	keyHash := sha256.Sum256([]byte(match[1]))
	originMAC := hmac.New(sha256.New, secret)
	_, _ = originMAC.Write([]byte("store-api-origin:" + ip.String()))
	args := map[string]any{"p_key_hash": hex.EncodeToString(keyHash[:]), "p_origin_hash": hex.EncodeToString(originMAC.Sum(nil)), "p_environment": h.config.Environment, "p_scope": scope}
	var result struct {
		Result     string `json:"result"`
		KeyID      string `json:"key_id"`
		RetryAfter int    `json:"retry_after"`
	}
	if h.rpc.Call(r.Context(), "authorize_store_api_request", args, &result) != nil {
		return "", "unavailable", 0
	}
	if result.Result == "ok" && uuidPattern.MatchString(result.KeyID) {
		return result.KeyID, "ok", 0
	}
	return "", result.Result, result.RetryAfter
}

func (h *Handler) environmentAllowed() bool {
	if h.config.Environment != "test" && h.config.Environment != "live" {
		return false
	}
	app, err := url.Parse(h.config.AppURL)
	if err != nil || app.Hostname() == "" {
		return false
	}
	db, err := url.Parse(h.config.SupabaseURL)
	if err != nil || db.Hostname() == "" {
		return false
	}
	productionDB := db.Hostname() == "api.sejacredmais.com" || db.Hostname() == "api.credcompras.com"
	local := app.Hostname() == "localhost" || app.Hostname() == "127.0.0.1"
	qa := strings.HasPrefix(app.Hostname(), "qa-") && strings.EqualFold(app.Hostname(), h.config.StoreHost)
	if h.config.Environment == "test" {
		return !productionDB && (local || app.Scheme+"://"+app.Host == "https://staging.sejacredmais.com" || qa)
	}
	for _, host := range append([]string{h.config.StoreHost}, strings.Split(h.config.StoreHostAliases, ",")...) {
		if strings.EqualFold(strings.TrimSpace(host), app.Host) && app.Scheme == "https" && productionDB && db.Scheme == "https" && db.Port() == "" {
			return true
		}
	}
	return false
}

func (h *Handler) authProblem(w http.ResponseWriter, result string, retry int) {
	switch result {
	case "unauthorized":
		w.Header().Set("WWW-Authenticate", `Bearer realm="CredCompras API"`)
		problem(w, 401, "invalid_key")
	case "forbidden":
		problem(w, 403, "insufficient_scope")
	case "limited":
		if retry < 1 || retry > 90000 {
			problem(w, 503, "api_unavailable")
			return
		}
		w.Header().Set("Retry-After", strconv.Itoa(retry))
		problem(w, 429, "rate_limit")
	default:
		problem(w, 503, "api_unavailable")
	}
}

func problem(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"type": "urn:credmaispay:api:" + code, "title": problemTitle(code), "status": status, "code": code})
}
func problemTitle(code string) string {
	switch code {
	case "invalid_key":
		return "Chave de API ausente ou inválida"
	case "insufficient_scope":
		return "A chave não autoriza esta operação"
	case "rate_limit":
		return "Limite de requisições atingido"
	case "invalid_query":
		return "Parâmetros inválidos"
	default:
		return "API indisponível"
	}
}
func validInstant(value string) bool {
	_, err := time.Parse(time.RFC3339Nano, value)
	return err == nil && strings.ContainsAny(value, "+-Z")
}
func duplicateQuery(q url.Values, names ...string) bool {
	for _, name := range names {
		if len(q[name]) > 1 {
			return true
		}
	}
	return false
}
func nullIfEmpty(value string) any {
	if value == "" {
		return nil
	}
	return value
}
