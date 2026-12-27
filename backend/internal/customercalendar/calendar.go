package customercalendar

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var customerTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

type Handler struct {
	pool      *pgxpool.Pool
	storeHost string
	now       func() time.Time
}

func NewHandler(pool *pgxpool.Pool, storeHost string) *Handler {
	return &Handler{pool: pool, storeHost: storeHost, now: time.Now}
}

type contract struct {
	Status string `json:"status"`
}

type installment struct {
	Number       int    `json:"number"`
	DueOn        string `json:"due_on"`
	AmountCents  int64  `json:"amount_cents"`
	UpdatedCents *int64 `json:"updated_cents"`
	Status       string `json:"status"`
	Renegotiated bool   `json:"renegotiated"`
}

type agreementInstallment struct {
	Number       int    `json:"number"`
	IsEntry      bool   `json:"is_entry"`
	DueOn        string `json:"due_on"`
	AmountCents  int64  `json:"amount_cents"`
	Status       string `json:"status"`
	UpdatedCents *int64 `json:"updated_cents"`
}

type purchase struct {
	SaleID                 string        `json:"sale_id"`
	Product                string        `json:"product"`
	Status                 string        `json:"status"`
	InstallmentCount       int           `json:"installment_count"`
	ContractPaymentAllowed *bool         `json:"contract_payment_allowed"`
	Contract               *contract     `json:"contract"`
	Installments           []installment `json:"installments"`
	Agreement              *agreement    `json:"agreement"`
}

type agreement struct {
	Installments []agreementInstallment `json:"installments"`
}

type customerOverview struct {
	Today     string     `json:"today"`
	Purchases []purchase `json:"purchases"`
}

type calendarItem struct {
	uid         string
	label       string
	dueOn       string
	amountCents int64
	product     string
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	values := request.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		writeUnauthorized(w)
		return
	}
	token := strings.TrimSpace(strings.TrimPrefix(values[0], "Bearer "))
	if !customerTokenPattern.MatchString(token) {
		writeUnauthorized(w)
		return
	}
	if h.pool == nil {
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}

	tx, err := h.pool.Begin(request.Context())
	if err != nil {
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(request.Context(), "SET LOCAL ROLE authenticated"); err != nil {
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}

	var raw json.RawMessage
	err = tx.QueryRow(request.Context(), "select public.customer_overview($1::text)", token).Scan(&raw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeUnauthorized(w)
			return
		}
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}
	if len(raw) == 0 || string(raw) == "null" {
		writeUnauthorized(w)
		return
	}
	var overview customerOverview
	if json.Unmarshal(raw, &overview) != nil || overview.Today == "" {
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}
	for index := range overview.Purchases {
		overview.Purchases[index].Product = normalizeLegacyProductName(overview.Purchases[index].Product)
	}
	if err := tx.Commit(request.Context()); err != nil {
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}

	body, err := h.calendar(overview)
	if err != nil {
		http.Error(w, "Calendário indisponível.", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	w.Header().Set("Content-Disposition", "attachment; filename=\"vencimentos-credcompras.ics\"")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

func (h *Handler) calendar(overview customerOverview) ([]byte, error) {
	items := make([]calendarItem, 0)
	for _, purchase := range overview.Purchases {
		if purchase.Status == "cancelled" || !paymentsAllowed(purchase) {
			continue
		}
		for _, item := range purchase.Installments {
			if item.Status == "paid" || item.Status == "cancelled" || item.Renegotiated || item.DueOn < overview.Today {
				continue
			}
			amount := item.AmountCents
			if item.UpdatedCents != nil {
				amount = *item.UpdatedCents
			}
			label := fmt.Sprintf("Parcela %d/%d", item.Number, purchase.InstallmentCount)
			items = append(items, calendarItem{uid: purchase.SaleID + "-" + label + "@credmaispay", label: label, dueOn: item.DueOn, amountCents: amount, product: purchase.Product})
		}
		if purchase.Agreement == nil {
			continue
		}
		for _, item := range purchase.Agreement.Installments {
			if item.Status != "open" || item.DueOn < overview.Today {
				continue
			}
			label := fmt.Sprintf("Acordo %d", item.Number)
			if item.IsEntry {
				label = "Entrada do acordo"
			}
			amount := item.AmountCents
			if item.UpdatedCents != nil {
				amount = *item.UpdatedCents
			}
			items = append(items, calendarItem{uid: purchase.SaleID + "-" + label + "@credmaispay", label: label, dueOn: item.DueOn, amountCents: amount, product: purchase.Product})
		}
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].dueOn < items[j].dueOn })

	base := ""
	if h.storeHost != "" {
		base = "https://" + h.storeHost
	}
	stamp := h.now().UTC().Format("20060102T150405Z")
	lines := []string{"BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CredCompras//Crediario//PT", "CALSCALE:GREGORIAN", "X-WR-CALNAME:CredCompras - vencimentos"}
	for _, item := range items {
		if parsed, err := time.Parse("2006-01-02", item.dueOn); err != nil || parsed.Format("2006-01-02") != item.dueOn {
			return nil, errors.New("invalid customer calendar item")
		}
		lines = append(lines, "BEGIN:VEVENT", "UID:"+item.uid, "DTSTAMP:"+stamp, "DTSTART;VALUE=DATE:"+strings.ReplaceAll(item.dueOn, "-", ""),
			"SUMMARY:Vencimento CredCompras: "+formatBRL(item.amountCents),
			"DESCRIPTION:"+escapeICSText(item.label+" · "+item.product+". Pague pelo app: "+base+"/cliente"),
			"BEGIN:VALARM", "TRIGGER:-PT15H", "ACTION:DISPLAY", "DESCRIPTION:Parcela vence amanhã", "END:VALARM", "END:VEVENT")
	}
	lines = append(lines, "END:VCALENDAR")
	return []byte(strings.Join(lines, "\r\n")), nil
}

func paymentsAllowed(value purchase) bool {
	if value.ContractPaymentAllowed != nil {
		return *value.ContractPaymentAllowed
	}
	return value.Contract != nil && value.Contract.Status == "accepted"
}

func normalizeLegacyProductName(product string) string {
	if product == "Compra no crediÃ¡rio" {
		return "Compra no crediário"
	}
	return product
}

func formatBRL(cents int64) string {
	negative := cents < 0
	var amount uint64
	if negative {
		amount = uint64(-(cents + 1)) + 1
	} else {
		amount = uint64(cents)
	}
	whole := strconv.FormatUint(amount/100, 10)
	for index := len(whole) - 3; index > 0; index -= 3 {
		whole = whole[:index] + "." + whole[index:]
	}
	sign := ""
	if negative {
		sign = "-"
	}
	return sign + "R$\u00a0" + whole + "," + fmt.Sprintf("%02d", amount%100)
}

func escapeICSText(value string) string {
	return strings.NewReplacer("\\", "\\\\", ";", "\\;", ",", "\\,", "\n", "\\n").Replace(value)
}

func writeUnauthorized(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/plain;charset=UTF-8")
	w.WriteHeader(http.StatusUnauthorized)
	_, _ = w.Write([]byte("Entre no app para baixar o calendário."))
}
