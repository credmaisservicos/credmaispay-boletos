package customersession

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ActivityInput struct {
	Key     string `json:"event_key"`
	Action  string `json:"operation"`
	EventAt string `json:"event_at"`
}

type ActivityStore interface {
	ManageActivity(context.Context, string, ActivityInput) (string, error)
}

type ActivityHandler struct{ store ActivityStore }

func NewActivityHandler(store ActivityStore) *ActivityHandler { return &ActivityHandler{store: store} }

func (h *ActivityHandler) Post(w http.ResponseWriter, request *http.Request) {
	token, ok := customerBearer(request)
	if !ok {
		writeActivityResult(w, http.StatusUnauthorized, "invalid_session")
		return
	}
	var input ActivityInput
	decoder := json.NewDecoder(http.MaxBytesReader(w, request.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		writeActivityResult(w, http.StatusBadRequest, "invalid")
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) || len(input.Key) > 100 || !validActivityAction(input.Action) || input.EventAt == "" {
		writeActivityResult(w, http.StatusBadRequest, "invalid")
		return
	}
	if h.store == nil {
		writeActivityResult(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	result, err := h.store.ManageActivity(request.Context(), token, input)
	if err != nil {
		writeActivityResult(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	writeActivityResult(w, http.StatusOK, result)
}

func customerBearer(request *http.Request) (string, bool) {
	values := request.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		return "", false
	}
	token := strings.TrimSpace(strings.TrimPrefix(values[0], "Bearer "))
	return token, tokenPattern.MatchString(token)
}

func validActivityAction(action string) bool {
	return action == "read" || action == "unread" || action == "archive" || action == "restore"
}

func writeActivityResult(w http.ResponseWriter, status int, result string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(struct {
		Result string `json:"result"`
	}{Result: result})
}

type PostgreSQLActivityStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLActivityStore(pool *pgxpool.Pool) *PostgreSQLActivityStore {
	return &PostgreSQLActivityStore{pool: pool}
}

func (s *PostgreSQLActivityStore) ManageActivity(ctx context.Context, token string, input ActivityInput) (string, error) {
	if s == nil || s.pool == nil {
		return "", errors.New("customer activity database is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", errors.New("could not begin customer activity transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		return "", errors.New("database login cannot assume authenticated role")
	}
	var result string
	err = tx.QueryRow(ctx, `select public.customer_manage_activity($1::text,$2::text,$3::text,$4::timestamptz)`,
		token, input.Key, input.Action, input.EventAt).Scan(&result)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && (pgErr.Code == "22007" || pgErr.Code == "22008") {
			return "invalid", nil
		}
		return "", errors.New("customer activity RPC failed")
	}
	if err := tx.Commit(ctx); err != nil {
		return "", errors.New("could not commit customer activity transaction")
	}
	return result, nil
}
