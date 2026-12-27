package customersession

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"

	"github.com/jackc/pgx/v5/pgxpool"
)

var customerSessionIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type RevokeSessionInput struct {
	ID string `json:"id"`
}

type SessionRevoker interface {
	RevokeCustomerSession(context.Context, string, string) (string, error)
}

type RevokeSessionHandler struct{ store SessionRevoker }

func NewRevokeSessionHandler(store SessionRevoker) *RevokeSessionHandler {
	return &RevokeSessionHandler{store: store}
}

func (h *RevokeSessionHandler) Post(w http.ResponseWriter, request *http.Request) {
	token, ok := customerBearer(request)
	if !ok {
		writeActivityResult(w, http.StatusUnauthorized, "invalid_session")
		return
	}
	var input RevokeSessionInput
	decoder := json.NewDecoder(http.MaxBytesReader(w, request.Body, 4096))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		writeActivityResult(w, http.StatusBadRequest, "invalid")
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) || !customerSessionIDPattern.MatchString(input.ID) {
		writeActivityResult(w, http.StatusBadRequest, "invalid")
		return
	}
	if h.store == nil {
		writeActivityResult(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	result, err := h.store.RevokeCustomerSession(request.Context(), token, input.ID)
	if err != nil {
		writeActivityResult(w, http.StatusServiceUnavailable, "unavailable")
		return
	}
	writeActivityResult(w, http.StatusOK, result)
}

type PostgreSQLSessionRevoker struct{ pool *pgxpool.Pool }

func NewPostgreSQLSessionRevoker(pool *pgxpool.Pool) *PostgreSQLSessionRevoker {
	return &PostgreSQLSessionRevoker{pool: pool}
}

func (s *PostgreSQLSessionRevoker) RevokeCustomerSession(ctx context.Context, token, id string) (string, error) {
	if s == nil || s.pool == nil {
		return "", errors.New("customer session database is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", errors.New("could not begin customer session transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		return "", errors.New("database login cannot assume authenticated role")
	}
	var result string
	if err := tx.QueryRow(ctx, `select public.customer_session_revoke($1::text,$2::uuid)`, token, id).Scan(&result); err != nil {
		return "", errors.New("customer session revoke RPC failed")
	}
	if err := tx.Commit(ctx); err != nil {
		return "", errors.New("could not commit customer session transaction")
	}
	return result, nil
}
