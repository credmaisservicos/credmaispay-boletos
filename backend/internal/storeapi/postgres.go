package storeapi

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrInvalidQuery      = errors.New("invalid store API query")
	ErrInvalidBody       = errors.New("invalid store API import body")
	ErrImportOutdated    = errors.New("store API import preview is outdated")
	ErrInsufficientScope = errors.New("store API key scope is insufficient")
)

func translateQueryError(err error) error {
	var pgError *pgconn.PgError
	if errors.As(err, &pgError) && pgError.Code == "22023" {
		return ErrInvalidQuery
	}
	if errors.As(err, &pgError) && pgError.Code == "P0D05" {
		return ErrImportOutdated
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

type StoreAPIImportInput struct {
	Resource, KeyID, KeyHash, Environment string
	IdempotencyKey, Mode                  string
	Rows                                  json.RawMessage
}

type StoreAPIImportAuthorizationInput struct {
	Resource, KeyHash, OriginHash, Environment string
}

type ProductImportAuthorization struct {
	Result     string `json:"result"`
	RetryAfter int    `json:"retry_after"`
	KeyID      string `json:"key_id"`
}

type StoreAPIImportService interface {
	AuthorizeImport(context.Context, StoreAPIImportAuthorizationInput) (ProductImportAuthorization, error)
	ImportRows(context.Context, StoreAPIImportInput) (json.RawMessage, error)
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

func (s *PostgreSQLStoreAPI) ImportRows(ctx context.Context, input StoreAPIImportInput) (json.RawMessage, error) {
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
	query := ""
	args := []any{input.KeyID, input.KeyHash, input.Environment, input.IdempotencyKey, input.Rows, input.Mode}
	switch input.Resource {
	case "produtos":
		query = `select public.go_store_api_import_products($1,$2,$3,$4,$5,$6)`
	case "clientes":
		query = `select public.go_store_api_import_customers($1,$2,$3,$4,$5,$6,true)`
	default:
		return nil, ErrInvalidQuery
	}
	var result json.RawMessage
	err = tx.QueryRow(ctx, query, args...).Scan(&result)
	if err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) {
			switch pgError.Code {
			case "42501":
				return nil, ErrInsufficientScope
			case "22023":
				return nil, ErrInvalidBody
			case "P0D05":
				return nil, ErrImportOutdated
			}
		}
		return nil, errors.New("Go partner API product import failed")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, errors.New("could not commit store API transaction")
	}
	return result, nil
}

func (s *PostgreSQLStoreAPI) AuthorizeImport(ctx context.Context, input StoreAPIImportAuthorizationInput) (ProductImportAuthorization, error) {
	if s == nil || s.pool == nil {
		return ProductImportAuthorization{}, errors.New("store API PostgreSQL pool is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return ProductImportAuthorization{}, errors.New("could not begin store API transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE credmais_go_partner_api"); err != nil {
		return ProductImportAuthorization{}, errors.New("database login cannot assume Go partner API role")
	}
	query := ""
	switch input.Resource {
	case "produtos":
		query = `select public.go_store_api_authorize_product_import($1,$2,$3)`
	case "clientes":
		query = `select public.go_store_api_authorize_customer_import($1,$2,$3)`
	default:
		return ProductImportAuthorization{}, ErrInvalidQuery
	}
	var raw json.RawMessage
	if err := tx.QueryRow(ctx, query, input.KeyHash, input.OriginHash, input.Environment).Scan(&raw); err != nil {
		return ProductImportAuthorization{}, errors.New("Go partner API product import authorization failed")
	}
	if err := tx.Commit(ctx); err != nil {
		return ProductImportAuthorization{}, errors.New("could not commit store API transaction")
	}
	var envelope struct {
		Auth ProductImportAuthorization `json:"auth"`
	}
	if json.Unmarshal(raw, &envelope) != nil || envelope.Auth.Result == "" {
		return ProductImportAuthorization{}, errors.New("Go partner API product import authorization response is invalid")
	}
	return envelope.Auth, nil
}
