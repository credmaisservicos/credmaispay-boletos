package storeapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
)

const maxProductImportBytes = 262144

var idempotencyKeyPattern = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,128}$`)

type productImportResult struct {
	ImportID string `json:"import_id"`
	Created  int    `json:"created"`
	Updated  int    `json:"updated"`
	Skipped  int    `json:"skipped"`
	Rejected int    `json:"rejected"`
	Errors   []struct {
		Row   int      `json:"row"`
		Codes []string `json:"codes"`
	} `json:"errors"`
}

func (h *Handler) ImportProducts(w http.ResponseWriter, r *http.Request) {
	h.importRows(w, r, "produtos")
}

func (h *Handler) ImportCustomers(w http.ResponseWriter, r *http.Request) {
	h.importRows(w, r, "clientes")
}

func (h *Handler) importRows(w http.ResponseWriter, r *http.Request, resource string) {
	service, ok := h.service.(StoreAPIImportService)
	if !ok || service == nil {
		problem(w, 503, "api_unavailable")
		return
	}
	keyHash, originHash, authResult, retry := h.requestCredentials(r)
	if authResult != "ok" {
		h.authProblem(w, authResult, retry)
		return
	}
	authorization, err := service.AuthorizeImport(r.Context(), StoreAPIImportAuthorizationInput{
		Resource: resource, KeyHash: keyHash, OriginHash: originHash, Environment: h.config.Environment,
	})
	if err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	if authorization.Result != "ok" {
		h.authProblem(w, authorization.Result, authorization.RetryAfter)
		return
	}
	if !uuidPattern.MatchString(authorization.KeyID) {
		problem(w, 503, "api_unavailable")
		return
	}
	input := StoreAPIImportInput{Resource: resource, KeyID: authorization.KeyID, KeyHash: keyHash, Environment: h.config.Environment}
	if problemCode := storeAPIImportValidationProblem(w, r, &input); problemCode != "" {
		status, _ := productImportProblemStatus(problemCode)
		problem(w, status, problemCode)
		return
	}
	raw, err := service.ImportRows(r.Context(), input)
	if errors.Is(err, ErrInsufficientScope) {
		problem(w, 403, "insufficient_scope")
		return
	}
	if errors.Is(err, ErrImportOutdated) {
		problem(w, 409, "import_outdated")
		return
	}
	if errors.Is(err, ErrInvalidBody) {
		problem(w, 400, "invalid_body")
		return
	}
	if err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	var response struct {
		Auth struct {
			Result     string `json:"result"`
			RetryAfter int    `json:"retry_after"`
		} `json:"auth"`
		Problem string          `json:"problem"`
		Import  json.RawMessage `json:"import"`
	}
	if json.Unmarshal(raw, &response) != nil || response.Auth.Result == "" {
		problem(w, 503, "api_unavailable")
		return
	}
	if response.Auth.Result != "ok" {
		h.authProblem(w, response.Auth.Result, response.Auth.RetryAfter)
		return
	}
	if response.Problem != "" {
		if _, ok := productImportProblemStatus(response.Problem); !ok {
			problem(w, 503, "api_unavailable")
			return
		}
		status, _ := productImportProblemStatus(response.Problem)
		problem(w, status, response.Problem)
		return
	}
	if len(response.Import) == 0 {
		problem(w, 503, "api_unavailable")
		return
	}
	var imported struct {
		Status   string          `json:"status"`
		Replayed *bool           `json:"replayed"`
		Result   json.RawMessage `json:"result"`
	}
	var result productImportResult
	if !hasJSONFields(response.Import, "status", "replayed", "result") || json.Unmarshal(response.Import, &imported) != nil || imported.Status != "completed" ||
		imported.Replayed == nil || !decodeProductImportResult(imported.Result, &result) {
		if json.Valid(response.Import) {
			var conflict struct {
				Status string `json:"status"`
			}
			if json.Unmarshal(response.Import, &conflict) == nil && conflict.Status == "conflict" {
				problem(w, 409, "idempotency_conflict")
				return
			}
		}
		problem(w, 503, "api_unavailable")
		return
	}
	body, err := json.Marshal(result)
	if err != nil {
		problem(w, 503, "api_unavailable")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	if *imported.Replayed {
		w.Header().Set("Idempotency-Replayed", "true")
	}
	_, _ = w.Write(body)
}

func storeAPIImportValidationProblem(w http.ResponseWriter, r *http.Request, input *StoreAPIImportInput) string {
	input.IdempotencyKey = r.Header.Get("idempotency-key")
	if !idempotencyKeyPattern.MatchString(input.IdempotencyKey) {
		return "idempotency_key_required"
	}
	if input.Resource == "clientes" && r.Header.Get("x-legal-basis-confirmed") != "true" {
		return "legal_basis_required"
	}
	if mediaType := strings.TrimSpace(strings.SplitN(r.Header.Get("content-type"), ";", 2)[0]); !strings.EqualFold(mediaType, "application/json") {
		return "media_type"
	}
	modes := r.URL.Query()["modo"]
	if len(modes) > 1 {
		return "invalid_query"
	}
	input.Mode = "fill_missing"
	if len(modes) == 1 {
		input.Mode = modes[0]
	}
	if input.Mode != "fill_missing" && input.Mode != "overwrite" {
		return "invalid_query"
	}
	if r.ContentLength > maxProductImportBytes {
		return "body_too_large"
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxProductImportBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return "body_too_large"
		}
		return "invalid_body"
	}
	rows, valid := normalizeProductImportRows(body)
	if !valid {
		return "invalid_body"
	}
	input.Rows = rows
	return ""
}

func normalizeProductImportRows(body []byte) (json.RawMessage, bool) {
	var raw json.RawMessage
	if json.Unmarshal(body, &raw) != nil || len(raw) == 0 {
		return nil, false
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, false
	}
	if trimmed[0] == '{' {
		var row map[string]json.RawMessage
		if json.Unmarshal(trimmed, &row) != nil || row == nil {
			return nil, false
		}
		return append(append([]byte{'['}, trimmed...), ']'), true
	}
	if trimmed[0] != '[' {
		return nil, false
	}
	var rows []json.RawMessage
	if json.Unmarshal(trimmed, &rows) != nil || len(rows) == 0 || len(rows) > 500 {
		return nil, false
	}
	for _, row := range rows {
		var object map[string]json.RawMessage
		if json.Unmarshal(row, &object) != nil || object == nil {
			return nil, false
		}
	}
	return json.RawMessage(trimmed), true
}

func validProductImportResult(result *productImportResult) bool {
	if result == nil || !uuidPattern.MatchString(result.ImportID) || !validImportCount(result.Created) ||
		!validImportCount(result.Updated) || !validImportCount(result.Skipped) || !validImportCount(result.Rejected) || result.Errors == nil || len(result.Errors) > 500 {
		return false
	}
	for _, row := range result.Errors {
		if row.Row < 1 || row.Row > 500 || row.Codes == nil {
			return false
		}
	}
	return true
}

func decodeProductImportResult(raw json.RawMessage, result *productImportResult) bool {
	if !hasJSONFields(raw, "import_id", "created", "updated", "skipped", "rejected", "errors") {
		return false
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return false
	}
	for _, field := range []string{"created", "updated", "skipped", "rejected"} {
		if bytes.Equal(bytes.TrimSpace(fields[field]), []byte("null")) {
			return false
		}
		var value int
		if json.Unmarshal(fields[field], &value) != nil {
			return false
		}
	}
	if json.Unmarshal(raw, result) != nil {
		return false
	}
	return validProductImportResult(result)
}

func hasJSONFields(raw json.RawMessage, fields ...string) bool {
	var values map[string]json.RawMessage
	if json.Unmarshal(raw, &values) != nil || values == nil {
		return false
	}
	for _, field := range fields {
		if _, ok := values[field]; !ok {
			return false
		}
	}
	return true
}

func validImportCount(value int) bool { return value >= 0 && value <= 500 }

func productImportProblemStatus(code string) (int, bool) {
	switch code {
	case "idempotency_key_required", "invalid_query", "invalid_body", "legal_basis_required":
		return 400, true
	case "idempotency_conflict", "import_outdated":
		return 409, true
	case "body_too_large":
		return 413, true
	case "media_type":
		return 415, true
	default:
		return 0, false
	}
}
