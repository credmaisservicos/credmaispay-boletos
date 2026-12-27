package customersession

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
)

type SessionListStore interface {
	CustomerSessions(context.Context, string) (json.RawMessage, error)
}

type SessionListHandler struct{ store SessionListStore }

func NewSessionListHandler(store SessionListStore) *SessionListHandler {
	return &SessionListHandler{store: store}
}

func (h *SessionListHandler) Post(w http.ResponseWriter, request *http.Request) {
	token, ok := customerBearer(request)
	if !ok {
		writeSessionList(w, http.StatusUnauthorized, nil)
		return
	}
	if h.store == nil {
		writeSessionList(w, http.StatusServiceUnavailable, nil)
		return
	}
	sessions, err := h.store.CustomerSessions(request.Context(), token)
	if err != nil {
		writeSessionList(w, http.StatusServiceUnavailable, nil)
		return
	}
	writeSessionList(w, http.StatusOK, sessions)
}

func writeSessionList(w http.ResponseWriter, status int, sessions json.RawMessage) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if len(sessions) == 0 {
		_, _ = w.Write([]byte("null\n"))
		return
	}
	_, _ = w.Write(append(sessions, '\n'))
}

type PostgreSQLSessionListStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLSessionListStore(pool *pgxpool.Pool) *PostgreSQLSessionListStore {
	return &PostgreSQLSessionListStore{pool: pool}
}

func (s *PostgreSQLSessionListStore) CustomerSessions(ctx context.Context, token string) (json.RawMessage, error) {
	if s == nil || s.pool == nil {
		return nil, errors.New("customer session database is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, errors.New("could not begin customer session transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		return nil, errors.New("database login cannot assume authenticated role")
	}
	var sessions []byte
	if err := tx.QueryRow(ctx, `select public.customer_sessions_list($1::text)`, token).Scan(&sessions); err != nil {
		return nil, errors.New("customer session list RPC failed")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, errors.New("could not commit customer session transaction")
	}
	return json.RawMessage(sessions), nil
}
