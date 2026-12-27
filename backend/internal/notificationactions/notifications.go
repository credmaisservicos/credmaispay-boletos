package notificationactions

import (
	"context"
	"errors"
	"net/http"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrForbidden = errors.New("notification action requires an active operator or store member")

type Store interface {
	MarkAllRead(context.Context, auth.AccessToken, http.Header) error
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

type PostgreSQLStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLStore(pool *pgxpool.Pool) *PostgreSQLStore {
	return &PostgreSQLStore{pool: pool}
}

func (s *PostgreSQLStore) MarkAllRead(ctx context.Context, principal auth.AccessToken, headers http.Header) error {
	if s.pool == nil {
		return errors.New("notification database is unavailable")
	}
	tx, err := database.BeginAuthenticated(ctx, s.pool, principal, headers)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	var allowed bool
	if err := tx.QueryRow(ctx, `select exists (
		select 1 from public.user_memberships
		where user_id = (select auth.uid()) and active and (
			(role = 'operator' and operator_role in ('admin', 'analyst', 'finance'))
			or role in ('store_admin', 'store_staff')
		)
	) and (select private.mfa_satisfied())
	  and not (select public.store_access_terms_required())`).Scan(&allowed); err != nil {
		return err
	}
	if !allowed {
		return ErrForbidden
	}
	if _, err := tx.Exec(ctx, `update public.user_notifications
		set read_at = clock_timestamp()
		where user_id = (select auth.uid()) and read_at is null and archived_at is null`); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func writeError(w http.ResponseWriter, status int) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(`{"error":"notification_update_unavailable"}`))
}
