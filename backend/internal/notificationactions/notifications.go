package notificationactions

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrForbidden         = errors.New("notification action requires an active operator or store member")
	ErrInvalidSelection  = errors.New("notification selection is invalid")
	notificationUUID     = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

type Store interface {
	MarkAllRead(context.Context, auth.AccessToken, http.Header) error
	ManageSelected(context.Context, auth.AccessToken, http.Header, []string, string) error
}

type Handler struct{ store Store }

func NewHandler(store Store) *Handler {
	return &Handler{store: store}
}

func (h *Handler) Post(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeError(w, http.StatusForbidden)
		return
	}
	if h.store == nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	if err := h.store.MarkAllRead(request.Context(), principal, request.Header); errors.Is(err, ErrForbidden) {
		writeError(w, http.StatusForbidden)
		return
	} else if err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type selectionRequest struct {
	IDs       []string `json:"ids"`
	Operation string   `json:"operation"`
}

func (h *Handler) ManageSelected(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeError(w, http.StatusForbidden)
		return
	}
	if h.store == nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	var input selectionRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, request.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		writeError(w, http.StatusBadRequest)
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest)
		return
	}
	ids, valid := normalizeSelection(input.IDs, input.Operation)
	if !valid {
		writeError(w, http.StatusBadRequest)
		return
	}
	if err := h.store.ManageSelected(request.Context(), principal, request.Header, ids, input.Operation); errors.Is(err, ErrForbidden) {
		writeError(w, http.StatusForbidden)
		return
	} else if errors.Is(err, ErrInvalidSelection) {
		writeError(w, http.StatusBadRequest)
		return
	} else if err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func normalizeSelection(ids []string, operation string) ([]string, bool) {
	if operation != "read" && operation != "unread" && operation != "archive" && operation != "restore" {
		return nil, false
	}
	unique := make([]string, 0, len(ids))
	seen := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if !notificationUUID.MatchString(id) {
			return nil, false
		}
		canonical := strings.ToLower(id)
		if _, ok := seen[canonical]; ok {
			continue
		}
		seen[canonical] = struct{}{}
		unique = append(unique, id)
	}
	return unique, len(unique) >= 1 && len(unique) <= 200
}

type PostgreSQLStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLStore(pool *pgxpool.Pool) *PostgreSQLStore {
	return &PostgreSQLStore{pool: pool}
}

func (s *PostgreSQLStore) MarkAllRead(ctx context.Context, principal auth.AccessToken, headers http.Header) error {
	tx, err := s.beginAuthorized(ctx, principal, headers)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, `update public.user_notifications
		set read_at = clock_timestamp()
		where user_id = (select auth.uid()) and read_at is null and archived_at is null`); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PostgreSQLStore) ManageSelected(ctx context.Context, principal auth.AccessToken, headers http.Header, ids []string, operation string) error {
	tx, err := s.beginAuthorized(ctx, principal, headers)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var changed int
	if err := tx.QueryRow(ctx, `select public.manage_own_notifications(
		array(select value::uuid from unnest($1::text[]) as value), $2
	)`, ids, operation).Scan(&changed); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) {
			if pgErr.Code == "42501" {
				return ErrForbidden
			}
			if pgErr.Code == "22023" {
				return ErrInvalidSelection
			}
		}
		return err
	}
	if changed != len(ids) {
		return ErrForbidden
	}
	return tx.Commit(ctx)
}

func (s *PostgreSQLStore) beginAuthorized(ctx context.Context, principal auth.AccessToken, headers http.Header) (pgx.Tx, error) {
	if s.pool == nil {
		return nil, errors.New("notification database is unavailable")
	}
	tx, err := database.BeginAuthenticated(ctx, s.pool, principal, headers)
	if err != nil {
		return nil, err
	}

	var allowed bool
	if err := tx.QueryRow(ctx, `select exists (
		select 1 from public.user_memberships
		where user_id = (select auth.uid()) and active and (
			(role = 'operator' and operator_role in ('admin', 'analyst', 'finance'))
			or role in ('store_admin', 'store_staff')
		)
	) and (select private.mfa_satisfied())
		and not (select public.store_access_terms_required())`).Scan(&allowed); err != nil {
		_ = tx.Rollback(context.Background())
		return nil, err
	}
	if !allowed {
		_ = tx.Rollback(context.Background())
		return nil, ErrForbidden
	}
	return tx, nil
}

func writeError(w http.ResponseWriter, status int) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(`{"error":"notification_update_unavailable"}`))
}
