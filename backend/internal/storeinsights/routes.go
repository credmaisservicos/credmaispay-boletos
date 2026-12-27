package storeinsights

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	db "github.com/credmaisservicos/credmaispay-boletos/backend/internal/storeinsights/db"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type response struct {
	CanSell               bool   `json:"canSell"`
	MonthToDateCents      *int64 `json:"monthToDateCents"`
	LastMonthSameDayCents *int64 `json:"lastMonthSameDayCents"`
	BirthdayCount         *int64 `json:"birthdayCount"`
	RepurchaseCount       *int64 `json:"repurchaseCount"`
}

type Handler struct {
	pool *pgxpool.Pool
}

func NewHandler(pool *pgxpool.Pool) *Handler {
	return &Handler{pool: pool}
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized)
		return
	}

	permissions, err := h.permissions(request.Context(), principal, request)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	if !permissions.HasActiveStore || permissions.BillingBlocked || permissions.AccessTermsRequired {
		writeError(w, http.StatusForbidden)
		return
	}

	result := response{CanSell: permissions.CanSell}
	if values, err := h.benchmarks(request.Context(), principal, request); err == nil {
		result.MonthToDateCents = values["month_to_date_cents"]
		result.LastMonthSameDayCents = values["last_month_same_day_cents"]
	}
	if permissions.CanReadCustomers {
		if count, err := h.birthdayCount(request.Context(), principal, request); err == nil {
			result.BirthdayCount = &count
		}
		if permissions.CanSell {
			if count, err := h.repurchaseCount(request.Context(), principal, request); err == nil {
				result.RepurchaseCount = &count
			}
		}
	}

	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(result)
}

type permissionResult struct {
	HasActiveStore   bool
	CanReadCustomers bool
	CanSell          bool
	BillingBlocked   bool
	AccessTermsRequired bool
}

func (h *Handler) permissions(ctx context.Context, principal auth.AccessToken, request *http.Request) (permissionResult, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, request.Header)
	if err != nil {
		return permissionResult{}, err
	}
	defer rollback(tx)
	row, err := db.New(tx).StoreInsightPermissions(ctx)
	if err != nil {
		return permissionResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return permissionResult{}, err
	}
	return permissionResult{
		HasActiveStore:   row.ActiveStoreID.Valid,
		CanReadCustomers: row.CanReadCustomers,
		CanSell:          row.CanSell,
		BillingBlocked:   row.BillingBlocked,
		AccessTermsRequired: row.AccessTermsRequired,
	}, nil
}

func (h *Handler) benchmarks(ctx context.Context, principal auth.AccessToken, request *http.Request) (map[string]*int64, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, request.Header)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	data, err := db.New(tx).StoreBenchmarks(ctx)
	if err != nil {
		return nil, err
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return map[string]*int64{
		"month_to_date_cents":       parseNullableInt(raw["month_to_date_cents"]),
		"last_month_same_day_cents": parseNullableInt(raw["last_month_same_day_cents"]),
	}, nil
}

func parseNullableInt(raw json.RawMessage) *int64 {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	value, err := strconv.ParseInt(string(raw), 10, 64)
	if err != nil {
		return nil
	}
	return &value
}

func (h *Handler) birthdayCount(ctx context.Context, principal auth.AccessToken, request *http.Request) (int64, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, request.Header)
	if err != nil {
		return 0, err
	}
	defer rollback(tx)
	count, err := db.New(tx).StoreBirthdayCount(ctx)
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return count, nil
}

func (h *Handler) repurchaseCount(ctx context.Context, principal auth.AccessToken, request *http.Request) (int64, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, request.Header)
	if err != nil {
		return 0, err
	}
	defer rollback(tx)
	count, err := db.New(tx).StoreRepurchaseCount(ctx)
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return count, nil
}

func rollback(tx pgx.Tx) {
	_ = tx.Rollback(context.Background())
}

func writeError(w http.ResponseWriter, status int) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": http.StatusText(status)})
}
