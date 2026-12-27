package operatorfinance

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"
	_ "time/tzdata"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const rowLimit = 20_000

type Handler struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func NewHandler(pool *pgxpool.Pool) *Handler {
	return &Handler{pool: pool, now: time.Now}
}

type receivableRow struct {
	StoreID          string `json:"store_id"`
	View             string `json:"view"`
	InstallmentCount int64  `json:"installment_count"`
	AmountCents      int64  `json:"amount_cents"`
}

type calendarRow struct {
	DueOn            string `json:"due_on"`
	InstallmentCount int64  `json:"installment_count"`
	AmountCents      int64  `json:"amount_cents"`
}

type payoutRow struct {
	Status      string `json:"status"`
	ItemCount   int64  `json:"item_count"`
	AmountCents int64  `json:"amount_cents"`
}

type review struct {
	Kind string `json:"kind"`
	Ref  string `json:"ref"`
}

type queueResult struct {
	Rows  []json.RawMessage `json:"rows"`
	Error bool              `json:"error"`
}

type response struct {
	Today                   string          `json:"today"`
	Days                    int             `json:"days"`
	PaidRows                []receivableRow `json:"paidRows"`
	DueRows                 []receivableRow `json:"dueRows"`
	ForecastRows            []calendarRow   `json:"forecastRows"`
	PayoutRows              []payoutRow     `json:"payoutRows"`
	LastReview              *review         `json:"lastReview"`
	Treasury                json.RawMessage `json:"treasury"`
	MonthlyFeesCents        *int64          `json:"monthlyFeesCents"`
	CompletedTransfersCents *int64          `json:"completedTransfersCents"`
	AdvanceQueue            queueResult     `json:"advanceQueue"`
	InstallmentsCents       *int64          `json:"installmentsCents"`
	AgreementsCents         *int64          `json:"agreementsCents"`
	EntriesCents            *int64          `json:"entriesCents"`
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized)
		return
	}

	days := 7
	if values := request.URL.Query()["periodo"]; len(values) > 1 {
		writeError(w, http.StatusBadRequest)
		return
	} else if len(values) == 1 && values[0] == "30" {
		days = 30
	} else if len(values) == 1 && values[0] != "7" {
		writeError(w, http.StatusBadRequest)
		return
	}

	location, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	today, monthStart, periodEnd := dateWindow(h.now(), location, days)
	allowed, err := h.operatorAllowed(request.Context(), principal)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	if !allowed {
		writeError(w, http.StatusForbidden)
		return
	}
	data := response{Today: today, Days: days, AdvanceQueue: queueResult{Rows: []json.RawMessage{}, Error: true}}

	data.PaidRows, _ = h.receivables(request.Context(), principal, &monthStart, &today)
	data.DueRows, _ = h.receivables(request.Context(), principal, nil, &today)
	data.ForecastRows, _ = h.calendar(request.Context(), principal, today, periodEnd)
	data.PayoutRows, _ = h.payouts(request.Context(), principal)
	data.LastReview, _ = h.lastReview(request.Context(), principal)
	data.Treasury, _ = h.treasury(request.Context(), principal, monthStart)
	data.MonthlyFeesCents, _ = h.monthlyFees(request.Context(), principal, monthStart)
	data.CompletedTransfersCents, _ = h.completedTransfers(request.Context(), principal, monthStart, today)
	data.AdvanceQueue = h.advanceQueue(request.Context(), principal)
	data.InstallmentsCents, _ = h.compositionTotal(request.Context(), principal, "installments", monthStart, today)
	data.AgreementsCents, _ = h.compositionTotal(request.Context(), principal, "agreements", monthStart, today)
	data.EntriesCents, _ = h.compositionTotal(request.Context(), principal, "entries", monthStart, today)

	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if err := json.NewEncoder(w).Encode(data); err != nil {
		return
	}
}

func dateWindow(now time.Time, location *time.Location, days int) (today, monthStart, periodEnd string) {
	start := now.In(location)
	today = start.Format("2006-01-02")
	monthStart = start.Format("2006-01") + "-01"
	periodEnd = start.AddDate(0, 0, days-1).Format("2006-01-02")
	return today, monthStart, periodEnd
}

func (h *Handler) operatorAllowed(ctx context.Context, principal auth.AccessToken) (bool, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return false, err
	}
	defer rollback(tx)
	var allowed bool
	if err := tx.QueryRow(ctx, `select private.is_operator()`).Scan(&allowed); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, err
	}
	return allowed, nil
}

func (h *Handler) receivables(ctx context.Context, principal auth.AccessToken, from, to *string) ([]receivableRow, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	rows, err := tx.Query(ctx, `select store_id::text, view, installment_count, amount_cents from public.operator_receivables_summary(null::uuid, $1::date, $2::date)`, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]receivableRow, 0)
	for rows.Next() {
		var row receivableRow
		if err := rows.Scan(&row.StoreID, &row.View, &row.InstallmentCount, &row.AmountCents); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}

func (h *Handler) calendar(ctx context.Context, principal auth.AccessToken, from, to string) ([]calendarRow, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	rows, err := tx.Query(ctx, `select due_on::text, installment_count, amount_cents from public.operator_receivable_calendar($1::date, $2::date)`, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]calendarRow, 0)
	for rows.Next() {
		var row calendarRow
		if err := rows.Scan(&row.DueOn, &row.InstallmentCount, &row.AmountCents); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}

func (h *Handler) payouts(ctx context.Context, principal auth.AccessToken) ([]payoutRow, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	rows, err := tx.Query(ctx, `select status, item_count, amount_cents from public.payout_status_summary()`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]payoutRow, 0)
	for rows.Next() {
		var row payoutRow
		if err := rows.Scan(&row.Status, &row.ItemCount, &row.AmountCents); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}

func (h *Handler) lastReview(ctx context.Context, principal auth.AccessToken) (*review, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	var value review
	err = tx.QueryRow(ctx, `select kind, ref from public.reconciliation_reviews where reviewed_by = $1::uuid order by created_at desc limit 1`, principal.Subject).Scan(&value.Kind, &value.Ref)
	if errors.Is(err, pgx.ErrNoRows) {
		if commitErr := tx.Commit(ctx); commitErr != nil {
			return nil, commitErr
		}
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &value, nil
}

func (h *Handler) treasury(ctx context.Context, principal auth.AccessToken, month string) (json.RawMessage, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	var raw json.RawMessage
	if err := tx.QueryRow(ctx, `select public.operator_treasury_summary($1::date)`, month).Scan(&raw); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return raw, nil
}

func (h *Handler) monthlyFees(ctx context.Context, principal auth.AccessToken, month string) (*int64, error) {
	return h.sumWithLimit(ctx, principal, `select count(*)::bigint, coalesce(sum(amount_cents),0)::bigint from public.store_fees where reference_month = $1::date and status = 'paid'`, month)
}

func (h *Handler) completedTransfers(ctx context.Context, principal auth.AccessToken, from, to string) (*int64, error) {
	return h.sumWithLimit(ctx, principal, `select count(*)::bigint, coalesce(sum(amount_cents),0)::bigint from public.store_payouts where source = 'advance' and status = 'completed' and completed_at >= ($1::date::timestamp at time zone 'America/Sao_Paulo') and completed_at <= ((($2::date + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 millisecond')`, from, to)
}

func (h *Handler) compositionTotal(ctx context.Context, principal auth.AccessToken, kind, from, to string) (*int64, error) {
	var query string
	switch kind {
	case "installments":
		query = `select count(*)::bigint, coalesce(sum(coalesce(paid_amount_cents,amount_cents)),0)::bigint from public.installments where status = 'paid' and agreement_id is null and paid_at >= ($1::date::timestamp at time zone 'America/Sao_Paulo') and paid_at <= ((($2::date + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 millisecond')`
	case "agreements":
		query = `select count(*)::bigint, coalesce(sum(coalesce(paid_amount_cents,amount_cents)),0)::bigint from public.agreement_installments where status = 'paid' and is_entry = false and paid_at >= ($1::date::timestamp at time zone 'America/Sao_Paulo') and paid_at <= ((($2::date + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 millisecond')`
	case "entries":
		query = `select count(*)::bigint, coalesce(sum(entry_cents),0)::bigint from public.sales where entry_status = 'paid' and entry_paid_at >= ($1::date::timestamp at time zone 'America/Sao_Paulo') and entry_paid_at <= ((($2::date + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 millisecond')`
	default:
		return nil, errors.New("unknown finance composition kind")
	}
	return h.sumWithLimit(ctx, principal, query, from, to)
}

func (h *Handler) sumWithLimit(ctx context.Context, principal auth.AccessToken, query string, args ...any) (*int64, error) {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return nil, err
	}
	defer rollback(tx)
	var count, total int64
	if err := tx.QueryRow(ctx, query, args...).Scan(&count, &total); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	if count >= rowLimit {
		return nil, nil
	}
	return &total, nil
}

func (h *Handler) advanceQueue(ctx context.Context, principal auth.AccessToken) queueResult {
	tx, err := database.BeginAuthenticated(ctx, h.pool, principal, nil)
	if err != nil {
		return queueResult{Rows: []json.RawMessage{}, Error: true}
	}
	defer rollback(tx)
	var raw json.RawMessage
	if err := tx.QueryRow(ctx, `select public.operator_advance_queue(1,6)`).Scan(&raw); err != nil {
		return queueResult{Rows: []json.RawMessage{}, Error: true}
	}
	var value struct {
		Rows            []json.RawMessage `json:"rows"`
		Count           int64             `json:"count"`
		Page            int64             `json:"page"`
		AmountCents     int64             `json:"amount_cents"`
		GrossCents      int64             `json:"gross_cents"`
		CommissionCents int64             `json:"commission_cents"`
	}
	if json.Unmarshal(raw, &value) != nil || value.Rows == nil || value.Count < 0 || value.Page != 1 || value.AmountCents < 0 || value.GrossCents < 0 || value.CommissionCents < 0 || len(value.Rows) > 6 || int64(len(value.Rows)) > value.Count {
		return queueResult{Rows: []json.RawMessage{}, Error: true}
	}
	if err := tx.Commit(ctx); err != nil {
		return queueResult{Rows: []json.RawMessage{}, Error: true}
	}
	return queueResult{Rows: value.Rows}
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
