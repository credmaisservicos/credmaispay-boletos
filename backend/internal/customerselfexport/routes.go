package customerselfexport

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var tokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

type Handler struct {
	pool *pgxpool.Pool
}

func NewHandler(pool *pgxpool.Pool) *Handler { return &Handler{pool: pool} }

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	token, ok := bearerToken(request)
	if !ok {
		writeText(w, http.StatusUnauthorized, "Entre no app para baixar seus dados.")
		return
	}
	if h.pool == nil {
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}

	tx, err := h.pool.Begin(request.Context())
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(request.Context(), "SET LOCAL ROLE authenticated"); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}

	var raw json.RawMessage
	err = tx.QueryRow(request.Context(), "select public.customer_self_export($1::text)", token).Scan(&raw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeText(w, http.StatusUnauthorized, "Sess\u00e3o expirada.")
			return
		}
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}
	var object map[string]json.RawMessage
	if len(raw) == 0 {
		writeText(w, http.StatusUnauthorized, "Sess\u00e3o expirada.")
		return
	}
	if json.Unmarshal(raw, &object) != nil {
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}
	if object == nil {
		writeText(w, http.StatusUnauthorized, "Sess\u00e3o expirada.")
		return
	}
	var pretty bytes.Buffer
	if err := json.Indent(&pretty, raw, "", "  "); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}
	if err := tx.Commit(request.Context()); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Dados indisponíveis.")
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", "attachment; filename=\"meus-dados-credmaispay.json\"")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(pretty.Bytes())
}

func bearerToken(request *http.Request) (string, bool) {
	values := request.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		return "", false
	}
	token := strings.TrimSpace(strings.TrimPrefix(values[0], "Bearer "))
	return token, tokenPattern.MatchString(token)
}

func writeText(w http.ResponseWriter, status int, value string) {
	w.Header().Set("Content-Type", "text/plain;charset=UTF-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(value))
}
