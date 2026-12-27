package operatorfinance

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var receivableStoreID = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type receivablesInput struct {
	today  string
	store  *string
	filter string
	query  string
	page   int
	from   *string
	to     *string
}

func (h *Handler) Receivables(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized)
		return
	}
	input, ok := parseReceivablesInput(request.URL.Query())
	if !ok {
		writeError(w, http.StatusBadRequest)
		return
	}

	tx, err := database.BeginAuthenticated(request.Context(), h.pool, principal, request.Header)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	defer rollback(tx)

	var raw json.RawMessage
	err = tx.QueryRow(request.Context(), `select public.operator_billing_installment_page($1::date, $2::uuid, null::date, $3::text, $4::text, $5::integer, $6::date, $7::date)`, input.today, input.store, input.filter, input.query, input.page, input.from, input.to).Scan(&raw)
	if err != nil {
		writeReceivablesError(w, err)
		return
	}
	if err := tx.Commit(request.Context()); err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	if !validReceivablesPage(raw) {
		writeError(w, http.StatusServiceUnavailable)
		return
	}

	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(raw)
}

func parseReceivablesInput(values url.Values) (receivablesInput, bool) {
	read := func(key string) (string, bool) {
		items, exists := values[key]
		if !exists {
			return "", true
		}
		if len(items) != 1 {
			return "", false
		}
		return items[0], true
	}

	var input receivablesInput
	var ok bool
	if input.today, ok = read("today"); !ok || !validDay(input.today) {
		return receivablesInput{}, false
	}
	if input.filter, ok = read("filter"); !ok || (input.filter != "recebimentos:pagos" && input.filter != "recebimentos:atrasados" && input.filter != "recebimentos:proximos") {
		return receivablesInput{}, false
	}
	store, ok := read("store")
	if !ok || (store != "" && !receivableStoreID.MatchString(store)) {
		return receivablesInput{}, false
	}
	if store != "" {
		input.store = &store
	}

	input.query, ok = read("q")
	if !ok {
		return receivablesInput{}, false
	}
	input.query = truncateRunes(strings.TrimSpace(input.query), 100)

	page, ok := read("page")
	if !ok {
		return receivablesInput{}, false
	}
	input.page = 1
	if page != "" {
		parsed, err := strconv.Atoi(page)
		if err != nil {
			return receivablesInput{}, false
		}
		if parsed > 1 {
			input.page = min(parsed, 1_000_000)
		}
	}

	from, ok := read("from")
	if !ok || (from != "" && !validDay(from)) {
		return receivablesInput{}, false
	}
	to, ok := read("to")
	if !ok || (to != "" && !validDay(to)) {
		return receivablesInput{}, false
	}
	if from != "" && to != "" && from > to {
		from, to = to, from
	}
	if from != "" {
		input.from = &from
	}
	if to != "" {
		input.to = &to
	}
	return input, true
}

func validDay(value string) bool {
	parsed, err := time.Parse("2006-01-02", value)
	return err == nil && parsed.Format("2006-01-02") == value
}

func truncateRunes(value string, limit int) string {
	if utf8.RuneCountInString(value) <= limit {
		return value
	}
	return string([]rune(value)[:limit])
}

func validReceivablesPage(raw json.RawMessage) bool {
	if !json.Valid(raw) {
		return false
	}
	var page struct {
		Rows    []json.RawMessage `json:"rows"`
		Summary []json.RawMessage `json:"summary"`
		Total   int64             `json:"total"`
		Number  int               `json:"page"`
	}
	if json.Unmarshal(raw, &page) != nil || page.Rows == nil || page.Summary == nil || page.Total < 0 || page.Number < 1 {
		return false
	}
	return true
}

func writeReceivablesError(w http.ResponseWriter, err error) {
	var postgresError *pgconn.PgError
	if errors.As(err, &postgresError) {
		switch postgresError.Code {
		case "42501":
			writeError(w, http.StatusForbidden)
			return
		case "22023", "22P02":
			writeError(w, http.StatusBadRequest)
			return
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	writeError(w, http.StatusServiceUnavailable)
}
