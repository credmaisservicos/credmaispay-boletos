package database

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrInvalidActiveStore = errors.New("invalid active store header")
	activeStorePattern    = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

// BeginAuthenticated starts a transaction with the verified user's JWT claims
// and request-scoped active unit installed for existing PostgreSQL RLS helpers.
// The pool login must be a dedicated NOINHERIT role that may SET ROLE authenticated
// and must not have BYPASSRLS or superuser privileges.
func BeginAuthenticated(ctx context.Context, pool *pgxpool.Pool, token auth.AccessToken, headers http.Header) (pgx.Tx, error) {
	if pool == nil || token.Subject == "" || token.Claims["role"] != "authenticated" {
		return nil, auth.ErrUnauthorized
	}

	requestHeaders, err := requestHeaderContext(headers)
	if err != nil {
		return nil, err
	}
	claims, err := json.Marshal(token.Claims)
	if err != nil {
		return nil, errors.New("could not encode verified token claims")
	}
	headerJSON, err := json.Marshal(requestHeaders)
	if err != nil {
		return nil, errors.New("could not encode request headers")
	}

	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		_ = tx.Rollback(context.Background())
		return nil, errors.New("database login cannot assume authenticated role")
	}
	const setRequestContext = `
select
  set_config('request.jwt.claims', $1, true),
  set_config('request.jwt.claim.sub', $2, true),
  set_config('request.jwt.claim.role', 'authenticated', true),
  set_config('request.headers', $3, true)`
	if _, err := tx.Exec(ctx, setRequestContext, string(claims), token.Subject, string(headerJSON)); err != nil {
		_ = tx.Rollback(context.Background())
		return nil, errors.New("could not install request context for row-level security")
	}
	return tx, nil
}

func requestHeaderContext(headers http.Header) (map[string]string, error) {
	values := headers.Values("x-active-store")
	if len(values) == 0 {
		return map[string]string{}, nil
	}
	if len(values) != 1 || !activeStorePattern.MatchString(values[0]) {
		return nil, ErrInvalidActiveStore
	}
	return map[string]string{"x-active-store": values[0]}, nil
}
