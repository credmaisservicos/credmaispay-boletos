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
	"unicode/utf16"
	"unicode/utf8"
)

var (
	credentialPattern = regexp.MustCompile(`(?i)^Bearer (cmp_(live|test)_[A-Za-z0-9_-]{43})$`)
	uuidPattern       = regexp.MustCompile(`(?i)^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$`)
	cursorPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{1,256}$`)
	protocolPattern   = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)
	instantPattern    = regexp.MustCompile(`^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$`)
	resourceScopes    = map[string]string{"vendas": "vendas:ler", "antecipacoes": "antecipacoes:ler", "produtos": "produtos:ler", "clientes": "clientes:ler", "parcelas": "parcelas:ler"}
)

type Config struct{ SupabaseURL, SecretKey, Environment, AppURL, StoreHost, StoreHostAliases string }
type Handler struct {
	service ListService
	config  Config
}

func NewHandler(service ListService, config Config) *Handler {
	return &Handler{service: service, config: config}
}

func (h *Handler) Catalog(w http.ResponseWriter, r *http.Request) {
	h.List(w, r, "produtos")
}

func (h *Handler) Product(w http.ResponseWriter, r *http.Request) {
	service, ok := h.service.(ProductService)
	if !ok || service == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	keyHash, originHash, authResult, retry := h.requestCredentials(r)
	if authResult != "ok" {
		h.authProblem(w, authResult, retry)
		return
	}
	sku, queryValid := parseSKU(r.URL.Query()["sku"])
	raw, err := service.Product(r.Context(), ProductInput{
		KeyHash: keyHash, OriginHash: originHash, Environment: h.config.Environment, SKU: sku, QueryValid: queryValid,
	})
	if err != nil {
		if errors.Is(err, ErrInvalidQuery) {
			problem(w, 400, "invalid_query")
			return
		}
		problem(w, 503, "api_unavailable")
		return
	}
	var response struct {
		Auth struct {
			Result     string `json:"result"`
			RetryAfter int    `json:"retry_after"`
		} `json:"auth"`
		QueryInvalid *bool           `json:"query_invalid"`
		Product      json.RawMessage `json:"product"`
	}
	if json.Unmarshal(raw, &response) != nil || response.Auth.Result == "" {
		problem(w, 503, "api_unavailable")
		return
	}
	if response.Auth.Result != "ok" {
		h.authProblem(w, response.Auth.Result, response.Auth.RetryAfter)
		return
	}
	if response.QueryInvalid != nil && *response.QueryInvalid {
		problem(w, 400, "invalid_query")
		return
	}
	if len(response.Product) == 0 {
		problem(w, 503, "api_unavailable")
		return
	}
	if string(response.Product) == "null" {
		problem(w, 404, "product_not_found")
		return
	}
	data, err := sanitizeItems("produto", []json.RawMessage{response.Product})
	if err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(data[0])
}

func (h *Handler) Lookup(w http.ResponseWriter, r *http.Request, resource, value string) {
	service, ok := h.service.(LookupService)
	if !ok || service == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	keyHash, originHash, authResult, retry := h.requestCredentials(r)
	if authResult != "ok" {
		h.authProblem(w, authResult, retry)
		return
	}
	raw, err := service.Lookup(r.Context(), LookupInput{
		KeyHash: keyHash, OriginHash: originHash, Environment: h.config.Environment, Resource: resource, Value: value,
	})
	if err != nil {
		if errors.Is(err, ErrInvalidQuery) {
			problem(w, 400, "invalid_query")
			return
		}
		problem(w, 503, "api_unavailable")
		return
	}
	var response struct {
		Auth struct {
			Result     string `json:"result"`
			RetryAfter int    `json:"retry_after"`
		} `json:"auth"`
		Resource json.RawMessage `json:"resource"`
	}
	if json.Unmarshal(raw, &response) != nil || response.Auth.Result == "" {
		problem(w, 503, "api_unavailable")
		return
	}
	if response.Auth.Result != "ok" {
		h.authProblem(w, response.Auth.Result, response.Auth.RetryAfter)
		return
	}
	if len(response.Resource) == 0 {
		problem(w, 503, "api_unavailable")
		return
	}
	if string(response.Resource) == "null" {
		problem(w, 404, "resource_not_found")
		return
	}
	data, err := sanitizeItems("lookup_"+resource, []json.RawMessage{response.Resource})
	if err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(data[0])
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request, resource string) {
	if h.service == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	_, supported := resourceScopes[resource]
	if !supported {
		problem(w, 404, "resource_not_found")
		return
	}
	keyHash, originHash, authResult, retry := h.requestCredentials(r)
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
	queryValid := validInstant(since) && err == nil && limit >= 1 && limit <= 100 && strconv.Itoa(limit) == limitText
	if q.Has("cursor") && (position == nil || position.Change != changes) || (changes && q.Has("desde")) ||
		duplicateQuery(q, "desde", "alterados_desde", "limite", "cursor") {
		queryValid = false
	}
	input := ListInput{KeyHash: keyHash, OriginHash: originHash, Environment: h.config.Environment, Resource: resource, QueryValid: queryValid, Changes: changes}
	if queryValid {
		parsedSince, parseErr := time.Parse(time.RFC3339Nano, since)
		if parseErr != nil {
			input.QueryValid = false
		} else {
			input.Since = &parsedSince
			input.Limit = limit
			if position != nil {
				parsedCursorAt, cursorErr := time.Parse(time.RFC3339Nano, position.CreatedAt)
				if cursorErr != nil {
					input.QueryValid = false
				} else if changes {
					input.AfterAt, input.AfterID = &parsedCursorAt, &position.ID
				} else {
					input.BeforeAt, input.BeforeID = &parsedCursorAt, &position.ID
				}
			}
		}
	}
	raw, err := h.service.List(r.Context(), input)
	if err != nil {
		if errors.Is(err, ErrInvalidQuery) {
			problem(w, 400, "invalid_query")
			return
		}
		problem(w, 503, "api_unavailable")
		return
	}
	var response struct {
		Auth struct {
			Result     string `json:"result"`
			RetryAfter int    `json:"retry_after"`
		} `json:"auth"`
		QueryInvalid *bool           `json:"query_invalid"`
		Page         json.RawMessage `json:"page"`
	}
	if json.Unmarshal(raw, &response) != nil || response.Auth.Result == "" {
		problem(w, 503, "api_unavailable")
		return
	}
	if response.Auth.Result != "ok" {
		h.authProblem(w, response.Auth.Result, response.Auth.RetryAfter)
		return
	}
	if response.QueryInvalid != nil && *response.QueryInvalid {
		problem(w, 400, "invalid_query")
		return
	}
	if len(response.Page) == 0 || string(response.Page) == "null" {
		problem(w, 503, "api_unavailable")
		return
	}
	var result struct {
		Data         []json.RawMessage `json:"data"`
		NextPosition json.RawMessage   `json:"next_position"`
		HasMore      *bool             `json:"has_more"`
	}
	if json.Unmarshal(response.Page, &result) != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	if result.Data == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	if len(result.NextPosition) == 0 || (changes && result.HasMore == nil) {
		problem(w, 503, "api_unavailable")
		return
	}
	var nextPosition *cursor
	if err := json.Unmarshal(result.NextPosition, &nextPosition); err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	data, err := sanitizeItems(resource, result.Data)
	if err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	next := ""
	if nextPosition != nil {
		if !uuidPattern.MatchString(nextPosition.ID) || !validInstant(nextPosition.CreatedAt) {
			problem(w, 503, "api_unavailable")
			return
		}
		encoded, _ := json.Marshal(nextPosition)
		if changes {
			encoded, _ = json.Marshal(struct {
				CreatedAt string `json:"created_at"`
				ID        string `json:"id"`
				Mode      string `json:"m"`
			}{nextPosition.CreatedAt, nextPosition.ID, "c"})
		}
		next = base64.RawURLEncoding.EncodeToString(encoded)
	} else if changes && position != nil {
		next = cursorRaw
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	if changes {
		_ = json.NewEncoder(w).Encode(map[string]any{"data": data, "next_cursor": nullIfEmpty(next), "has_more": *result.HasMore})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"data": data, "next_cursor": nullIfEmpty(next)})
}

type cursor struct {
	CreatedAt string `json:"created_at"`
	ID        string `json:"id"`
	Change    bool   `json:"-"`
}

type fieldRule struct {
	name, kind string
	optional   bool
}

var resourceFields = map[string][]fieldRule{
	"vendas": {
		{name: "id", kind: "uuid"}, {name: "status", kind: "string"}, {name: "created_at", kind: "instant"},
		{name: "sale_amount_cents", kind: "money"}, {name: "protocol", kind: "protocol"}, {name: "updated_at", kind: "instant", optional: true},
	},
	"antecipacoes": {
		{name: "id", kind: "uuid"}, {name: "sale_id", kind: "uuid"}, {name: "status", kind: "string"}, {name: "created_at", kind: "instant"},
		{name: "completed_at", kind: "nullable_instant"}, {name: "amount_cents", kind: "money"}, {name: "commission_cents", kind: "money"},
		{name: "gross_cents", kind: "money"}, {name: "updated_at", kind: "instant", optional: true},
	},
	"produtos": {
		{name: "id", kind: "uuid"}, {name: "name", kind: "string"}, {name: "sku", kind: "nullable_string"}, {name: "brand", kind: "nullable_string"},
		{name: "barcode", kind: "nullable_string"}, {name: "price_cents", kind: "money"}, {name: "kind", kind: "product_kind"},
		{name: "stock_qty", kind: "nullable_integer"}, {name: "active", kind: "boolean"}, {name: "created_at", kind: "instant"}, {name: "updated_at", kind: "instant"},
	},
	"produto": {
		{name: "id", kind: "uuid"}, {name: "name", kind: "string"}, {name: "sku", kind: "string"}, {name: "brand", kind: "nullable_string"},
		{name: "barcode", kind: "nullable_string"}, {name: "price_cents", kind: "money"}, {name: "active", kind: "boolean"},
	},
	"lookup_clientes": {
		{name: "id", kind: "uuid"}, {name: "full_name", kind: "string"}, {name: "phone", kind: "string"},
		{name: "email", kind: "nullable_string"}, {name: "updated_at", kind: "instant"},
	},
	"lookup_solicitacoes": {
		{name: "protocol", kind: "string"}, {name: "status", kind: "string"},
		{name: "submitted_at", kind: "instant"}, {name: "updated_at", kind: "instant"},
	},
	"clientes": {
		{name: "id", kind: "uuid"}, {name: "cpf", kind: "string"}, {name: "full_name", kind: "string"}, {name: "phone", kind: "string"},
		{name: "email", kind: "nullable_string"}, {name: "created_at", kind: "instant"}, {name: "updated_at", kind: "instant"}, {name: "archived", kind: "boolean", optional: true},
	},
	"parcelas": {
		{name: "id", kind: "uuid"}, {name: "sale_id", kind: "uuid"}, {name: "number", kind: "positive_integer"}, {name: "due_on", kind: "date"},
		{name: "amount_cents", kind: "money"}, {name: "status", kind: "string"}, {name: "paid_at", kind: "nullable_instant"}, {name: "overdue", kind: "boolean"},
		{name: "boleto_url", kind: "nullable_string"}, {name: "digitable_line", kind: "nullable_string"}, {name: "created_at", kind: "instant"},
		{name: "updated_at", kind: "instant", optional: true},
	},
}

func sanitizeItems(resource string, items []json.RawMessage) ([]json.RawMessage, error) {
	rules, ok := resourceFields[resource]
	if !ok {
		return nil, errors.New("unsupported store API resource")
	}
	clean := make([]json.RawMessage, 0, len(items))
	for _, item := range items {
		var object map[string]json.RawMessage
		if err := json.Unmarshal(item, &object); err != nil || object == nil {
			return nil, errors.New("invalid store API record")
		}
		filtered := make(map[string]json.RawMessage, len(rules))
		for _, rule := range rules {
			raw, exists := object[rule.name]
			if !exists {
				if rule.optional {
					continue
				}
				return nil, errors.New("store API record field is missing")
			}
			if !validField(raw, rule.kind) {
				return nil, errors.New("store API record field has invalid type")
			}
			filtered[rule.name] = raw
		}
		encoded, err := json.Marshal(filtered)
		if err != nil {
			return nil, errors.New("could not encode store API record")
		}
		clean = append(clean, encoded)
	}
	return clean, nil
}

func validField(raw json.RawMessage, kind string) bool {
	if string(raw) == "null" {
		return kind == "nullable_string" || kind == "nullable_instant" || kind == "nullable_integer"
	}
	var text string
	switch kind {
	case "string", "nullable_string":
		return json.Unmarshal(raw, &text) == nil
	case "uuid":
		return json.Unmarshal(raw, &text) == nil && uuidPattern.MatchString(text)
	case "instant":
		return json.Unmarshal(raw, &text) == nil && validInstant(text)
	case "nullable_instant":
		return json.Unmarshal(raw, &text) == nil && validInstant(text)
	case "protocol":
		return json.Unmarshal(raw, &text) == nil && protocolPattern.MatchString(text)
	case "date":
		if json.Unmarshal(raw, &text) != nil {
			return false
		}
		parsed, err := time.Parse("2006-01-02", text)
		return err == nil && parsed.Format("2006-01-02") == text
	case "product_kind":
		return json.Unmarshal(raw, &text) == nil && (text == "product" || text == "service")
	case "boolean":
		var value bool
		return json.Unmarshal(raw, &value) == nil
	case "money", "integer", "positive_integer", "nullable_integer":
		var number json.Number
		if json.Unmarshal(raw, &number) != nil {
			return false
		}
		value, err := strconv.ParseInt(number.String(), 10, 64)
		if err != nil || (kind == "money" && (value < 0 || value > 9007199254740991)) || (kind == "positive_integer" && value < 1) {
			return false
		}
		return kind == "money" || kind == "nullable_integer" || strconv.FormatInt(value, 10) == number.String()
	default:
		return false
	}
}

func decodeCursor(raw string) *cursor {
	if !cursorPattern.MatchString(raw) {
		return nil
	}
	data, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return nil
	}
	var payload struct {
		CreatedAt string          `json:"created_at"`
		ID        string          `json:"id"`
		Mode      json.RawMessage `json:"m"`
	}
	if json.Unmarshal(data, &payload) != nil || !validInstant(payload.CreatedAt) || !uuidPattern.MatchString(payload.ID) {
		return nil
	}
	change := false
	if len(payload.Mode) > 0 {
		var mode string
		if json.Unmarshal(payload.Mode, &mode) != nil || mode != "c" {
			return nil
		}
		change = true
	}
	return &cursor{CreatedAt: payload.CreatedAt, ID: payload.ID, Change: change}
}

func (h *Handler) requestCredentials(r *http.Request) (string, string, string, int) {
	if !h.environmentAllowed() || strings.TrimSpace(h.config.SecretKey) == "" {
		return "", "", "unavailable", 0
	}
	match := credentialPattern.FindStringSubmatch(r.Header.Get("Authorization"))
	if len(match) != 3 || match[2] != h.config.Environment {
		return "", "", "unauthorized", 0
	}
	address := strings.TrimSpace(r.Header.Get("cf-connecting-ip"))
	ip := net.ParseIP(address)
	if ip == nil || strings.Contains(address, "%") {
		return "", "", "unavailable", 0
	}
	secret := []byte(h.config.SecretKey)
	keyHash := sha256.Sum256([]byte(match[1]))
	originMAC := hmac.New(sha256.New, secret)
	_, _ = originMAC.Write([]byte("store-api-origin:" + ip.String()))
	return hex.EncodeToString(keyHash[:]), hex.EncodeToString(originMAC.Sum(nil)), "ok", 0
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
	case "resource_not_found":
		return "Registro n\u00e3o encontrado"
	case "idempotency_key_required":
		return "Informe um Idempotency-Key v\u00e1lido"
	case "legal_basis_required":
		return "Confirme a base legal da importação de clientes"
	case "idempotency_conflict":
		return "A chave de idempot\u00eancia j\u00e1 foi usada para outro conte\u00fado"
	case "import_outdated":
		return "Os registros mudaram durante a importa\u00e7\u00e3o"
	case "invalid_body":
		return "Dados de importa\u00e7\u00e3o inv\u00e1lidos"
	case "body_too_large":
		return "Arquivo de importa\u00e7\u00e3o excede o limite"
	case "media_type":
		return "Envie os dados como application/json"
	case "invalid_key":
		return "Chave de API ausente ou inválida"
	case "insufficient_scope":
		return "A chave não autoriza esta operação"
	case "rate_limit":
		return "Limite de requisições atingido"
	case "invalid_query":
		return "Parâmetros inválidos"
	case "product_not_found":
		return "Produto não encontrado"
	default:
		return "API indisponível"
	}
}
func validInstant(value string) bool {
	if !instantPattern.MatchString(value) {
		return false
	}
	_, err := time.Parse(time.RFC3339Nano, value)
	return err == nil
}
func parseSKU(values []string) (string, bool) {
	if len(values) != 1 {
		return "", false
	}
	value := trimECMAScriptWhitespace(values[0])
	if value == "" || !utf8.ValidString(value) || len(utf16.Encode([]rune(value))) > 60 {
		return "", false
	}
	for _, r := range value {
		if r <= 0x1f || (r >= 0x7f && r <= 0x9f) {
			return "", false
		}
	}
	return value, true
}

func trimECMAScriptWhitespace(value string) string {
	return strings.TrimFunc(value, func(r rune) bool {
		switch r {
		case '\u0009', '\u000a', '\u000b', '\u000c', '\u000d', '\u0020', '\u00a0', '\u1680',
			'\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff':
			return true
		default:
			return r >= '\u2000' && r <= '\u200a'
		}
	})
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
