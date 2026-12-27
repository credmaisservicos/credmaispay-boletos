package customersession

import (
	"context"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

var tokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

type Handler struct {
	pool *pgxpool.Pool
}

func NewHandler(pool *pgxpool.Pool) *Handler { return &Handler{pool: pool} }

func (h *Handler) Logout(w http.ResponseWriter, request *http.Request) {
	values := request.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		writeText(w, http.StatusUnauthorized, "Sessão inválida.")
		return
	}
	token := strings.TrimSpace(strings.TrimPrefix(values[0], "Bearer "))
	if !tokenPattern.MatchString(token) {
		writeText(w, http.StatusUnauthorized, "Sessão inválida.")
		return
	}
	if h.pool == nil {
		writeText(w, http.StatusServiceUnavailable, "Não foi possível encerrar a sessão.")
		return
	}

	tx, err := h.pool.Begin(request.Context())
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Não foi possível encerrar a sessão.")
		return
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(request.Context(), "SET LOCAL ROLE authenticated"); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Não foi possível encerrar a sessão.")
		return
	}
	if _, err := tx.Exec(request.Context(), "select public.customer_logout($1::text)", token); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Não foi possível encerrar a sessão.")
		return
	}
	if err := tx.Commit(request.Context()); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Não foi possível encerrar a sessão.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

func writeText(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(message))
}
