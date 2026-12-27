package storeapi

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrInvalidQuery = errors.New("invalid store API query")

func translateQueryError(err error) error {
	var pgError *pgconn.PgError
	if errors.As(err, &pgError) && pgError.Code == "22023" {
		return ErrInvalidQuery
	}
	return errors.New("Go partner API query failed")
}

type ListInput struct {
	KeyHash, OriginHash, Environment, Resource string
	QueryValid, Changes                        bool
	Since, BeforeAt, AfterAt                   *time.Time
	Limit                                      int
	BeforeID, AfterID                          *string
}

type ListService interface {
	List(context.Context, ListInput) (json.RawMessage, error)
}

type ProductInput struct {
	KeyHash, OriginHash, Environment, SKU string
	QueryValid                            bool
}

type ProductService interface {
	Product(context.Context, ProductInput) (json.RawMessage, error)
}

type LookupInput struct {
	KeyHash, OriginHash, Environment, Resource, Value string
}

type LookupService interface {
	Lookup(context.Context, LookupInput) (json.RawMessage, error)
}

type PostgreSQLStoreAPI struct{ pool *pgxpool.Pool }

func NewPostgreSQLStoreAPI(pool *pgxpool.Pool) *PostgreSQLStoreAPI {
	return &PostgreSQLStoreAPI{pool: pool}
}

func (s *PostgreSQLStoreAPI) List(ctx context.Context, input ListInput) (json.RawMessage, error) {
	if s == nil || s.pool == nil {
		return nil, errors.New("store API PostgreSQL pool is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, errors.New("could not begin store API transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE credmais_go_partner_api"); err != nil {
		return nil, errors.New("database login cannot assume Go partner API role")
	}
	const query = `select public.go_store_api_list($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`
	var result json.RawMessage
	err = tx.QueryRow(ctx, query,
		input.KeyHash, input.OriginHash, input.Environment, input.Resource, input.QueryValid, input.Since, input.Limit,
		input.Changes, input.BeforeAt, input.BeforeID, input.AfterAt, input.AfterID,
	).Scan(&result)
	if err != nil {
		return nil, translateQueryError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, errors.New("could not commit store API transaction")
	}
	return result, nil
}

func (s *PostgreSQLStoreAPI) Product(ctx context.Context, input ProductInput) (json.RawMessage, error) {
	if s == nil || s.pool == nil {
		return nil, errors.New("store API PostgreSQL pool is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, errors.New("could not begin store API transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE credmais_go_partner_api"); err != nil {
		return nil, errors.New("database login cannot assume Go partner API role")
	}
	const query = `select public.go_store_api_product($1,$2,$3,$4,$5)`
	var result json.RawMessage
	err = tx.QueryRow(ctx, query, input.KeyHash, input.OriginHash, input.Environment, input.QueryValid, input.SKU).Scan(&result)
	if err != nil {
		return nil, translateQueryError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, errors.New("could not commit store API transaction")
	}
	return result, nil
}

func (s *PostgreSQLStoreAPI) Lookup(ctx context.Context, input LookupInput) (json.RawMessage, error) {
	if s == nil || s.pool == nil {
		return nil, errors.New("store API PostgreSQL pool is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, errors.New("could not begin store API transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE credmais_go_partner_api"); err != nil {
		return nil, errors.New("database login cannot assume Go partner API role")
	}
	const query = `select public.go_store_api_lookup($1,$2,$3,$4,$5)`
	var result json.RawMessage
	err = tx.QueryRow(ctx, query, input.KeyHash, input.OriginHash, input.Environment, input.Resource, input.Value).Scan(&result)
	if err != nil {
		return nil, translateQueryError(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, errors.New("could not commit store API transaction")
	}
	return result, nil
}
